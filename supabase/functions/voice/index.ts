/**
 * AskLaava's voice: one short phrase of a reply in, the voice saying it out, as it is made.
 *
 *   POST /voice/speak   { "text": "One phrase of the reply." }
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
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  const path = new URL(req.url).pathname.replace(/^.*\/voice/, '');
  if (req.method !== 'POST' || path !== '/speak') return refuse(404, 'not_found', 'Nothing here.');

  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: who } = await admin.auth.getUser(token);
  const user = who?.user?.id;
  if (!user) return refuse(401, 'signed_out', 'Sign in to use AskLaava.');

  const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === 'string' ? body.text.replace(/\s+/g, ' ').trim() : '';
  if (!text) return refuse(400, 'no_text', 'Nothing to say.');
  if (text.length > MAX_CHARS) return refuse(413, 'too_long', `One phrase at a time (at most ${MAX_CHARS} characters).`);

  const hour = Math.floor(Date.now() / 3_600_000);
  const use = perUser.get(user);
  const usedThisHour = use && use.hour === hour ? use.chars : 0;
  if (usedThisHour + text.length > HOURLY_CHARS) return refuse(429, 'voice_busy', 'AskLaava has talked a lot this hour; replies are written for now.');
  if (!KEYS.length) return refuse(503, 'no_voice', 'The voice is not set up.');

  for (const i of keyOrder()) {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE}/stream/with-timestamps?output_format=${FORMAT}`, {
      method: 'POST',
      headers: { 'xi-api-key': KEYS[i], 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model_id: MODEL }),
    }).catch(() => null);
    if (res?.ok && res.body) {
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
