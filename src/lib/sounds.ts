/**
 * AskLaava's small sounds: a tap when something is pressed, two rising notes
 * when a job starts, a brighter pair when it finishes, a falling pair when it
 * could not, and two low thumps for onboarding. They are made here from plain tones (no sound files), kept short
 * and quiet, and are silent when the user has turned sounds off.
 */

import { settingsStore } from './settings';

export type Sound = 'tap' | 'start' | 'done' | 'fail' | 'thump' | 'settle' | 'open' | 'erase';

/** One rub of an eraser on paper: a burst of filtered noise. When it starts and how long it lasts (ms), how loud (0..1), and the paper's pitch (Hz) as the stroke goes. */
export interface Rub {
  at: number;
  ms: number;
  gain: number;
  hz: number;
  to: number;
}

/**
 * Erasing a sketch (owner, 2026-11-16: "a pencil rubbing, vanishing sound ... like a whoosh ... when we vanish or close
 * the card, SlipPad, 3D, everything"; then, of the first version: "very harsh, distorted. I need a soft, soothing ...
 * audio"): two light brushes of an eraser, low and broad, under one soft breath of a whoosh that falls away, with a
 * quiet falling note like a small sigh. Nothing bright: no noise above about 1.6 kHz, every edge eased. Made from
 * noise and a tone, like the sounds below: no sound file.
 */
export const ERASE: {
  rubs: readonly Rub[];
  whoosh: { at: number; ms: number; gain: number; from: number; to: number };
  sigh: { at: number; ms: number; gain: number; hz: number; to: number };
} = {
  rubs: [
    { at: 0, ms: 170, gain: 0.03, hz: 1200, to: 850 },
    { at: 150, ms: 160, gain: 0.022, hz: 1050, to: 760 },
  ],
  whoosh: { at: 40, ms: 600, gain: 0.05, from: 1500, to: 200 },
  sigh: { at: 130, ms: 460, gain: 0.016, hz: 740, to: 494 },
};

/** One tone: its pitch in Hz, when it starts and how long it rings (ms), and how loud (0..1). */
export interface Tone {
  hz: number;
  at: number;
  ms: number;
  gain: number;
  /** A pitch it glides up to, quickly, at its start: a rising "bloop" is what makes a water drop sound liquid. */
  to?: number;
}

/** What each sound is made of. Soft sine tones; nothing longer than a third of a second in all. */
export const SOUNDS: Record<Exclude<Sound, 'erase'>, readonly Tone[]> = {
  tap: [{ hz: 880, at: 0, ms: 45, gain: 0.03 }],
  start: [
    { hz: 587, at: 0, ms: 80, gain: 0.045 },
    { hz: 784, at: 70, ms: 110, gain: 0.045 },
  ],
  done: [
    { hz: 784, at: 0, ms: 90, gain: 0.05 },
    { hz: 1047, at: 85, ms: 190, gain: 0.05 },
  ],
  // Low and short, like something with weight being set down: onboarding's steps.
  thump: [
    { hz: 82, at: 0, ms: 170, gain: 0.3 },
    { hz: 164, at: 0, ms: 70, gain: 0.08 },
  ],
  // The same weight coming to rest in its place, with a small bright note after it.
  settle: [
    { hz: 65, at: 0, ms: 240, gain: 0.32 },
    { hz: 130, at: 0, ms: 90, gain: 0.1 },
    { hz: 1047, at: 150, ms: 200, gain: 0.035 },
  ],
  fail: [
    { hz: 392, at: 0, ms: 110, gain: 0.045 },
    { hz: 311, at: 100, ms: 180, gain: 0.045 },
  ],
  // The island opening under the pointer: three soft water drops, each a quick rising bloop, smaller and higher
  // one after another (owner, 2026-11-13: "soothing, bubbly, liquid"). Nothing low, nothing sharp.
  open: [
    { hz: 340, to: 860, at: 0, ms: 120, gain: 0.06 },
    { hz: 560, to: 1350, at: 75, ms: 100, gain: 0.042 },
    { hz: 820, to: 1900, at: 140, ms: 80, gain: 0.022 },
  ],
};

let context: AudioContext | null = null;

