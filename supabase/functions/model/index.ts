/**
 * AskLaava's model route. The app never holds a provider's key: it sends what
 * it would send to any OpenAI-style API, with the signed-in user's token, and
 * this function
 *   1. checks who is asking (the Supabase session),
 *   2. counts it against the free plan (public.meter), and refuses when the
 *      plan is used up,
 *   3. sends it to a provider that has the model, with one of that provider's
 *      keys, moving to the next key (and then the next provider) when one is
 *      refused, rate-limited or down,
 *   4. hands the answer back as it arrives.
 *
 *   POST /model/chat/completions      header x-laava-kind: message | voice | sketch | follow,
 *                                     x-laava-turn: one id per thing the user said
 *   POST /model/audio/transcriptions  (dictation; follow work)
 *   GET  /model/usage                 what is used and what is left
 *
 * A request that carries tools is an agent's step. It is follow work, except
 * that the step in which an agent starts acting (its first tool call) is one
 * task: that is decided here, from the model's own answer, not by the app.
 *
 * Each thing the user says counts once (x-laava-turn ties a reply, its sketch and its 3D model): a typed reply,
 * a sketch or a 3D model is an agent message, a reply said aloud a voice message (owner, 2026-11-16); a sketch
 * model that answers NONE costs nothing.
 * That is also read from the model's answer here (sketch.ts). Every answer
 * carries x-laava-router: 2, which is how the app knows it may send turns and
 * sketches (an older router would refuse the header).
 *
 * Keys are the function's secrets (GEMINI_KEYS, GROQ_KEYS, OPENROUTER_KEYS,
 * OLLAMA_KEYS, comma-separated). Nothing of a request is stored or logged.
 */

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { peekSketch } from './sketch.ts';

/**
 * The free plan (owner, 2026-11-16): 14 agent messages (typed replies, sketches, 3D models, background jobs) and 7 voice
 * messages (replies said aloud, teach-mode lessons) a month. One thing said counts once (see migration 20261116020000).
 */
const FREE = { tasks: 14, voice: 7, research: 1 };
/** One deep research in any seven days (owner, 2026-11-17). */
const RESEARCH_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

interface Provider {
  base: string;
  keys: string[];
}
const keys = (name: string) => (Deno.env.get(name) ?? '').split(',').map((k) => k.trim()).filter(Boolean);
const PROVIDERS: Record<string, Provider> = {
  gemini: { base: 'https://generativelanguage.googleapis.com/v1beta/openai', keys: keys('GEMINI_KEYS') },
  groq: { base: 'https://api.groq.com/openai/v1', keys: keys('GROQ_KEYS') },
  openrouter: { base: 'https://openrouter.ai/api/v1', keys: keys('OPENROUTER_KEYS') },
  ollama: { base: 'https://ollama.com/v1', keys: keys('OLLAMA_KEYS') },
};

