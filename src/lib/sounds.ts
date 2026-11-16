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
 * the card, SlipPad, 3D, everything"): four quick rubs back and forth, each a little softer, the paper's pitch rising on
 * the push and falling on the pull, then a soft whoosh as the last of the graphite is brushed away. Made from noise,
 * like the tones above: no sound file.
 */
export const ERASE: { rubs: readonly Rub[]; whoosh: { at: number; ms: number; gain: number; from: number; to: number } } = {
  rubs: [
    { at: 0, ms: 95, gain: 0.16, hz: 2600, to: 3600 },
    { at: 105, ms: 90, gain: 0.13, hz: 3400, to: 2400 },
    { at: 205, ms: 85, gain: 0.1, hz: 2500, to: 3300 },
    { at: 298, ms: 80, gain: 0.07, hz: 3100, to: 2200 },
  ],
  whoosh: { at: 330, ms: 300, gain: 0.07, from: 2800, to: 380 },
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

/** The eraser: each rub is noise through a band-pass sweeping over the paper's pitch, then a low-passed whoosh. */
export function erase(ctx: BaseAudioContext): void {
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    // Pink-ish noise (white noise smoothed a little): softer, more like paper than hiss.
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      last = last * 0.55 + (Math.random() * 2 - 1) * 0.45;
      data[i] = last;
    }
  }
  const now = ctx.currentTime;
  const burst = (at: number, ms: number, gain: number, filter: BiquadFilterNode) => {
    const start = now + at / 1000;
    const end = start + ms / 1000;
    const source = ctx.createBufferSource();
    source.buffer = noise;
    const volume = ctx.createGain();
    // A rub swells in and dies away, with no click at either end.
    volume.gain.setValueAtTime(0, start);
    volume.gain.linearRampToValueAtTime(gain, start + (end - start) * 0.35);
    volume.gain.exponentialRampToValueAtTime(0.0001, end);
    source.connect(filter).connect(volume).connect(ctx.destination);
    source.start(start, Math.random() * 0.5);
    source.stop(end + 0.02);
    return { start, end };
  };
  for (const rub of ERASE.rubs) {
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 1.1;
    const { start, end } = burst(rub.at, rub.ms, rub.gain, band);
    band.frequency.setValueAtTime(rub.hz, start);
    band.frequency.exponentialRampToValueAtTime(rub.to, end);
  }
  const w = ERASE.whoosh;
  const low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.Q.value = 0.7;
  const { start, end } = burst(w.at, w.ms, w.gain, low);
  low.frequency.setValueAtTime(w.from, start);
  low.frequency.exponentialRampToValueAtTime(w.to, end);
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
