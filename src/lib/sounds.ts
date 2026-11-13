/**
 * AskLaava's small sounds: a tap when something is pressed, two rising notes
 * when a job starts, a brighter pair when it finishes, a falling pair when it
 * could not, and two low thumps for onboarding. They are made here from plain tones (no sound files), kept short
 * and quiet, and are silent when the user has turned sounds off.
 */

import { settingsStore } from './settings';

export type Sound = 'tap' | 'start' | 'done' | 'fail' | 'thump' | 'settle' | 'open';

/** One tone: its pitch in Hz, when it starts and how long it rings (ms), and how loud (0..1). */
export interface Tone {
  hz: number;
  at: number;
  ms: number;
  gain: number;
}

/** What each sound is made of. Soft sine tones; nothing longer than a third of a second in all. */
export const SOUNDS: Record<Sound, readonly Tone[]> = {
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
  // The island opening under the pointer: two quick low pulses, like a phone's haptic tap, and a soft tick.
  open: [
    { hz: 120, at: 0, ms: 38, gain: 0.22 },
    { hz: 150, at: 48, ms: 34, gain: 0.16 },
    { hz: 1318, at: 30, ms: 70, gain: 0.018 },
  ],
};

let context: AudioContext | null = null;

/** Plays a sound, unless sounds are off or the browser will not make sound yet (before the first click it may not). */
export function playSound(sound: Sound): void {
  if (!settingsStore.get().sounds || typeof AudioContext === 'undefined') return;
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    const now = context.currentTime;
    for (const tone of SOUNDS[sound]) {
      const start = now + tone.at / 1000;
      const end = start + tone.ms / 1000;
      const oscillator = context.createOscillator();
      const volume = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = tone.hz;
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

/** Taps for everything pressable inside AskLaava's own surfaces. Returns a function that stops it. */
export function tapOnPress(root: Document = document): () => void {
  const onDown = (event: PointerEvent) => {
    const pressed = (event.target as Element | null)?.closest?.('button, [role="tab"], [role="switch"], a');
    if (pressed && !pressed.hasAttribute('disabled') && pressed.closest('.laava-surface')) playSound('tap');
  };
  root.addEventListener('pointerdown', onDown, true);
  return () => root.removeEventListener('pointerdown', onDown, true);
}
