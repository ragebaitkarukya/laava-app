/**
 * AskLaava speaking (owner, 2026-11-16): a spoken question's reply is said phrase by phrase while it is still being
 * written, with no gap between phrases, the words lit up by the voice's own timings, the computer's voice when the
 * voice service fails, and quiet at once when stopped.
 */
import { describe, expect, it } from 'vitest';
import { cueIndex, PhraseCutter, Speaker, speakable, wordStarts, type AudioOut, type VoiceChunk } from '../../src/lib/voice/speech.ts';
import { readVoice } from '../../src/lib/voice/app-speaker.ts';

describe('cutting a reply into phrases', () => {
  it('says each sentence as soon as it ends, and the first one sooner at a comma', () => {
    const cut = new PhraseCutter();
    expect(cut.push('Okay, so the list comes back empty because')).toEqual([]);
    expect(cut.push(' the function returns too early, which is common. Move ')).toEqual(['Okay, so the list comes back empty because the function returns too early,', 'which is common.']);
    expect(cut.push('it inside.\nDone')).toEqual(['Move it inside.']);
    expect(cut.flush()).toEqual(['Done']);
  });

  it('never reads out code, addresses, citation numbers or Markdown marks', () => {
    expect(speakable('**Bold** and `x` from [the docs](https://a.b/c) [2]. See https://x.y/z')).toBe('Bold and x from the docs . See');
    const cut = new PhraseCutter();
    const said = [...cut.push('Here it is:\n```js\nconst a = 1;\n```\n- First point.\n'), ...cut.flush()];
    expect(said).toEqual(['Here it is:', 'First point.']);
  });
});

it('finds when each word starts from when its characters start', () => {
  expect(wordStarts('Hi there you', [...'Hi there you'], [0, 0.1, 0.2, 0.3, 0.35, 0.4, 0.45, 0.5, 0.6, 0.7, 0.8, 0.9])).toEqual([0, 0.3, 0.7]);
});

it('reads the voice route’s lines into pieces of sound, keeping an odd byte for the next piece', async () => {
  const b64 = (bytes: number[]) => btoa(String.fromCharCode(...bytes));
  const lines = `${JSON.stringify({ audio_base64: b64([1, 0, 2]), alignment: { characters: ['H', 'i'], character_start_times_seconds: [0, 0.1] } })}\n${JSON.stringify({ audio_base64: b64([0]), alignment: null })}\n`;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(new TextEncoder().encode(lines.slice(0, 30)));
      c.enqueue(new TextEncoder().encode(lines.slice(30)));
      c.close();
    },
  });
  const pieces: VoiceChunk[] = [];
  for await (const p of readVoice(body)) pieces.push(p);
  expect(pieces.map((p) => [...p.pcm])).toEqual([[1], [2]]);
  expect(pieces[0].chars).toEqual(['H', 'i']);
});

/** A clock the test moves, and a record of what was played when. */
function fakeSpeakers() {
  let t = 0;
  const played: { at: number; seconds: number }[] = [];
  const out: AudioOut = { now: () => t, play: (s, rate, at) => played.push({ at, seconds: s.length / rate }), stop: () => played.push({ at: -1, seconds: 0 }) };
  return { out, played, advance: (s: number) => (t += s) };
}
const second = (chars = 'x') => ({ pcm: new Int16Array(22050), chars: [...chars], starts: [...chars].map((_, i) => i * 0.1) });
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('the speaker', () => {
  it('plays phrases back to back as their voices arrive, runs what goes with each as it starts, and ends', async () => {
    const speakers = fakeSpeakers();
    const asked: string[] = [];
    const started: string[] = [];
    const speaker = new Speaker({
      fetchVoice: async function* (text) {
        asked.push(text);
        yield second();
      },
      audio: () => speakers.out,
    });
    speaker.say('First phrase.', () => started.push('mark'));
    speaker.say('Second phrase.', () => started.push('write'));
    speaker.end();
    // Let the clock run as sound would.
    const timer = setInterval(() => speakers.advance(0.2), 5);
    await speaker.done();
    clearInterval(timer);
    expect(asked).toEqual(['First phrase.', 'Second phrase.']);
    expect(started).toEqual(['mark', 'write']);
    // The second phrase starts exactly where the first ends: no gap.
    expect(speakers.played).toHaveLength(2);
    expect(speakers.played[1].at).toBeCloseTo(speakers.played[0].at + 1, 5);
    expect(speaker.getSnapshot()).toEqual({ speaking: false, line: null });
  });

  it('runs a cue the moment its word is said, by the voice timing, not when the phrase starts', async () => {
    const speakers = fakeSpeakers();
    const text = 'This enzyme here, Rubisco, does the work.';
    const starts = [...text].map((_, i) => i * 0.05); // Rubisco starts at character 18: 0.9 s in
    const speaker = new Speaker({
      fetchVoice: async function* () {
        yield { pcm: new Int16Array(22050 * 2), chars: [...text], starts };
      },
      audio: () => speakers.out,
    });
    let startedAt = -1;
    let cuedAt = -1;
    speaker.say(text, () => (startedAt = speakers.out.now()), { word: 'Rubisco', run: () => (cuedAt = speakers.out.now()) });
    speaker.end();
    const timer = setInterval(() => speakers.advance(0.01), 2);
    await speaker.done();
    clearInterval(timer);
    expect(cueIndex(text.split(' '), 'Rubisco')).toBe(3);
    expect(cuedAt - startedAt).toBeGreaterThan(0.6);
    expect(cuedAt - startedAt).toBeLessThan(0.9);
  });

  it('lets the computer say a phrase the voice service could not', async () => {
    const said: string[] = [];
    const speaker = new Speaker({
      fetchVoice: async function* () {
        throw new Error('voice 503');
      },
      audio: () => fakeSpeakers().out,
      fallback: async (text) => void said.push(text),
    });
    speaker.say('Still heard.');
    speaker.end();
    await speaker.done();
    expect(said).toEqual(['Still heard.']);
  });

  it('goes quiet at once when stopped, and says nothing queued after that', async () => {
    const speakers = fakeSpeakers();
    const asked: string[] = [];
    const speaker = new Speaker({
      fetchVoice: async function* (text) {
        asked.push(text);
        yield second();
      },
      audio: () => speakers.out,
    });
    speaker.begin();
    speaker.push('One. Two. Three. Four. Five.');
    await tick();
    speaker.stop();
    await speaker.done();
    expect(speakers.played.some((p) => p.at === -1)).toBe(true);
    expect(asked.length).toBeLessThanOrEqual(3); // the first and at most two fetched ahead
    expect(speaker.getSnapshot().speaking).toBe(false);
  });
});
