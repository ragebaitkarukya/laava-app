/**
 * AskLaava's small sounds: a tap when something is pressed, two rising notes
 * when a job starts, a brighter pair when it finishes, a falling pair when it
 * could not, and two low thumps for onboarding. They are made here from plain tones (no sound files), kept short
 * and quiet, and are silent when the user has turned sounds off.
 */

import { settingsStore } from './settings';

export type Sound = 'tap' | 'start' | 'done' | 'fail' | 'thump' | 'settle' | 'open' | 'erase';

/**
 * Erasing a sketch (owner, 2026-11-16: "a pencil rubbing, vanishing sound ... like a whoosh ... when we vanish or close
 * the card, SlipPad, 3D, everything"). The first was "very harsh, distorted"; the second, two brushes and a falling
 * note, had "two parts ... I need one continuous smooth shot ... more soft". So: one stroke of softened noise, one
 * smooth swell and fade, its brightness sliding down the whole way, with nothing above about 1 kHz. No sound file.
 */
export const ERASE = { ms: 620, gain: 0.032, from: 1000, to: 160 } as const;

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

/** The eraser: one stroke of softened noise through a low-pass sliding down, under one smooth bell-shaped swell. */
export function erase(ctx: BaseAudioContext): void {
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    // Noise smoothed hard (close to brown noise): a breath, not a hiss.
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      last = last * 0.9 + (Math.random() * 2 - 1) * 0.1;
      data[i] = last * 3;
    }
  }
  const start = ctx.currentTime + 0.005;
  const seconds = ERASE.ms / 1000;
  const source = ctx.createBufferSource();
  source.buffer = noise;
  const low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.Q.value = 0.3;
  low.frequency.setValueAtTime(ERASE.from, start);
  low.frequency.exponentialRampToValueAtTime(ERASE.to, start + seconds);
  // One swell and one fade along a single smooth curve (sine squared, leaning early): no step, no second part.
  const curve = new Float32Array(64);
  for (let i = 0; i < curve.length; i++) {
    const x = i / (curve.length - 1);
    curve[i] = ERASE.gain * Math.sin(Math.PI * Math.pow(x, 0.7)) ** 2;
  }
  const volume = ctx.createGain();
  volume.gain.setValueAtTime(0, start);
  volume.gain.setValueCurveAtTime(curve, start, seconds);
  source.connect(low).connect(volume).connect(ctx.destination);
  source.start(start, Math.random() * 0.3);
  source.stop(start + seconds + 0.02);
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