/** Plays a sound, unless sounds are off or the browser will not make sound yet (before the first click it may not). */
export function playSound(sound: Sound): void {
  if (!settingsStore.get().sounds || typeof AudioContext === 'undefined') return;
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    if (sound === 'erase') return erase(context);
    const now = context.currentTime;
    for (const tone of SOUNDS[sound]) {
      const start = now + tone.at / 1000;
      const end = start + tone.ms / 1000;
      const oscillator = context.createOscillator();
      const volume = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(tone.hz, start);
      if (tone.to) oscillator.frequency.exponentialRampToValueAtTime(tone.to, start + (tone.ms / 1000) * 0.55);
      // A quick rise and a soft fall, so the tone has no click at either end.
      volume.gain.setValueAtTime(0, start);
      volume.gain.linearRampToValueAtTime(tone.gain, start + 0.006);
      volume.gain.exponentialRampToValueAtTime(0.0001, end);
      oscillator.connect(volume).connect(context.destination);
      oscillator.start(start);
      oscillator.stop(end + 0.02);
    }
  } catch {
    // No sound is never a reason for anything else to fail.
  }
}

let noise: AudioBuffer | null = null;

/** The eraser: two low, broad brushes of noise, a low-passed whoosh falling away, and a soft falling sine. */
export function erase(ctx: BaseAudioContext): void {
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    // Noise smoothed hard (close to brown noise): a breath, not a hiss.
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      last = last * 0.86 + (Math.random() * 2 - 1) * 0.14;
      data[i] = last * 2.4;
    }
  }
  const now = ctx.currentTime;
  const burst = (at: number, ms: number, gain: number, filter: BiquadFilterNode) => {
    const start = now + at / 1000;
    const end = start + ms / 1000;
    const source = ctx.createBufferSource();
    source.buffer = noise;
    const volume = ctx.createGain();
    // It breathes in slowly and fades out slowly: no edge anywhere.
    volume.gain.setValueAtTime(0, start);
    volume.gain.linearRampToValueAtTime(gain, start + (end - start) * 0.4);
    volume.gain.exponentialRampToValueAtTime(0.0001, end);
    source.connect(filter).connect(volume).connect(ctx.destination);
    source.start(start, Math.random() * 0.4);
    source.stop(end + 0.02);
    return { start, end };
  };
  for (const rub of ERASE.rubs) {
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 0.55;
    const { start, end } = burst(rub.at, rub.ms, rub.gain, band);
    band.frequency.setValueAtTime(rub.hz, start);
    band.frequency.exponentialRampToValueAtTime(rub.to, end);
  }
  const w = ERASE.whoosh;
  const low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.Q.value = 0.5;
  const { start, end } = burst(w.at, w.ms, w.gain, low);
  low.frequency.setValueAtTime(w.from, start);
  low.frequency.exponentialRampToValueAtTime(w.to, end);
  // The sigh: a soft sine gliding down a fifth, eased in over 80 ms.
  const s = ERASE.sigh;
  const sStart = now + s.at / 1000;
  const sEnd = sStart + s.ms / 1000;
  const tone = ctx.createOscillator();
  const level = ctx.createGain();
  tone.type = 'sine';
  tone.frequency.setValueAtTime(s.hz, sStart);
  tone.frequency.exponentialRampToValueAtTime(s.to, sEnd);
  level.gain.setValueAtTime(0, sStart);
  level.gain.linearRampToValueAtTime(s.gain, sStart + 0.08);
  level.gain.exponentialRampToValueAtTime(0.0001, sEnd);
  tone.connect(level).connect(ctx.destination);
  tone.start(sStart);
  tone.stop(sEnd + 0.02);
}

/** Taps for everything pressable inside AskLaava's own surfaces. Returns a function that stops it. */
export function tapOnPress(root: Document = document): () => void {
  const onDown = (event: PointerEvent) => {
    const pressed = (event.target as Element | null)?.closest?.('button, [role="tab"], [role="switch"], a');
    if (pressed && !pressed.hasAttribute('disabled') && pressed.closest('.laava-surface')) playSound('tap');
  };
  root.addEventListener('pointerdown', onDown, true);
  return () => root.removeEventListener('pointerdown', onDown, true);
}
