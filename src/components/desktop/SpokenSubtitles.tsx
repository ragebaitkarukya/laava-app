/**
 * What AskLaava is saying, as subtitles at the bottom of the screen, like the introduction's: the words already
 * said bright, the rest of the phrase dim, moving on with the voice itself.
 */

import { useSyncExternalStore } from 'react';
import { speaker } from '../../lib/voice/app-speaker';

export function SpokenSubtitles() {
  const { line } = useSyncExternalStore(speaker.subscribe, speaker.getSnapshot);
  if (!line) return null;
  return (
    <p className="laava-tour-line laava-spoken-line" aria-live="polite" data-spoken-line>
      {line.words.map((word, i) => (
        <span key={i} className={i < line.said ? undefined : 'laava-spoken-ahead'}>
          {i ? ' ' : ''}
          {word}
        </span>
      ))}
    </p>
  );
}
