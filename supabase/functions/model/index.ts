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
 *   POST /model/chat/completions      header x-laava-kind: message | follow
 *   POST /model/audio/transcriptions  (dictation; follow work)
 *   GET  /model/usage                 what is used and what is left
 *
 * A request that carries tools is an agent's step. It is follow work, except
 * that the step in which an agent starts acting (its first tool call) is one
 * task: that is decided here, from the model's own answer, not by the app.
 *
 * Keys are the function's secrets (GEMINI_KEYS, GROQ_KEYS, OPENROUTER_KEYS,
 * OLLAMA_KEYS, comma-separated). Nothing of a request is stored or logged.
 */

import { createClient } from 'jsr:@supabase/supabase-js@2';

const FREE = { messages: 17, tasks: 17 };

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
  if (model.startsWith('gemini-')) return [['gemini', model]];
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
      return [['gemini', 'gemini-3.1-flash-lite'], ['groq', 'openai/gpt-oss-20b'], ['openrouter', 'google/gemma-4-31b-it:free']];
    default:
      return [];
  }
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, x-laava-kind, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Expose-Headers': 'x-laava-messages-left, x-laava-tasks-left',
};
const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, ...extra, 'Content-Type': 'application/json' } });
/** An error in the shape OpenAI clients read: { error: { message, code } }. */
const refuse = (status: number, code: string, message: string, extra: Record<string, string> = {}) => json(status, { error: { message, code } }, extra);

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

interface Meter {
  allowed: boolean;
  left: Record<string, string>;
  /** What /usage answers with: what is used of each, out of how many, and when the month starts again. */
  usage: { messages: { used: number; limit: number }; tasks: { used: number; limit: number }; resetsAt: string };
}
async function meter(user: string, kind: 'message' | 'task' | 'follow' | 'peek'): Promise<Meter> {
  const { data, error } = await admin.rpc('meter', { p_user: user, p_kind: kind });
  if (error || !data?.[0]) throw new Error(`meter: ${error?.message ?? 'no row'}`);
  const row = data[0] as { allowed: boolean; used_messages: number; used_tasks: number; resets_at: string };
  const usage = { messages: { used: row.used_messages, limit: FREE.messages }, tasks: { used: row.used_tasks, limit: FREE.tasks }, resetsAt: row.resets_at };
  return { allowed: row.allowed, usage, left: { 'x-laava-messages-left': String(Math.max(0, FREE.messages - row.used_messages)), 'x-laava-tasks-left': String(Math.max(0, FREE.tasks - row.used_tasks)) } };
}

const MAX_KEYS_TRIED = 3;
const FIRST_ANSWER_MS = 9000;
/** A key that a provider has just rate-limited for a model is left alone this long; one it refused outright, much longer. */
const REST_MS = { limited: 60_000, refused: 30 * 60_000 };

/**
 * How requests are spread. Every request is its own run of this function, and many run at once: two people
 * asking at the same moment are simply two runs, each with its own key. Each run picks where to start among a
 * provider's keys at random, so no key is everyone's first choice, and remembers (for as long as this instance
 * of the function lives, which is many requests) which key was just limited for which model, so the next
 * request does not spend a second finding that out again. Nothing here is shared state that could be corrupted
 * by two runs at once: the only shared thing is the count of what each person has used, and that is one atomic
 * step in the database (public.meter).
 */
const resting = new Map<string, number>();

/**
 * Sends one request upstream, trying a few keys of each provider that has the model. A key that is refused,
 * rate-limited, slow to begin or meets a server error gives way to the next; any other answer (also a 400: the
 * request itself is wrong) is the answer.
 */
async function upstream(model: string, path: string, makeInit: (providerModel: string, key: string) => RequestInit): Promise<Response> {
  let last: Response | null = null;
  for (const [name, providerModel] of routesFor(model)) {
    const provider = PROVIDERS[name];
    const count = provider.keys.length;
    const start = Math.floor(Math.random() * count);
    const now = Date.now();
    // Keys that are not resting first, in order from a random start; resting ones only if there is nothing else.
    const order = Array.from({ length: count }, (_, i) => (start + i) % count);
    const awake = order.filter((i) => (resting.get(`${name}:${i}:${providerModel}`) ?? 0) <= now);
    for (const i of (awake.length ? awake : order).slice(0, MAX_KEYS_TRIED)) {
      const slow = new AbortController();
      const timer = setTimeout(() => slow.abort(), FIRST_ANSWER_MS);
      const res = await fetch(`${provider.base}${path}`, { ...makeInit(providerModel, provider.keys[i]), signal: slow.signal }).catch(() => null);
      clearTimeout(timer); // once it has begun to answer it may take as long as it needs
      if (res && res.status !== 401 && res.status !== 403 && res.status !== 429 && res.status < 500) return res;
      // Limited, or too slow to begin (a provider under load hangs rather than refusing): either way, not this key for a minute.
      if (!res || res.status === 429) resting.set(`${name}:${i}:${providerModel}`, now + REST_MS.limited);
      if (res?.status === 401 || res?.status === 403) resting.set(`${name}:${i}:${providerModel}`, now + REST_MS.refused);
      await res?.body?.cancel();
      last = res;
    }
  }
  return last ? refuse(last.status === 429 ? 429 : 503, 'all_busy', 'Every route for this model is busy just now.') : refuse(404, 'unknown_model', `No route for the model "${model}".`);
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
      });
      return new Response(res.body, { status: res.status, headers: { ...CORS, ...spent.left, 'Content-Type': res.headers.get('Content-Type') ?? 'application/json' } });
    }

    if (req.method === 'POST' && path === '/chat/completions') {
      const body = (await req.json()) as { model?: string; tools?: unknown; stream?: boolean; messages?: { role: string }[] };
      const agentStep = Array.isArray(body.tools) && body.tools.length > 0;
      const kind = !agentStep && req.headers.get('x-laava-kind') === 'message' ? 'message' : 'follow';
      const spent = await meter(user, kind);
      if (!spent.allowed) return refuse(402, kind === 'message' ? 'messages_used_up' : 'plan_used_up', kind === 'message' ? 'All 17 free messages of this month are used.' : 'The free plan is used up.', spent.left);

      const res = await upstream(String(body.model ?? 'auto'), '/chat/completions', (providerModel, key) => ({
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, model: providerModel }),
      }));
      const headers = { ...CORS, ...spent.left, 'Content-Type': res.headers.get('Content-Type') ?? 'application/json' };

      // An agent's step that starts acting (tool calls, and no tool has answered yet in this conversation) is one task.
      const startsActing = agentStep && !body.stream && res.ok && !(body.messages ?? []).some((m) => m.role === 'tool');
      if (!startsActing) return new Response(res.body, { status: res.status, headers });
      const answer = await res.json();
      if (!answer?.choices?.[0]?.message?.tool_calls?.length) return json(200, answer, headers);
      const task = await meter(user, 'task');
      if (!task.allowed) return refuse(402, 'tasks_used_up', 'All 17 free agent tasks of this month are used.', task.left);
      return json(200, answer, { ...headers, ...task.left });
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : 'failed'); // never the request itself
    return refuse(500, 'server_error', 'AskLaava could not answer just now.');
  }
  return refuse(404, 'not_found', 'No such route.');
});