/** Where each model the app asks for can be had, in the order to try: [provider, that provider's name for it]. */
function routesFor(model: string): [string, string][] {
  if (model.startsWith('gemini-')) {
    // Intelligent fallback chain: if a specific Gemini model is overloaded (503) or exhausted (429),
    // automatically fall back to another capable Gemini model rather than failing the user's turn.
    if (model === 'gemini-3.6-flash') {
      return [['gemini', 'gemini-3.6-flash'], ['gemini', 'gemini-3.5-flash'], ['gemini', 'gemini-3-flash-preview']];
    }
    if (model === 'gemini-3.5-flash') {
      return [['gemini', 'gemini-3.5-flash'], ['gemini', 'gemini-3.6-flash'], ['gemini', 'gemini-3-flash-preview']];
    }
    if (model === 'gemini-3.1-flash-lite') {
      return [['gemini', 'gemini-3.1-flash-lite'], ['gemini', 'gemini-3-flash-preview']];
    }
    if (model === 'gemini-3-flash-preview') {
      return [['gemini', 'gemini-3-flash-preview'], ['gemini', 'gemini-3.1-flash-lite']];
    }
    if (model === 'gemini-robotics-er-2-preview') {
      return [['gemini', 'gemini-robotics-er-2-preview'], ['gemini', 'gemini-3-flash-preview']];
    }
    if (model === 'gemini-2.0-flash' || model === 'gemini-1.5-flash' || model === 'gemini-2.5-flash') {
      return [['gemini', 'gemini-3.1-flash-lite'], ['gemini', 'gemini-3-flash-preview']];
    }
    return [['gemini', model]];
  }
  switch (model) {
    case 'gpt-oss-120b':
      return [['groq', 'openai/gpt-oss-120b'], ['ollama', 'gpt-oss:120b']];
    case 'gpt-oss-20b':
      return [['groq', 'openai/gpt-oss-20b'], ['ollama', 'gpt-oss:20b']];
    case 'qwen3.8-27b':
      return [['groq', 'qwen/qwen3.8-27b']];
    case 'whisper-large-v3':
    case 'whisper-large-v3-turbo':
      return [['groq', model]];
    case 'auto':
      return [['gemini', 'gemini-3.1-flash-lite'], ['gemini', 'gemini-3-flash-preview'], ['groq', 'openai/gpt-oss-20b'], ['openrouter', 'google/gemma-4-31b-it:free']];
    default:
      return [];
  }
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, x-laava-kind, x-laava-turn, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Expose-Headers': 'x-laava-messages-left, x-laava-tasks-left, x-laava-voice-left, x-laava-resets-at, x-laava-router',
  // What this router understands (see the top): the app sends turns and sketches only to one that says 2 or more.
  'x-laava-router': '2',
};

/** Redacts any accidental API keys, tokens or credentials from error responses before returning to clients. */
function sanitize(message: string): string {
  if (!message) return '';
  return message
    .replace(/AQ\.[A-Za-z0-9_-]{20,}/g, '[REDACTED_GEMINI_KEY]')
    .replace(/AIza[0-9A-Za-z_-]{35}/g, '[REDACTED_KEY]')
    .replace(/sk-[A-Za-z0-9_-]{20,}/g, '[REDACTED_KEY]')
    .replace(/gsk_[A-Za-z0-9_-]{20,}/g, '[REDACTED_KEY]');
}

const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, ...extra, 'Content-Type': 'application/json' } });
/** An error in the shape OpenAI clients read: { error: { message, code } }. */
const refuse = (status: number, code: string, message: string, extra: Record<string, string> = {}) =>
  json(status, { error: { message: sanitize(message), code } }, extra);

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

interface Meter {
  allowed: boolean;
  left: Record<string, string>;
  /**
   * What /usage answers with: agent messages (tasks) and voice messages, out of how many, and when the month starts
   * again. `messages` repeats the voice messages for copies of the app from before 0.4.1, which read it.
   */
  usage: { tasks: { used: number; limit: number }; voice: { used: number; limit: number }; messages: { used: number; limit: number }; research: { used: number; limit: number; backAt: string | null }; resetsAt: string };
  /** When the next deep research may start (null: now). */
  researchBack: string | null;
}
async function meter(user: string, kind: 'message' | 'task' | 'sketch' | 'voice' | 'research' | 'follow' | 'peek', turn: string | null = null): Promise<Meter> {
  const { data, error } = await admin.rpc('meter', turn ? { p_user: user, p_kind: kind, p_turn: turn } : { p_user: user, p_kind: kind });
  if (error || !data?.[0]) throw new Error(`meter: ${error?.message ?? 'no row'}`);
  const row = data[0] as { allowed: boolean; used_tasks: number; used_voice: number; resets_at: string; research_at: string | null };
  const back = row.research_at ? new Date(new Date(row.research_at).getTime() + RESEARCH_WEEK_MS) : null;
  const researchBack = back && back.getTime() > Date.now() ? back.toISOString() : null;
  const voice = { used: row.used_voice, limit: FREE.voice };
  const usage = { tasks: { used: row.used_tasks, limit: FREE.tasks }, voice, messages: voice, research: { used: researchBack ? 1 : 0, limit: FREE.research, backAt: researchBack }, resetsAt: row.resets_at };
  return {
    allowed: row.allowed,
    usage,
    researchBack,
    left: { 'x-laava-voice-left': String(Math.max(0, FREE.voice - row.used_voice)), 'x-laava-messages-left': String(Math.max(0, FREE.voice - row.used_voice)), 'x-laava-tasks-left': String(Math.max(0, FREE.tasks - row.used_tasks)), 'x-laava-resets-at': row.resets_at },
  };
}

