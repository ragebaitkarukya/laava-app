/**
 * AskLaava's voice: one short phrase of a reply in, the voice saying it out, as it is made.
 *
 *   POST /voice/speak   { "text": "One phrase of the reply." }
 *   POST /voice/warm    (no body) the user has started speaking: wake up, check the sign-in, open ElevenLabs
 *
 * Answers ElevenLabs' stream as it comes: one JSON object per line, each with a piece of audio (base64, 16-bit
 * PCM, 22,050 Hz, mono) and, now and then, when each character of the text is said (seconds from the start). The
 * app plays the pieces in order and shows the words as they are said.
 *
 * Only the signed-in user may ask; the voice and model are fixed here (owner, 2026-11-16: ElevenLabs Eleven v4,
 * the voice "Chris", English), so nobody can use the keys for anything else. The keys are the function's secret
 * ELEVENLABS_KEYS (comma-separated), never in the app. Each phrase goes to the key that has said the least so far,
 * so the keys' monthly characters are used evenly; a key that refuses (its month used up, or too many at once) is
 * left alone for a while and the phrase goes to the next. Nothing of a request is stored or logged.
 */

import { createClient } from 'jsr:@supabase/supabase-js@2';

const VOICE = 'iP95p4xoKVk53GoZ742B'; // "Chris - Charming, Down-to-Earth", chosen by the owner 2026-11-16
const MODEL = 'eleven_v4';
const FORMAT = 'pcm_22050';
/** One phrase at a time: a reply is spoken phrase by phrase, so a long text here is not a phrase. */
const MAX_CHARS = 400;
/** What one person may have said in an hour (a soft guard: each copy of this function counts on its own). */
const HOURLY_CHARS = 6000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info, x-laava-turn',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const refuse = (status: number, code: string, message: string) => new Response(JSON.stringify({ error: { code, message } }), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const KEYS = (Deno.env.get('ELEVENLABS_KEYS') ?? '').split(',').map((k) => k.trim()).filter(Boolean);

/** Characters each key has said through this copy of the function, and until when a key is left alone. */
const said = KEYS.map(() => 0);
const restUntil = KEYS.map(() => 0);
const perUser = new Map<string, { hour: number; chars: number }>();

/** The keys to try, the one that has said least first (ties in random order), resting ones left out. */
function keyOrder(): number[] {
  const now = Date.now();
  return KEYS.map((_, i) => i)
    .filter((i) => restUntil[i] <= now)
    .sort((a, b) => said[a] - said[b] || Math.random() - 0.5);
}

/** How long a refusing key is left alone: its month used up for hours (checked again later), a burst for a minute. */
function restFor(status: number, body: string): number {
  if (/quota_exceeded|character_limit|insufficient/i.test(body) || status === 402) return 6 * 60 * 60_000;
  if (status === 401) return 6 * 60 * 60_000;
  if (status === 429) return 60_000;
  return status >= 500 ? 15_000 : 0;
}

/**
 * Who a sign-in belongs to, remembered for a few minutes: asking Supabase Auth on every phrase cost a quarter to half
 * a second before AskLaava's voice could start (measured 2026-11-16). A token is only ever remembered after Auth
 * said whose it is, and never past its own expiry.
 */
