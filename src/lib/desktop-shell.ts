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
import { fetch as shellFetch } from '@tauri-apps/plugin-http';
import { openUrl } from '@tauri-apps/plugin-opener';

export const isDesktopShell = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/**
 * A screenshot of the monitor AskLaava is on as a JPEG data URL, or of one part of it (`area`, in the
 * page's pixels: the part the user marked). Null when not on the desktop or it failed.
 *
 * The window's top-left corner is that monitor's, on any monitor (src-tauri/src/screens.rs), so the
 * page's pixels times its pixel ratio are the monitor's own pixels.
 */
export async function captureScreen(area: { x: number; y: number; w: number; h: number } | null = null): Promise<string | null> {
  if (!isDesktopShell) return null;
  try {
    const scale = window.devicePixelRatio;
    return await invoke<string>('capture_screen', { region: area ? [area.x * scale, area.y * scale, area.w * scale, area.h * scale] : null });
  } catch (err) {
    console.warn('Screen capture failed:', err);
    return null;
  }
}

/** A monitor, in the desktop's physical pixels (the primary's top-left corner is 0, 0), and its scale (1.5 at 150 %). */
export interface ShellScreen {
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
}

/** A name for a monitor, from where it is on the desktop: '' for none (in a browser, or not yet known). */
export function screenKey(screen: ShellScreen | null | undefined): string {
  return screen ? `${screen.x},${screen.y},${screen.width}x${screen.height}` : '';
}

let screenHere = '';
let watchingScreen = false;
const screenListeners = new Set<() => void>();

/**
 * The monitor AskLaava's window is on, by `screenKey`. The shell moves the window to the monitor the
 * pointer is on when AskLaava is called there (Alt + Space, the tray, holding Alt); subscribers hear
 * of each move. Always '' in a browser.
 */
export const overlayScreen = {
  key: (): string => screenHere,
  subscribe(listener: () => void): () => void {
    screenListeners.add(listener);
    if (isDesktopShell && !watchingScreen) {
      watchingScreen = true;
      const set = (screen: ShellScreen | null) => {
        const key = screenKey(screen);
        if (key === screenHere) return;
        screenHere = key;
        for (const each of screenListeners) each();
      };
      void listen<ShellScreen>('laava://screen', (event) => set(event.payload));
      void invoke<ShellScreen | null>('overlay_screen').then(set, () => {});
    }
    return () => void screenListeners.delete(listener);
  },
};

/** A window on the user's screen: its title and the program it belongs to ("chrome", "spotify"). */
export interface OpenWindow {
  title: string;
  app: string;
}

/** What is on the user's screen, as Windows itself reports it (no picture involved). */
export interface ScreenFacts {
  /** The window the user is working in. */
  front: OpenWindow | null;
  /** The other open windows, top first. */
  others: OpenWindow[];
  /** What is playing or paused, per app. */
  playing: { app: string; status: string; title: string; artist: string }[];
}

/**
 * The window in front, the other open windows and what is playing, read from
 * Windows. A browser window's title is the page's or the video's own title,
 * so this is how AskLaava knows what the user is looking at without having to
 * read it off a screenshot. Null when not on the desktop.
 */
export async function readScreenFacts(): Promise<ScreenFacts | null> {
  if (!isDesktopShell) return null;
  try {
    const [windows, playing] = await Promise.all([invoke<{ front: OpenWindow | null; others: OpenWindow[] }>('screen_windows'), invoke<ScreenFacts['playing']>('media_now').catch(() => [])]);
    return { ...windows, playing };
  } catch (err) {
    console.warn('Could not read the open windows:', err);
    return null;
  }
}

let reportKeyboardWish: () => void = () => {};

/**
 * Keeps the shell informed of whether AskLaava wants the keyboard: while the
 * island is open (`isOpen`), or while the user is in one of AskLaava's own
 * controls. The rest of the time its window is invisible, and the shell hands
 * the keyboard back to the app the user was in (otherwise Space would no
 * longer pause their video after the island was put away). Returns a function
 * that stops tracking.
 */
export function trackKeyboardWish(isOpen: () => boolean): () => void {
  if (!isDesktopShell) return () => {};
  let last: boolean | null = null;
  const report = () => {
    const focused = document.activeElement;
    const wants = isOpen() || (focused !== null && focused !== document.body && focused.closest(SURFACES) !== null);
    if (wants === last) return;
    last = wants;
    void invoke('set_wants_keyboard', { wants }).catch(() => {});
  };
  // After a focus change the new owner is known one task later.
  const soon = () => window.setTimeout(report, 0);
  document.addEventListener('focusin', report);
  document.addEventListener('focusout', soon);
  reportKeyboardWish = report;
  report();
  return () => {
    reportKeyboardWish = () => {};
    document.removeEventListener('focusin', report);
    document.removeEventListener('focusout', soon);
  };
}

