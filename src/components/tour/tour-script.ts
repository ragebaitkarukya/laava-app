/**
 * The introduction tour: what the voice says, line by line, and the second each line starts at.
 *
 * The voice is public/onboarding/tour.mp3 (the owner's recording of this script). Until it exists, or when it
 * cannot be played, the tour runs on the clock at these times. The times here are ESTIMATES (about 2.7 words a
 * second); once the recording is in, they are replaced with where each line really starts in it, measured from
 * a word-by-word transcription, and every cursor move (Tour.tsx) follows from them.
 */

export interface TourLine {
  /** Where the line starts, in seconds from the start of the recording. */
  at: number;
  text: string;
}

export const TOUR_AUDIO = '/onboarding/tour.mp3';

export const TOUR_LINES: readonly TourLine[] = [
  { at: 0.5, text: "Hey, I'm Manas. I built AskLaava. And no, this still isn't my voice." },
  { at: 5.6, text: 'Give me one minute. Take your hand off the mouse, AskLaava will show you around itself.' },
  { at: 11.8, text: "That little island at the top is AskLaava. It's always there, never in your way." },
  { at: 17.6, text: 'Rest your mouse on it, and it opens.' },
  { at: 20.9, text: 'Ask it anything. It can see your screen, but only when you ask, and only to answer you.' },
  { at: 27.8, text: "Don't feel like typing? Hold Alt and Space, and just talk." },
  { at: 32.1, text: 'Only care about one part of the screen? Hold Alt and draw around it.' },
  { at: 37.5, text: 'When a picture explains it better, it draws one for you.' },
  { at: 42.5, text: "And it doesn't just talk. It does things." },
  { at: 45.8, text: 'Watch. Hey AskLaava, open YouTube and play the latest video from MrBeast.' },
  { at: 51.5, text: 'Apps, files, a message on Discord, research with real sources. Just say it, and it happens in the background.' },
  { at: 58.8, text: 'Connect Gmail, Calendar, Slack or Notion, and it works right inside them too.' },
  { at: 64.0, text: "And before it sends, deletes or buys anything you didn't ask for, it asks you first." },
  { at: 70.2, text: 'If you ever want to tell me something, good or bad, just Gmail me.' },
  { at: 75.6, text: "That's it. The island's yours now. Go on, ask it something." },
];

/** When the tour ends on the clock (the recording's own end, when it plays). */
export const TOUR_LENGTH = 80.5;

/** The line being said at second `t` (the first before the first line starts). */
export function tourLineAt(t: number): number {
  let index = 0;
  for (let i = 0; i < TOUR_LINES.length; i++) if (TOUR_LINES[i].at <= t) index = i;
  return index;
}

/** The YouTube channel whose newest video plays at line 10, and the draft that opens at line 14. */
export const TOUR_CHANNEL = 'MrBeast';
export const TOUR_GMAIL = {
  to: 'manasj9202@gmail.com',
  subject: 'Hi Manas, about AskLaava',
  body: "Hi Manas,\n\nI just installed AskLaava, and I wanted to say:\n\n",
};
export const gmailDraftUrl = () =>
  `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(TOUR_GMAIL.to)}&su=${encodeURIComponent(TOUR_GMAIL.subject)}&body=${encodeURIComponent(TOUR_GMAIL.body)}`;