/**
 * How many of a provider's keys one request may try:
 * Scales cleanly from small pools to 94+ keys (tries up to 35 keys).
 * Rapid refusals (429/403/503) take milliseconds, so scanning ensures finding a healthy key with remaining quota.
 */
const keysToTry = (count: number) => Math.min(count, Math.max(5, Math.min(35, Math.ceil(count * 0.4))));

/** A key that has not begun to answer in this long gives way to the next (a provider under load hangs rather than refusing). */
const FIRST_ANSWER_MS = 9000;
/**
 * Hedging: when the key asked first has not begun to answer in this long, a second key is asked as well and the
 * first to answer is used (the other is cancelled). Most answers begin well inside it; the ones that do not are
 * the slow tail people notice. A non-streamed answer (an agent's step) only begins when it is whole, so it waits
 * longer; a recording (dictation) is never sent twice.
 */
const HEDGE_MS = { stream: 2500, whole: 7000 } as const;
/**
 * How long a key is left alone after a refusal, by what the refusal says:
 * - limited for now (requests per minute): 45 s, longer each time in a row;
 * - its allowance for the day spent (Gemini's free tier counts per project, per model, per day): until the day
 *   starts again for the provider (Google resets at midnight, Pacific time), for that model only;
 * - payment wanted (an Ollama account with no credit): six hours;
 * - refused outright (a key revoked or not allowed): thirty minutes.
 * "Too large" (413) and a bad request (400) say nothing about the key, so it is not rested for them.
 */
const REST_MS = { limited: 45_000, refused: 30 * 60_000, unpaid: 6 * 60 * 60_000 };