/** The island opened or closed: tell the shell at once whether the keyboard is still wanted. */
export function keyboardWishChanged(): void {
  reportKeyboardWish();
}

/**
 * Calls `handler` when Alt goes down (true) or up (false), wherever the keyboard is: the page
 * cannot see the key itself while another app has the keyboard. Nothing in a browser.
 */
export function onFocusKey(handler: (down: boolean) => void): () => void {
  if (!isDesktopShell) return () => {};
  const unlisten = listen<boolean>('laava://focus-key', (event) => handler(event.payload === true));
  return () => void unlisten.then((off) => off());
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

/**
 * The text of a web page or feed, fetched by the shell (the page itself is
 * blocked by CORS). Only hosts listed in `src-tauri/capabilities/default.json`
 * are reachable. Rejects when not on the desktop.
 */
export async function fetchText(url: string, signal?: AbortSignal): Promise<string> {
  if (!isDesktopShell) throw new Error('This needs the AskLaava desktop app.');
  const host = new URL(url).host;
  let res: Response;
  try {
    res = await shellFetch(url, {
      signal,
      // A plain desktop browser's headers: without them some sites answer with a reduced or consent page.
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
  } catch (err) {
    throw new Error(`Could not reach ${host}: ${shellErrorText(err)}`);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${host}`);
  return res.text();
}

/**
 * Runs one of the shell's own commands (src-tauri) and gives back its result.
 * Rejects with an Error carrying the shell's reason, in words meant for the
 * user. Not available in a browser.
 */
export async function callShell<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isDesktopShell) throw new Error('This needs the AskLaava desktop app.');
  try {
    return await invoke<T>(command, args);
  } catch (err) {
    throw new Error(shellErrorText(err));
  }
}

/** The shape of `callShell`, for code that takes the shell as a parameter (so tests can hand it a pretend one). */
export type CallShell = typeof callShell;

/** The shell rejects with a plain string, not an Error; this reads either. */
function shellErrorText(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err instanceof Error && err.message) return err.message;
  return 'unknown error';
}

/**
 * Opens a web address in the user's Chrome (a new tab in their own window and
 * profile), or in their default browser when the shell refuses the Chrome launch.
 *
 * shortcut: the launch is detached, so if Chrome is not installed Windows shows
 * its own "cannot find chrome" box and no error reaches this code. Before a
 * trial user without Chrome: look Chrome up in the shell first (App Paths in
 * the registry) and go straight to the default browser when it is absent.
 */
export async function openInBrowser(url: string): Promise<'chrome' | 'default'> {
  if (!isDesktopShell) {
    window.open(url, '_blank', 'noopener');
    return 'default';
  }
  try {
    await openUrl(url, 'chrome');
    return 'chrome';
  } catch (err) {
    console.warn('Chrome did not start; using the default browser:', err);
  }
  try {
    await openUrl(url);
    return 'default';
  } catch (err) {
    throw new Error(`Could not open the browser: ${shellErrorText(err)}`);
  }
}

/**
 * What counts as "the UI" for mouse input: every visible element matching this.
 * A surface that is larger than what it shows (the island, clipped to its
 * current shape) opts out with data-no-hit and marks its real area itself.
 */
const SURFACES = '[data-hit-region], .laava-surface:not([data-no-hit])';
const POLL_MS = 120;
/**
 * The shell is told at least this often, even when nothing moved: it shows the
 * overlay window only while it keeps hearing from the page (see lib.rs).
 */
const HEARTBEAT_MS = 1000;
/** Extra pixels around each surface, so the pointer is caught just before it arrives. */
const MARGIN = 6;

type Region = [number, number, number, number];

let reportNow: () => void = () => {};

/**
 * Tells the shell where the UI is right away, instead of at the next poll.
 * A surface that has just grown calls this (after the change is in the page),
 * so a click on its new area is not passed to the app underneath in the
 * meantime.
 */
export function reportHitRegionsNow(): void {
  reportNow();
}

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
 * Keeps the shell informed of where the UI is, and that the page is alive.
 * While a mouse button is held the whole window counts as UI, so a drag that
 * outruns its surface is not dropped half-way. Returns a function that stops
 * tracking.
 */
export function trackHitRegions(): () => void {
  if (!isDesktopShell) return () => {};
  let last = '';
  let lastSentAt = 0;
  let pressed = false;
  const report = () => {
    const regions: Region[] = pressed ? [[0, 0, window.innerWidth, window.innerHeight]] : visibleRegions();
    const key = JSON.stringify(regions);
    if (key === last && performance.now() - lastSentAt < HEARTBEAT_MS) return;
    last = key;
    lastSentAt = performance.now();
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
  reportNow = report;
  report();
  return () => {
    reportNow = () => {};
    window.clearInterval(timer);
    window.removeEventListener('pointerdown', down, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', up, true);
  };
}
