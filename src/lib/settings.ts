/**
 * The user's preferences, kept on this computer (localStorage) and shared as
 * an external store, so a switch in Settings takes effect everywhere at once.
 * Every setting here changes real behaviour; nothing is stored for show.
 */

import { useSyncExternalStore } from 'react';

export type Theme = 'dark' | 'light';
export type Accent = 'periwinkle' | 'mint' | 'coral' | 'amber';

export interface Settings {
  /** What AskLaava calls the user. */
  userName: string;
  /** Anything the user wants AskLaava to keep in mind about them. */
  userContext: string;
  /** The island opens when the pointer rests on it (otherwise only on a click or the shortcut). */
  openOnHover: boolean;
  /** Messages that are tasks go to background agents. Off: AskLaava only talks. */
  agentsEnabled: boolean;
  /** The island shows the result when an agent finishes while it is closed. */
  notifyWhenDone: boolean;
  /** The island closes to its small form when an agent opens something in another app. */
  stepAside: boolean;
  theme: Theme;
  accent: Accent;
}

export const DEFAULT_SETTINGS: Settings = {
  userName: '',
  userContext: '',
  openOnHover: true,
  agentsEnabled: true,
  notifyWhenDone: true,
  stepAside: true,
  theme: 'dark',
  accent: 'periwinkle',
};

/** Accent colours as [colour, ink on it] for the dark theme, and the colour for the light theme. */
export const ACCENTS: Record<Accent, { name: string; dark: string; light: string }> = {
  periwinkle: { name: 'Periwinkle', dark: '#a9b8ff', light: '#4f5bd5' },
  mint: { name: 'Mint', dark: '#91d9c4', light: '#1f8a6d' },
  coral: { name: 'Coral', dark: '#ffa48f', light: '#c9503a' },
  amber: { name: 'Amber', dark: '#f3c56b', light: '#96690a' },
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
      if (typeof value === typeof fallback) out[key] = value;
    }
  }
  const settings = out as unknown as Settings;
  if (settings.theme !== 'light') settings.theme = 'dark';
  if (!(settings.accent in ACCENTS)) settings.accent = DEFAULT_SETTINGS.accent;
  return settings;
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

/** Theme and accent are CSS: they are set on the page, where the tokens read them. */
function applyAppearance(settings: Settings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (settings.theme === 'light') root.dataset.laavaTheme = 'light';
  else delete root.dataset.laavaTheme;
  const accent = ACCENTS[settings.accent] ?? ACCENTS.periwinkle;
  root.style.setProperty('--laava-accent', settings.theme === 'light' ? accent.light : accent.dark);
  root.style.setProperty('--laava-focus', settings.theme === 'light' ? accent.light : accent.dark);
}
applyAppearance(current);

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
    applyAppearance(current);
    for (const listener of listeners) listener();
  },
};

export function useSettings(): Settings {
  return useSyncExternalStore(settingsStore.subscribe, settingsStore.get);
}