/** Milliseconds until the next midnight in California, when Google's daily allowances start again. */
export function untilPacificMidnight(now = new Date()): number {
  const pacific = new Date(now.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
  const midnight = new Date(pacific);
  midnight.setHours(24, 0, 30, 0); // half a minute past, to be safe
  return Math.max(60_000, midnight.getTime() - pacific.getTime());
}

/** How long to rest a key after this refusal (see REST_MS), from its status and the start of its message. */
export function restFor(status: number | null, message: string, streak: number): number {
  if (status === 413 || status === 400) return 0;
  if (status === 402) return REST_MS.unpaid;
  if (status === 401 || status === 403) return REST_MS.refused;
  if (status === 429 && /per ?day|PerDay|daily/i.test(message)) return untilPacificMidnight();
  // Upstream temporary capacity spike: brief 15s pause before retrying this model on this key
  if (status === 503 && /high demand|temporarily|overloaded/i.test(message)) return 15_000;
  return REST_MS.limited * Math.min(Math.max(streak, 1), 4);
}

/**
 * How requests are spread. Every request is its own run of this function.
 * With 94 Gemini keys, requests are dispersed evenly using a leveled round-robin:
 * keys with fewer served requests, zero active connections, and low 60s RPM are preferred first.
 */
const resting = new Map<string, number>();

/**
 * A rest of a day (a key's daily allowance spent) is shared by every copy of this function through
 * public.key_rest, so a copy started fresh does not try those keys again. A key is named there by a short
 * fingerprint of it, never the key itself, so a rest follows its key wherever it sits in the list.
 */
const SHARED_REST_MIN_MS = 10 * 60_000;
const fingerprints = new Map<string, string>(); // "gemini:3" -> fingerprint
const byFingerprint = new Map<string, string>(); // fingerprint -> "gemini:3"
await Promise.all(
  Object.entries(PROVIDERS).flatMap(([name, provider]) =>
    provider.keys.map(async (key, i) => {
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
      const print = [...digest.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
      fingerprints.set(`${name}:${i}`, print);
      byFingerprint.set(print, `${name}:${i}`);
    })
  )
);
let sharedRestsAt = 0;
/** The shared rests, read again at most once a minute. A failure (the table not there yet) just leaves them out. */
async function readSharedRests(now = Date.now()) {
  if (now - sharedRestsAt < 60_000) return;
  sharedRestsAt = now;
  const { data } = await admin.from('key_rest').select('id, until').gt('until', new Date(now).toISOString());
  for (const row of (data ?? []) as { id: string; until: string }[]) {
    const [print, ...model] = row.id.split(':');
    const local = byFingerprint.get(print);
    if (local) resting.set(`${local}:${model.join(':')}`, new Date(row.until).getTime());
  }
}
function rest(name: string, key: number, providerModel: string, ms: number) {
  const until = Date.now() + ms;
  resting.set(`${name}:${key}:${providerModel}`, until);
  const print = fingerprints.get(`${name}:${key}`);
  if (ms >= SHARED_REST_MIN_MS && print)
    void admin.from('key_rest').upsert({ id: `${print}:${providerModel}`, until: new Date(until).toISOString() }).then(() => {}, () => {});
}
interface KeyHealth {
  inFlight: number;
  /** How long it has lately taken to begin answering (ms, a moving average). */
  ms: number;
  /** Failures in a row. */
  streak: number;
  /** Total successful requests served (for leveled round-robin quota balancing). */
  served: number;
  /** Timestamps (ms) of calls started in the last 60 seconds (for 15 RPM guard). */
  recentCalls: number[];
}
const health = new Map<string, KeyHealth>();
const healthOf = (id: string): KeyHealth => {
  let h = health.get(id);
  if (!h) health.set(id, (h = { inFlight: 0, ms: 1500, streak: 0, served: 0, recentCalls: [] }));
  return h;
};

/**
 * Calculates a key's fitness score (lower is better/fresher):
 * 1. Protects against Google 15 RPM: penalizes keys with 10+ calls in the last 60s.
 * 2. Levels quota consumption: favors keys with lower total served count.
 * 3. Balances concurrency: avoids piling onto keys with inFlight requests.
 */
const busyness = (h: KeyHealth, now: number): number => {
  h.recentCalls = h.recentCalls.filter((t) => now - t < 60_000);
  const rpm = h.recentCalls.length;
  const rpmPenalty = rpm >= 10 ? 30_000 + rpm * 5_000 : rpm * 300;
  const dispersal = h.served * 10;
  return h.ms + h.inFlight * 3000 + h.streak * 5000 + rpmPenalty + dispersal;
};

let globalRrCursor = 0;

/** The order to try one provider's keys in for a model with fair equal dispersal across all keys. */
function keyOrder(name: string, providerModel: string, count: number, now = Date.now()): number[] {
  const all = Array.from({ length: count }, (_, i) => i);
  const awake = all.filter((i) => (resting.get(`${name}:${i}:${providerModel}`) ?? 0) <= now);
  const tired = all.filter((i) => !awake.includes(i));

  // Round-robin offset so evaluation starts smoothly across the entire pool
  const offset = (globalRrCursor++) % Math.max(1, awake.length);
  const rotated = [...awake.slice(offset), ...awake.slice(0, offset)];

  // Sort awake keys by busyness (least used, lowest active RPM, lowest latency first)
  rotated.sort((a, b) => {
    const ha = healthOf(`${name}:${a}`);
    const hb = healthOf(`${name}:${b}`);
    return busyness(ha, now) - busyness(hb, now);
  });

  // Resting keys come last, sorted by soonest to awaken
  tired.sort((a, b) => (resting.get(`${name}:${a}:${providerModel}`) ?? 0) - (resting.get(`${name}:${b}:${providerModel}`) ?? 0));

  return [...rotated, ...tired];
}

interface Attempt {
  name: string;
  providerModel: string;
  key: number;
}
// 402 (a provider wants payment: Ollama's credit ran out, 2026-11-13) and 413 (it will not take a request this
// long: Groq's free tier is small) say nothing about the request itself: another provider or key may take it, so
// both move on like a refusal, rather than being the answer.
const answered = (res: Response | null): boolean => !!res && ![401, 402, 403, 413, 429, 503].includes(res.status) && res.status < 500;

/**
 * Sends one request upstream. The keys of each provider that has the model are tried in their order; a key that
 * is refused, rate-limited, slow to begin or meets a server error gives way to the next at once, and a key that
 * is merely slow is joined by the next after the hedge time. The first proper answer (also a 400: the request
 * itself is wrong) is the answer; every other attempt still running is cancelled.
 */
async function upstream(model: string, path: string, makeInit: (providerModel: string, key: string) => RequestInit, hedgeMs = 0): Promise<Response> {
  await readSharedRests().catch(() => {});
  const attempts: Attempt[] = routesFor(model).flatMap(([name, providerModel]) =>
    keyOrder(name, providerModel, PROVIDERS[name].keys.length)
      .slice(0, keysToTry(PROVIDERS[name].keys.length))
      .map((key) => ({ name, providerModel, key }))
  );
  if (!attempts.length) return refuse(404, 'unknown_model', `No route for the model "${model}".`);

  return await new Promise<Response>((resolve) => {
    let next = 0;
    let running = 0;
    let done = false;
    let last: Response | null = null;
    let hedge: ReturnType<typeof setTimeout> | undefined;
    const live = new Set<AbortController>();
    const finish = (res: Response) => {
      done = true;
      clearTimeout(hedge);
      for (const other of live) other.abort();
      resolve(res);
    };
    const busy = () => refuse(last?.status === 429 ? 429 : 503, 'all_busy', 'Every route for this model is busy just now.');

    const launch = () => {
      if (done) return;
      if (next >= attempts.length) {
        if (!running) finish(busy());
        return;
      }
      const { name, providerModel, key } = attempts[next++];
      const h = healthOf(`${name}:${key}`);
      const control = new AbortController();
      live.add(control);
      running++;
      h.inFlight++;
      const began = Date.now();
      h.recentCalls.push(began);
      const tooSlow = setTimeout(() => control.abort(), FIRST_ANSWER_MS);
      clearTimeout(hedge);
      if (hedgeMs) hedge = setTimeout(launch, hedgeMs);

      fetch(`${PROVIDERS[name].base}${path}`, { ...makeInit(providerModel, PROVIDERS[name].keys[key]), signal: control.signal })
        .catch(() => null)
        .then(async (res) => {
          clearTimeout(tooSlow); // once it has begun to answer it may take as long as it needs
          running--;
          h.inFlight--;
          live.delete(control); // the winner keeps streaming: it is not among those cancelled
          if (done) {
            await res?.body?.cancel().catch(() => {});
            return;
          }
          if (answered(res)) {
            h.ms = h.ms * 0.7 + (Date.now() - began) * 0.3;
            h.streak = 0;
            h.served++;
            finish(res!);
            return;
          }
          // What the refusal says decides how long this key is left alone (its first 600 characters are enough).
          const message = res && (res.status === 429 || res.status === 402 || res.status === 503) ? (await res.text().catch(() => '')).slice(0, 600) : '';
          if (!message) await res?.body?.cancel().catch(() => {});
          if (res?.status !== 413 && res?.status !== 400) h.streak++;
          const restMs = restFor(res?.status ?? null, message, h.streak);
          if (restMs) rest(name, key, providerModel, restMs);
          if (res) last = res;
          launch(); // a failure moves on at once, without waiting for the hedge time
        });
    };
    launch();
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  const path = new URL(req.url).pathname.replace(/^.*\/model/, '');

  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: who } = await admin.auth.getUser(token);
  const user = who?.user?.id;
  if (!user) return refuse(401, 'signed_out', 'Sign in to use AskLaava.');

  try {
    if (req.method === 'GET' && path === '/usage') {
      const now = await meter(user, 'peek');
      return json(200, now.usage, now.left);
    }

    if (req.method === 'POST' && path === '/audio/transcriptions') {
      const spent = await meter(user, 'follow');
      if (!spent.allowed) return refuse(402, 'plan_used_up', 'The free plan is used up.', spent.left);
      const form = await req.formData();
      const model = String(form.get('model') ?? 'whisper-large-v3');
      const res = await upstream(model, '/audio/transcriptions', (providerModel, key) => {
        const copy = new FormData();
        for (const [name, value] of form.entries()) copy.append(name, name === 'model' ? providerModel : value);
        return { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: copy };
      }); // no hedging: a recording is never sent twice
      return new Response(res.body, { status: res.status, headers: { ...CORS, ...spent.left, 'Content-Type': res.headers.get('Content-Type') ?? 'application/json' } });
    }

    if (req.method === 'POST' && path === '/chat/completions') {
      const body = (await req.json()) as { model?: string; tools?: unknown; stream?: boolean; messages?: { role: string }[] };
      const agentStep = Array.isArray(body.tools) && body.tools.length > 0;
      const asked = req.headers.get('x-laava-kind');
      const turnHeader = req.headers.get('x-laava-turn') ?? '';
      const turn = /^[A-Za-z0-9-]{8,64}$/.test(turnHeader) ? turnHeader : null;
      // A typed reply is an agent message, a reply said aloud a voice message; both are counted once per turn. A deep
      // research run's calls share its id: the first is the week's research, the rest of the run is free.
      const kind = agentStep ? 'follow' : asked === 'message' ? 'message' : asked === 'voice' ? 'voice' : asked === 'research' && turn ? 'research' : 'follow';
      // A sketch is follow work until its model's answer shows it is drawing (below).
      const sketch = !agentStep && asked === 'sketch';
      const spent = await meter(user, kind, kind === 'follow' ? null : turn);
      if (!spent.allowed) {
        if (kind === 'voice') return refuse(402, 'voice_used_up', `All ${FREE.voice} voice messages of this month are used.`, spent.left);
        if (kind === 'message') return refuse(402, 'tasks_used_up', `All ${FREE.tasks} agent messages of this month are used.`, spent.left);
        if (kind === 'research') return refuse(402, 'research_used_up', "This week's deep research is used.", { ...spent.left, 'x-laava-resets-at': spent.researchBack ?? spent.left['x-laava-resets-at'] });
        // Follow-up work for one Ask has run out: the job is long, the month's Asks are not used up (owner, 2026-11-17).
        return refuse(402, 'job_too_long', 'This job has used all the work one Ask covers.', spent.left);
      }

      const res = await upstream(String(body.model ?? 'auto'), '/chat/completions', (providerModel, key) => ({
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, model: providerModel }),
      }), body.stream ? HEDGE_MS.stream : HEDGE_MS.whole);
      const headers = { ...CORS, ...spent.left, 'Content-Type': res.headers.get('Content-Type') ?? 'application/json' };

      // A sketch that is drawing is one task (and its turn's message is given back); one that answers NONE is free.
      if (sketch && res.ok && res.body) {
        const { draws, body: stream } = await peekSketch(res.body);
        if (!draws) return new Response(stream, { status: res.status, headers });
        const task = await meter(user, 'sketch', turn);
        if (!task.allowed) {
          await stream.cancel().catch(() => {});
          return refuse(402, 'sketches_used_up', `Sketches use agent messages, and all ${FREE.tasks} of this month are used.`, task.left);
        }
        return new Response(stream, { status: res.status, headers: { ...headers, ...task.left } });
      }

      // An agent's step that starts acting (tool calls, and no tool has answered yet in this conversation) is one task.
      const startsActing = agentStep && !body.stream && res.ok && !(body.messages ?? []).some((m) => m.role === 'tool');
      if (!startsActing) return new Response(res.body, { status: res.status, headers });
      const answer = await res.json();
      if (!answer?.choices?.[0]?.message?.tool_calls?.length) return json(200, answer, headers);
      const task = await meter(user, 'task');
      if (!task.allowed) return refuse(402, 'tasks_used_up', `All ${FREE.tasks} agent messages of this month are used.`, task.left);
      return json(200, answer, { ...headers, ...task.left });
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : 'failed'); // never the request itself
    return refuse(500, 'server_error', 'AskLaava could not answer just now.');
  }
  return refuse(404, 'not_found', 'No such route.');
});
