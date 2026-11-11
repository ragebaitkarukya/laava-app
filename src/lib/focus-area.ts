/**
 * The part of the screen the user has marked for AskLaava to look at.
 *
 * Holding Alt and brushing over something with the left button marks it (see
 * components/desktop/FocusArea.tsx). The marked rectangle then stays, unseen,
 * until it is cleared: every question is answered from a picture of that part
 * only, at full sharpness, instead of the whole screen.
 */

import { useSyncExternalStore } from 'react';

/** A rectangle on the screen, in the page's own pixels. */
export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A brush over less than this (in both directions) is a click, not a mark. */
export const MIN_BRUSH = 24;
/** The mark is this much larger than what was brushed, on every side: people brush just inside what they mean. */
const PADDING = 14;

/**
 * The area a brush stroke marks: the box around every point it passed, a
 * little enlarged, kept on the screen. Null when the stroke was only a click.
 */
export function areaOf(points: readonly (readonly [number, number])[], screen: { w: number; h: number }): Area | null {
  if (!points.length) return null;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  if (x1 - x0 < MIN_BRUSH && y1 - y0 < MIN_BRUSH) return null;
  const left = Math.max(0, x0 - PADDING);
  const top = Math.max(0, y0 - PADDING);
  return { x: Math.round(left), y: Math.round(top), w: Math.round(Math.min(screen.w, x1 + PADDING) - left), h: Math.round(Math.min(screen.h, y1 + PADDING) - top) };
}

let current: Area | null = null;
const listeners = new Set<() => void>();

export const focusArea = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  get: (): Area | null => current,
  set(area: Area | null): void {
    current = area;
    for (const listener of listeners) listener();
  },
};

export function useFocusArea(): Area | null {
  return useSyncExternalStore(focusArea.subscribe, focusArea.get);
}

/** What the chat model is told when its picture is only the marked part. */
export const FOCUS_NOTE = 'The picture with this message is not the whole screen: it is only the part of the screen the user marked for you. Answer about what is in that part.';
