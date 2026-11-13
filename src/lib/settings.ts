/**
 * The user's preferences, kept on this computer (localStorage) and shared as
 * an external store, so a switch in Settings takes effect everywhere at once.
 * Every setting here changes real behaviour; nothing is stored for show.
 */

import { useSyncExternalStore } from 'react';

export interface Settings {
  /** What AskLaava calls the user. */
  userName: string;
  /** Anything the user wants AskLaava to keep in mind about them. */
  userContext: string;
  /** The island opens when the pointer has rested on it for a moment (otherwise only on a click or the shortcut). */
  openOnHover: boolean;
  /** Messages that are tasks go to background agents. Off: AskLaava only talks. */
  agentsEnabled: boolean;
  /** The island shows the result when an agent finishes while it is closed. */
  notifyWhenDone: boolean;
  /** The island closes to its small form when an agent opens something in another app. */
  stepAside: boolean;
  /** A tap when something is pressed, and a few notes when a job starts and ends. */
  sounds: boolean;
  /** The microphone dictation listens to (its device id); empty for Windows' own default. */
  microphoneId: string;
  /** AskLaava shows in screenshots, screen recordings and screen sharing. Off: Windows leaves it out of them. */
  showInCaptures: boolean;
  /** AskLaava starts when Windows does, so the island is there from login. */
  startWithWindows: boolean;
  /** What AskLaava may do in each connected app, by its slug (lib/app-access.ts); an app not listed: everything. */
  appAccess: Record<string, 'read' | 'write' | 'all'>;
}

export const DEFAULT_SETTINGS: Settings = {
  userName: '',
  userContext: '',
  openOnHover: true,
  agentsEnabled: true,
  notifyWhenDone: true,
  stepAside: true,
  sounds: true,
  microphoneId: '',
  showInCaptures: false,
  startWithWindows: true,
  appAccess: {},
};

const KEY = 'laava.settings';
/** The onboarding flow's older record; the name and context given there are picked up once. */
const LEGACY_KEY = 'laava_config';

/** Keeps only the saved values that are of the right kind; anything else falls back to its default. */
export function readSettings(saved: unknown): Settings {
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  if (saved && typeof saved === 'object') {
    for (const [key, fallback] of Object.entries(DEFAULT_SETTINGS)) {
      const value = (saved as Record<string, unknown>)[key];
      if (typeof value === typeof fallback && value !== null && Array.isArray(value) === Array.isArray(fallback)) out[key] = value;
    }
  }
  return out as unknown as Settings;
}

function load(): Settings {
  try {
    const saved = localStorage.getItem(KEY);
    // No settings yet: start from the name and context given during onboarding, if any.
    return readSettings(JSON.parse(saved ?? localStorage.getItem(LEGACY_KEY) ?? 'null'));
  } catch {
    return DEFAULT_SETTINGS; // unreadable storage
  }
}

let current: Settings = typeof localStorage === 'undefined' ? DEFAULT_SETTINGS : load();
const listeners = new Set<() => void>();

export const settingsStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  get: (): Settings => current,
  set(change: Partial<Settings>): void {
    current = { ...current, ...change };
    try {
      localStorage.setItem(KEY, JSON.stringify(current));
    } catch {
      // Storage full or blocked: the setting still holds for this session.
    }
    for (const listener of listeners) listener();
  },
};

export function useSettings(): Settings {
  return useSyncExternalStore(settingsStore.subscribe, settingsStore.get);
}
