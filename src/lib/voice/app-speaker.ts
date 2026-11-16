/**
 * The app's one speaker: AskLaava's voice from the voice route (supabase/functions/voice, ElevenLabs, keys on the
 * server), played through the PC's speakers with Web Audio, the computer's own voice when the route cannot say a
 * phrase, and the subtitles moved on every frame.
 */

import { FREELLMAPI_CONFIG } from '../freellmapi';
import { Speaker, type AudioOut, type FetchVoice, type VoiceChunk } from './speech';

const VOICE_URL = FREELLMAPI_CONFIG.baseUrl.replace(/\/model$/, '/voice/speak');

/** Base64 to bytes. */
function bytes(b64: string): Uint8Array {
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** The route's answer, one JSON object per line, as pieces of voice. An odd byte left over is kept for the next piece. */
export async function* readVoice(body: ReadableStream<Uint8Array>): AsyncIterable<VoiceChunk> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let carry: Uint8Array | null = null;
  const toChunk = (line: string): VoiceChunk | null => {
    let piece: { audio_base64?: string; alignment?: { characters?: string[]; character_start_times_seconds?: number[] } | null };
    try {
      piece = JSON.parse(line);
    } catch {
      return null;
    }
    if (!piece.audio_base64) return null;
    let b = bytes(piece.audio_base64);
    if (carry) {
      const joined = new Uint8Array(carry.length + b.length);
      joined.set(carry);
      joined.set(b, carry.length);
      b = joined;
      carry = null;
    }
    if (b.length % 2) {
      carry = b.slice(-1);
      b = b.slice(0, -1);
    }
    const pcm = new Int16Array(b.buffer, b.byteOffset, b.length / 2);
    const a = piece.alignment;
    return a?.characters && a.character_start_times_seconds ? { pcm, chars: a.characters, starts: a.character_start_times_seconds } : { pcm };
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (value) text += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = text.indexOf('\n')) >= 0) {
      const line = text.slice(0, nl).trim();
      text = text.slice(nl + 1);
      const chunk = line ? toChunk(line) : null;
      if (chunk) yield chunk;
    }
    if (done) break;
  }
  const last = text.trim() ? toChunk(text.trim()) : null;
  if (last) yield last;
}

const fetchVoice: FetchVoice = async function* (text, signal, turn) {
  const res = await fetch(VOICE_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${FREELLMAPI_CONFIG.apiKey}`, 'Content-Type': 'application/json', ...(turn ? { 'x-laava-turn': turn } : {}) },
    body: JSON.stringify({ text }),
    signal,
  });
  // 402: this month's voice messages are used (the speaker then says nothing more, not even with Windows' voice).
  if (res.status === 402) throw Object.assign(new Error('voice messages used up'), { usedUp: true });
  if (!res.ok || !res.body) throw new Error(`voice ${res.status}`);
  yield* readVoice(res.body);
};

function webAudio(): AudioOut {
  const ctx = new AudioContext();
  void ctx.resume().catch(() => {});
  let sources: AudioBufferSourceNode[] = [];
  return {
    now: () => ctx.currentTime,
    play(samples, rate, at) {
      const buffer = ctx.createBuffer(1, samples.length, rate);
      buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.onended = () => (sources = sources.filter((s) => s !== source));
      source.start(Math.max(at, ctx.currentTime));
      sources.push(source);
    },
    stop() {
      for (const s of sources) {
        try {
          s.stop();
        } catch {
          // already over
        }
      }
      sources = [];
    },
  };
}

/** The computer's own voice (a male English one if there is one), for a phrase the voice service could not say. */
function computerVoice(text: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (typeof speechSynthesis === 'undefined') return resolve();
    const u = new SpeechSynthesisUtterance(text);
    const voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'));
    u.voice = voices.find((v) => /guy|andrew|brian|david|mark|male/i.test(v.name)) ?? voices[0] ?? null;
    u.rate = 1.02;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    signal.addEventListener('abort', () => {
      speechSynthesis.cancel();
      resolve();
    });
    speechSynthesis.speak(u);
  });
}

export const speaker = new Speaker({
  fetchVoice,
  audio: webAudio,
  fallback: computerVoice,
  frame: (tick) => {
    let id = 0;
    const loop = () => {
      tick();
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  },
});

let warmedAt = 0;
/**
 * The user has started speaking (Alt + Space): the voice route is woken up and told who is asking while they talk,
 * so the reply's first phrase starts sooner (measured 2026-11-16: first sound 0.9-1.1 s after a warm-up, 1.1-1.6 s
 * without). At most once a minute; nothing happens if it fails.
 */
export function warmVoice(): void {
  if (Date.now() - warmedAt < 60_000) return;
  warmedAt = Date.now();
  void fetch(VOICE_URL.replace(/\/speak$/, '/warm'), { method: 'POST', headers: { Authorization: `Bearer ${FREELLMAPI_CONFIG.apiKey}` } }).catch(() => {});
}

/**
 * A speaker with no voice: the same pacing (each line takes about as long as it would to say, 14 letters a second),
 * nothing heard, no subtitles, the island not "speaking". Teach mode uses it once the month's voice messages are used
 * (owner, 2026-11-16: "everything can be done ... but only in text ... without any voice of the agent").
 */
export const quietSpeaker = new Speaker({
  fetchVoice: async function* (text) {
    const seconds = text.length / 14;
    yield { pcm: new Int16Array(Math.round(seconds * 22_050)), chars: [...text], starts: [...text].map((_, i) => i / 14) };
  },
  audio: () => ({ now: () => performance.now() / 1000, play: () => {}, stop: () => {} }),
});