const known = new Map<string, { user: string; until: number }>();
/** Turns already counted as a voice message, by user: the rest of the reply's phrases are spoken without asking again. */
const spoken = new Map<string, number>();
const SPOKEN_MS = 10 * 60_000;
const KNOWN_MS = 5 * 60_000;
async function userOf(token: string): Promise<string | null> {
  const had = known.get(token);
  if (had && had.until > Date.now()) return had.user;
  const { data: who } = await admin.auth.getUser(token);
  const user = who?.user?.id ?? null;
  if (!user) return null;
  let expires = 0;
  try {
    const part = (token.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/');
    expires = Number(JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '='))).exp ?? 0) * 1000;
  } catch {
    // An unreadable expiry: remembered for the few minutes only.
  }
  if (known.size > 2000) known.clear();
  known.set(token, { user, until: Math.min(Date.now() + KNOWN_MS, expires || Date.now() + KNOWN_MS) });
  return user;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  const path = new URL(req.url).pathname.replace(/^.*\/voice/, '');
  if (req.method !== 'POST' || (path !== '/speak' && path !== '/warm')) return refuse(404, 'not_found', 'Nothing here.');

  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const user = await userOf(token).catch(() => null);
  if (!user) return refuse(401, 'signed_out', 'Sign in to use AskLaava.');
  // The app is about to ask for a reply aloud (the user is speaking): this copy of the function is now awake and
  // knows the sign-in, and its connection to ElevenLabs is open, so the first phrase starts sooner.
  if (path === '/warm') {
    await fetch(`https://api.elevenlabs.io/v1/voices/${VOICE}`, { method: 'HEAD', headers: { 'xi-api-key': KEYS[0] ?? '' } }).catch(() => null);
    return new Response(null, { status: 204, headers: CORS });
  }

  const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === 'string' ? body.text.replace(/\s+/g, ' ').trim() : '';
  if (!text) return refuse(400, 'no_text', 'Nothing to say.');
  if (text.length > MAX_CHARS) return refuse(413, 'too_long', `One phrase at a time (at most ${MAX_CHARS} characters).`);

  const hour = Math.floor(Date.now() / 3_600_000);
  const use = perUser.get(user);
  const usedThisHour = use && use.hour === hour ? use.chars : 0;
  if (usedThisHour + text.length > HOURLY_CHARS) return refuse(429, 'voice_busy', 'AskLaava has talked a lot this hour; replies are written for now.');
  if (!KEYS.length) return refuse(503, 'no_voice', 'The voice is not set up.');

  // Speaking is a voice message (owner, 2026-11-16: 7 a month). The reply's turn was counted as one by the model route
  // (asked as "voice"), or is counted here now (a job's result read aloud); a turn counted as an agent message, or no
  // voice messages left, is not spoken. Asked alongside the voice itself, so it costs no time. Copies of the app from
  // before 0.4.1 send no turn: their speech is counted a voice message a minute.
  const turnHeader = req.headers.get('x-laava-turn') ?? '';
  const turn = /^[A-Za-z0-9-]{8,64}$/.test(turnHeader) ? turnHeader : `legacy-${user}-${Math.floor(Date.now() / 60_000)}`;
  const spokenKey = `${user}|${turn}`;
  const counted: Promise<boolean> =
    (spoken.get(spokenKey) ?? 0) > Date.now()
      ? Promise.resolve(true)
      : Promise.resolve(admin.rpc('meter', { p_user: user, p_kind: 'voice', p_turn: turn })).then(({ data, error }) => !error && data?.[0]?.allowed === true, () => false);

  for (const i of keyOrder()) {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE}/stream/with-timestamps?output_format=${FORMAT}`, {
      method: 'POST',
      headers: { 'xi-api-key': KEYS[i], 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model_id: MODEL }),
    }).catch(() => null);
    if (res?.ok && res.body) {
      if (!(await counted)) {
        await res.body.cancel().catch(() => {});
        return refuse(402, 'voice_used_up', 'All 7 voice messages of this month are used.');
      }
      if (spoken.size > 5000) spoken.clear();
      spoken.set(spokenKey, Date.now() + SPOKEN_MS);
      said[i] += text.length;
      perUser.set(user, { hour, chars: usedThisHour + text.length });
      return new Response(res.body, { status: 200, headers: { ...CORS, 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' } });
    }
    const why = res ? await res.text().catch(() => '') : '';
    const rest = restFor(res?.status ?? 500, why);
    if (rest) restUntil[i] = Date.now() + rest;
  }
  return refuse(503, 'voice_busy', 'The voice is busy just now; the reply is written in the chat.');
});
