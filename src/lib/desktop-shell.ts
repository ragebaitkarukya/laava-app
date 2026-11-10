/**
 * The bridge to the native desktop shell (src-tauri). In a browser none of
 * this is available and every function is a harmless no-op, so the same UI
 * runs as a web preview and as the real desktop companion.
 *
 * On the desktop the app is one transparent window over the whole screen.
 * `trackHitRegions` tells the shell where the UI's surfaces are, so the mouse
 * reaches the user's own apps everywhere else.
 */

import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

export const isDesktopShell = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** A screenshot of the primary monitor as a JPEG data URL, or null when not on the desktop or it failed. */
export async function captureScreen(): Promise<string | null> {
  if (!isDesktopShell) return null;
  try {
    return await invoke<string>('capture_screen');
  } catch (err) {
    console.warn('Screen capture failed:', err);
    return null;
  }
}

/**
 * Calls `handler` when AskLaava is summoned from outside the page (global shortcut, tray),
 * with whether AskLaava already had the keyboard at that moment.
 */
export function onSummon(handler: (hadFocus: boolean) => void): () => void {
  if (!isDesktopShell) return () => {};
  const unlisten = listen<boolean>('laava://summon', (event) => handler(event.payload === true));
  return () => void unlisten.then((off) => off());
}

/** What counts as "the UI" for mouse input: every visible element matching this. */
const SURFACES = '[data-testid="desktop-mascot"], [data-hit-region], .laava-surface';
const POLL_MS = 120;
/** Extra pixels around each surface, so the pointer is caught just before it arrives. */
const MARGIN = 6;

type Region = [number, number, number, number];

function visibleRegions(): Region[] {
  const out: Region[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(SURFACES)) {
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    out.push([Math.round(r.left - MARGIN), Math.round(r.top - MARGIN), Math.round(r.width + MARGIN * 2), Math.round(r.height + MARGIN * 2)]);
  }
  return out;
}

/**
 * Keeps the shell informed of where the UI is. While a mouse button is held
 * the whole window counts as UI, so a drag that outruns its surface is not
 * dropped half-way. Returns a function that stops tracking.
 */
export function trackHitRegions(): () => void {
  if (!isDesktopShell) return () => {};
  let last = '';
  let pressed = false;
  const report = () => {
    const regions: Region[] = pressed ? [[0, 0, window.innerWidth, window.innerHeight]] : visibleRegions();
    const key = JSON.stringify(regions);
    if (key === last) return;
    last = key;
    void invoke('set_hit_regions', { regions }).catch(() => {});
  };
  const down = () => {
    pressed = true;
    report();
  };
  const up = () => {
    pressed = false;
    report();
  };
  window.addEventListener('pointerdown', down, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
  const timer = window.setInterval(report, POLL_MS);
  report();
  return () => {
    window.clearInterval(timer);
    window.removeEventListener('pointerdown', down, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', up, true);
  };
}
