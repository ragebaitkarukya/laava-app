/**
 * Marks stay on the screen until it moves under them (owner, 2026-11-14): the shell watches the part of the
 * screen the marks are on and says when it scrolled, another window came over it, or Esc was pressed
 * (watch_screen in src-tauri/src/lib.rs); the marks then fade away.
 */

import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { isDesktopShell } from '../desktop-shell';
import { boundsOf } from './locate';
import type { InkMark } from './place';

const SCREEN_MOVED_EVENT = 'laava://screen-moved';

/**
 * Watches the screen under `marks`. With `sinceLook` the screen is compared with the look the marks were made
 * from (a scroll while the answer was coming is caught too); without it (AskLaava shows in captures, so its own
 * marks are in every shot) with the screen as it is now, once the marks are drawn.
 */
export function watchMarks(marks: readonly InkMark[], sinceLook: boolean): void {
  if (!isDesktopShell || !marks.length) return;
  const scale = window.devicePixelRatio;
  const b = boundsOf(marks.map((m) => m.bounds));
  const pad = 12;
  const area = [(b.x - pad) * scale, (b.y - pad) * scale, (b.w + pad * 2) * scale, (b.h + pad * 2) * scale];
  void invoke('watch_screen', { area, sinceLook }).catch((err) => console.warn('Watching the screen failed:', err));
}

export function stopWatching(): void {
  if (isDesktopShell) void invoke('stop_watching_screen').catch(() => {});
}

/** Calls `handler` each time the screen under the marks moved or Esc was pressed. */
export function onScreenMoved(handler: () => void): () => void {
  if (!isDesktopShell) return () => {};
  let unlisten: (() => void) | null = null;
  let cancelled = false;
  void listen(SCREEN_MOVED_EVENT, () => handler()).then((off) => {
    if (cancelled) off();
    else unlisten = off;
  });
  return () => {
    cancelled = true;
    unlisten?.();
  };
}
