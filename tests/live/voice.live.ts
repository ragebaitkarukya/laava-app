/**
 * The deployed voice route (supabase/functions/voice): refuses anyone not signed in, refuses a long text, and for
 * a signed-in user streams Chris's voice with when each character is said. Spends a few dozen ElevenLabs characters.
 *
 *   LAAVA_ENV_FILE=... pnpm exec vitest run --config vitest.live.config.ts tests/live/voice.live.ts
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { ROUTE, signIn } from './route';

const VOICE = ROUTE.replace(/\/model$/, '/voice/speak');
let route: Awaited<ReturnType<typeof signIn>>;
beforeAll(async () => {
  route = await signIn();
});
afterAll(async () => {
  await route?.restore();
});

it('refuses without a sign-in, and a text that is not one phrase', async () => {
  const anon = await fetch(VOICE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Hi.' }) });
  expect(anon.status).toBe(401);
  const long = await fetch(VOICE, { method: 'POST', headers: { Authorization: `Bearer ${route.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'word '.repeat(120) }) });
  expect(long.status).toBe(413);
});

it('streams the voice with character timings', async () => {
  const started = performance.now();
  const res = await fetch(VOICE, { method: 'POST', headers: { Authorization: `Bearer ${route.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Okay, here it is.' }) });
  expect(res.status).toBe(200);
  const text = await res.text();
  const lines = text.split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const audio = lines.reduce((n, l) => n + (l.audio_base64?.length ?? 0), 0);
  const chars = lines.flatMap((l) => l.alignment?.characters ?? []).join('');
  console.log(`voice route: ${Math.round(performance.now() - started)} ms, ${lines.length} lines, ${audio} base64 chars of audio, said "${chars}"`);
  expect(audio).toBeGreaterThan(10_000);
  expect(chars).toBe('Okay, here it is.');
});

it('says a streamed reply phrase by phrase through the real route, with no gaps, recorded to a file', async () => {
  const { Speaker, VOICE_RATE } = await import('../../src/lib/voice/speech');
  const { readVoice } = await import('../../src/lib/voice/app-speaker');
  const { writeFileSync, mkdirSync } = await import('node:fs');
  // A recording "speaker": every piece is written where it would be heard; the clock runs as real time does.
  const began = performance.now();
  const pieces: { at: number; samples: Float32Array }[] = [];
  const out = { now: () => (performance.now() - began) / 1000, play: (samples: Float32Array, _rate: number, at: number) => void pieces.push({ at, samples }), stop: () => {} };
  const heardAt: number[] = [];
  const speaker = new Speaker({
    fetchVoice: async function* (text, signal) {
      const res = await fetch(VOICE, { method: 'POST', headers: { Authorization: `Bearer ${route.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), signal });
      if (!res.ok || !res.body) throw new Error(`voice ${res.status}`);
      yield* readVoice(res.body);
    },
    audio: () => out,
  });
  speaker.begin();
  // As a chat reply arrives: a few words at a time.
  const reply = "Oh, nice question! The list comes back empty because the function returns before the data arrives. Move that return inside the callback, and you're done.";
  for (const piece of reply.match(/.{1,12}/g)!) {
    speaker.push(piece);
    await new Promise((r) => setTimeout(r, 30));
  }
  speaker.say('That one trips everyone up.', () => heardAt.push(out.now()));
  speaker.end();
  await speaker.done();
  const end = Math.max(...pieces.map((p) => p.at + p.samples.length / VOICE_RATE));
  const start = Math.min(...pieces.map((p) => p.at));
  const all = new Float32Array(Math.ceil(end * VOICE_RATE));
  for (const p of pieces) all.set(p.samples, Math.round(p.at * VOICE_RATE));
  // Gaps: between one piece's end and the next piece's start (sorted by time).
  const sorted = [...pieces].sort((a, b) => a.at - b.at);
  const gaps = sorted.slice(1).map((p, i) => p.at - (sorted[i].at + sorted[i].samples.length / VOICE_RATE));
  const pcm = Buffer.alloc(all.length * 2);
  all.forEach((v, i) => pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32768))), i * 2));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(VOICE_RATE, 24);
  h.writeUInt32LE(VOICE_RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  mkdirSync('measurements/voice-samples', { recursive: true });
  writeFileSync('measurements/voice-samples/speaker-run.wav', Buffer.concat([h, pcm]));
  const said = `speaker: first sound at ${start.toFixed(2)} s, ${(end - start).toFixed(1)} s of speech, ${pieces.length} pieces, largest gap ${(Math.max(0, ...gaps) * 1000).toFixed(0)} ms, last phrase heard at ${heardAt[0]?.toFixed(2)} s`;
  writeFileSync("measurements/voice-samples/speaker-run.txt", said);
  console.log(said);
  expect(Math.max(0, ...gaps)).toBeLessThan(0.02);
  expect(heardAt).toHaveLength(1);
}, 120_000);
