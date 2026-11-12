/**
 * The introduction spoken once after signing in: the recording, and each
 * subtitle with the second it starts at.
 *
 * The recording is public/onboarding/intro.mp3 (a generated voice the owner
 * chose, 2026-11-13). The times are where each sentence begins in it, from a
 * word-by-word transcription of that file. The subtitles are the owner's own
 * wording; the aside in brackets is written, not spoken. If the recording is
 * replaced, the times must be taken again from the new one.
 *
 * When the recording cannot be played (no sound device, playback blocked) the
 * subtitles are shown at the same times by the clock.
 */
export interface IntroLine {
  at: number;
  text: string;
}

export const INTRO_AUDIO = '/onboarding/intro.mp3';

export const INTRO_LINES: IntroLine[] = [
  { at: 0, text: "Hey, I'm Manas, and I built AskLaava." },
  { at: 3.2, text: "And yeah, it's not my voice (am just too shy T_T)." },
  { at: 5.7, text: "So give me one minute and I'll show you how it works." },
  { at: 9.3, text: 'AskLaava lives up here, at the top of your screen.' },
  { at: 12.4, text: 'It stays out of your way until you want it.' },
  { at: 14.9, text: 'Rest your pointer on it and it opens.' },
  { at: 17.2, text: 'Move away, and it tucks itself back.' },
  { at: 19.7, text: 'Ask it anything.' },
  { at: 21.2, text: 'Type, or press the microphone and just talk.' },
  { at: 24.4, text: 'Say it however it comes out; it works out what you meant.' },
  { at: 27.8, text: "And when words aren't enough, it draws." },
  { at: 30.4, text: 'Ask how a heart works, and it sketches one for you, part by part.' },
  { at: 34.5, text: 'Stuck on something on your screen?' },
  { at: 36.2, text: 'Hold Alt and brush over it.' },
  { at: 38.2, text: 'AskLaava looks only at that part.' },
  { at: 40.5, text: 'It can also do things for you.' },
  { at: 42, text: 'Open an app, find a file, play a song.' },
  { at: 45.3, text: 'Ask, and get on with your work.' },
  { at: 47.3, text: "It tells you when it's done." },
  { at: 49, text: 'AskLaava is AI, so it can make mistakes.' },
  { at: 52.5, text: 'Check anything that matters.' },
  { at: 54.4, text: "That's it. It's all yours." },
];
/** The recording's length, plus a breath before the island takes over. */
export const INTRO_LENGTH = 57.4;

/** The line being said at second `t` (the last one that has started). */
export function lineAt(t: number, lines: readonly IntroLine[] = INTRO_LINES): number {
  let index = 0;
  for (let i = 0; i < lines.length; i++) if (lines[i].at <= t) index = i;
  return index;
}
