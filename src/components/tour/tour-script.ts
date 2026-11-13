/**
 * The introduction tour: what the voice says, line by line, and the second each line starts at.
 *
 * The voice is public/onboarding/tour.mp3: the owner's recording of this script (ElevenLabs, "Adam",
 * 2026-11-13, 70.5 s). The times are where each line starts in it, as the owner measured them; when the
 * recording cannot be played, the tour runs on the clock at the same times. If the recording is replaced, the
 * times must be measured again from the new one; every cursor move (Tour.tsx) is pinned to a line and follows.
 */

export interface TourLine {
  /** Where the line starts, in seconds from the start of the recording. */
  at: number;
  text: string;
}

export const TOUR_AUDIO = '/onboarding/tour.mp3';

export const TOUR_LINES: readonly TourLine[] = [
  { at: 0, text: "Hey, I'm Manas. I built AskLaava, and yeah, this isn't my voice, but never mind." },
  { at: 7.26, text: 'Give me one minute. Take your hand off the mouse. AskLaava will show you around itself.' },
  { at: 12.7, text: "That little island at the top is AskLaava. It's always there, never in your way." },
  { at: 18.08, text: 'Rest your mouse on it, and it opens.' },
  { at: 20.32, text: 'Ask it anything. It can see your screen, but only when you ask, and only to answer you.' },
  { at: 26.18, text: "Don't feel like typing? Hold Alt and Space, and just talk." },
  { at: 30.06, text: 'Only care about one part of the screen? Hold Alt and draw around it.' },
  { at: 34.2, text: 'When a picture explains it better, it draws one for you.' },
  { at: 37.18, text: "And it doesn't just talk, it does things." },
  { at: 40, text: 'Watch. Hey AskLaava, open YouTube and play the latest video from Parrot.' },
  { at: 45.08, text: 'Apps, files, a message on Discord, research with real sources. Just say it, and it happens in the background.' },
  { at: 52.32, text: 'Connect Gmail, Calendar, Slack or Notion, and it works right inside them too.' },
  { at: 57.28, text: "And before it sends, deletes or buys anything you didn't ask for, it asks you first." },
  { at: 62.84, text: 'If you ever want to tell me something, good or bad, just Gmail me.' },
  { at: 66.78, text: "That's it. The island's yours now. Go on, ask it something." },
];

/** When the tour ends on the clock (the recording's own end, when it plays). */
export const TOUR_LENGTH = 70.6;

/** The line being said at second `t` (the first before the first line starts). */
export function tourLineAt(t: number): number {
  let index = 0;
  for (let i = 0; i < TOUR_LINES.length; i++) if (TOUR_LINES[i].at <= t) index = i;
  return index;
}

/** What plays at line 10 ("the latest video from Parrot": the owner chose this video), and the draft that opens at line 14. */
export const TOUR_VIDEO = { channel: 'Parrot', url: 'https://www.youtube.com/watch?v=bHxLy6Qza3M' };
export const TOUR_GMAIL = {
  to: 'manasj9202@gmail.com',
  subject: 'Hi Manas, about AskLaava',
  body: "Hi Manas,\n\nI just installed AskLaava, and I wanted to say:\n\n",
};
export const gmailDraftUrl = () =>
  `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(TOUR_GMAIL.to)}&su=${encodeURIComponent(TOUR_GMAIL.subject)}&body=${encodeURIComponent(TOUR_GMAIL.body)}`;
