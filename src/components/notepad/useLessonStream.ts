/**
 * Owns the live lesson stream for one SlipPad card.
 *
 * Events are buffered and published to React only at visible boundaries
 * (group.commit, chips.add, scene.end), so the host re-renders once per beat
 * rather than once per streamed line. Starting a new lesson aborts the old
 * one; the previous drawing stays on screen until the new lesson's first
 * group commits, and stays if the model declines to draw.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { streamLesson, type LessonResult, type LessonTurn } from '../../lib/lesson-stream';
import type { SlipPadEvent } from '../../lib/drawing-engine/protocol';

const PUBLISH_ON = new Set<SlipPadEvent['t']>(['group.commit', 'chips.add', 'scene.end']);

export function useLessonStream() {
  const [events, setEvents] = useState<readonly SlipPadEvent[] | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  const start = useCallback(
    (history: readonly LessonTurn[]) => {
      cancel();
      const controller = new AbortController();
      abortRef.current = controller;
      const buffer: SlipPadEvent[] = [];

      streamLesson(history, {
        signal: controller.signal,
        onEvent: (event) => {
          buffer.push(event);
          if (PUBLISH_ON.has(event.t)) setEvents([...buffer]);
        },
      })
        .then((result: LessonResult) => {
          if (controller.signal.aborted) return;
          const w = window as unknown as { __lastLessonResult?: LessonResult };
          w.__lastLessonResult = result;
          console.info('[SlipPad] lesson stream finished', {
            drew: result.drew,
            events: result.events,
            rejectedLines: result.issues.filter((i) => i.stage !== 'repair').length,
            repairedLines: result.issues.filter((i) => i.stage === 'repair').length,
            attempts: result.attempts.map((a) => `${a.model}:${a.outcome}:${Math.round(a.ms)}ms`).join(' -> '),
            ...result.timings,
          });
          if (result.issues.length > 0) console.warn('[SlipPad] lesson line issues', result.issues);
          if (result.drew && buffer.length > 0) setEvents([...buffer]);
        })
        .catch((err: Error) => {
          if (err.name !== 'AbortError') console.warn('[SlipPad] lesson stream failed:', err.message);
        });
    },
    [cancel]
  );

  useEffect(() => cancel, [cancel]);

  return { events, start, cancel };
}
