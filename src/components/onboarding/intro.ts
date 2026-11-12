/**
 * The introduction spoken once after signing in: each line, and the second it
 * starts at. The words are the voiceover script (docs/onboarding-voiceover.md).
 *
 * The recording goes in public/onboarding/intro.mp3. Until it is there the
 * lines are shown at these times without sound. When the recording arrives,
 * set each `at` to where that block starts in it (to the half second) and
 * `INTRO_LENGTH` to its length.
 */
export interface IntroLine {
  at: number;
  text: string;
}

export const INTRO_AUDIO = '/onboarding/intro.mp3';

/** Estimated from the script at a normal speaking pace: replace with the recording's own times. */
export const INTRO_LINES: IntroLine[] = [
  { at: 0, text: "Hey. I'm Manas, and I built AskLaava. Give me one minute and I'll show you how it works." },
  { at: 7, text: 'AskLaava lives up here, at the top of your screen. It stays out of your way until you want it.' },
  { at: 14, text: 'Rest your pointer on it and it opens. Move away, and it tucks itself back.' },
  { at: 20, text: 'Ask it anything. Type, or press the microphone and just talk. Say it however it comes out; it works out what you meant.' },
  { at: 30, text: "And when words aren't enough, it draws. Ask how a heart works, and it sketches one for you, part by part." },
  { at: 39, text: 'Stuck on something on your screen? Hold Alt and brush over it. AskLaava looks only at that part.' },
  { at: 47, text: "It can also do things for you. Open an app, find a file, play a song. Ask, and get on with your work. It tells you when it's done." },
  { at: 58, text: 'AskLaava is AI, so it can make mistakes. Check anything that matters.' },
  { at: 64, text: "That's it. It's all yours." },
];
export const INTRO_LENGTH = 68;

/** The line being said at second `t` (the last one that has started). */
export function lineAt(t: number, lines: readonly IntroLine[] = INTRO_LINES): number {
  let index = 0;
  for (let i = 0; i < lines.length; i++) if (lines[i].at <= t) index = i;
  return index;
}
