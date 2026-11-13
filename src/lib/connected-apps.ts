/**
 * Connected apps (Gmail, Slack, Notion … through Composio) and the account itself, as the app sees them. Both
 * go through AskLaava's own server functions (supabase/functions/apps and account) with the signed-in user's
 * token: the app holds no Composio key, and can reach only its own user's connections.
 */

import { useSyncExternalStore } from 'react';
import { accessToken, supabase, SUPABASE_URL } from './supabase';
import { isDesktopShell, openInBrowser } from './desktop-shell';

export interface AppInfo {
  slug: string;
  name: string;
  about: string;
  logo: string;
}
export interface ConnectedAccount {
  id: string;
  app: string;
  /** Who it is in that app, when the app says (an email address). */
  label: string;
  /** The account's picture, when the app gives one. */
  picture?: string;
  since: string;
}

const APPS = `${SUPABASE_URL}/functions/v1/apps`;

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${APPS}${path}`, { ...init, headers: { Authorization: `Bearer ${accessToken()}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } } & T;
  if (!res.ok) throw new Error(body.error?.message ?? `The server said ${res.status}.`);
  return body;
}

// ---------------------------------------------------------------------------
// What is offered and what is connected, shared by Settings, Home and the agents
// ---------------------------------------------------------------------------

interface State {
  apps: AppInfo[];
  accounts: ConnectedAccount[];
  loaded: boolean;
  error: string | null;
  /** The app the user is signing in to right now, in their browser. */
  connecting: string | null;
}
let state: State = { apps: [], accounts: [], loaded: false, error: null, connecting: null };
const listeners = new Set<() => void>();
const set = (change: Partial<State>) => {
  state = { ...state, ...change };
  listeners.forEach((l) => l());
};
export const connectedApps = {
  get: () => state,
  subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)),
};
export const useConnectedApps = () => useSyncExternalStore(connectedApps.subscribe, connectedApps.get);

export async function refreshApps(): Promise<void> {
  try {
    const { apps, accounts } = await call<{ apps: AppInfo[]; accounts: ConnectedAccount[] }>('');
    set({ apps, accounts, loaded: true, error: null });
  } catch (err) {
    set({ loaded: true, error: (err as Error).message });
  }
}

/** How long a sign-in in the browser is waited for, looking every few seconds. */
const CONNECT_WAIT_MS = 4 * 60_000;

/** Opens the app's sign-in in the user's browser; the new connection shows up here as soon as it is made. */
export async function connectApp(slug: string): Promise<void> {
  set({ connecting: slug, error: null });
  try {
    const { url } = await call<{ url: string }>('/connect', { method: 'POST', body: JSON.stringify({ app: slug }) });
    if (isDesktopShell) await openInBrowser(url);
    else window.open(url, '_blank', 'noopener');
    const before = state.accounts.filter((a) => a.app === slug).length;
    const until = Date.now() + CONNECT_WAIT_MS;
    while (Date.now() < until && state.connecting === slug) {
      await new Promise((r) => setTimeout(r, 3000));
      await refreshApps();
      if (state.accounts.filter((a) => a.app === slug).length > before) break;
    }
  } catch (err) {
    set({ error: (err as Error).message });
  } finally {
    if (state.connecting === slug) set({ connecting: null });
  }
}

export const cancelConnecting = () => set({ connecting: null });

export async function disconnectApp(id: string): Promise<void> {
  await call('/disconnect', { method: 'POST', body: JSON.stringify({ id }) });
  set({ accounts: state.accounts.filter((a) => a.id !== id) });
}

// ---------------------------------------------------------------------------
// For agents
// ---------------------------------------------------------------------------

export interface AppAction {
  action: string;
  name: string;
  about: string;
  inputs: unknown;
}
export const findActions = (app: string, query: string) => call<{ actions: AppAction[] }>('/actions', { method: 'POST', body: JSON.stringify({ app, query }) }).then((r) => r.actions);
export const runAction = (action: string, args: Record<string, unknown>) =>
  call<{ successful: boolean; error: string | null; data?: unknown }>('/run', { method: 'POST', body: JSON.stringify({ action, args }) });

// ---------------------------------------------------------------------------
// The account
// ---------------------------------------------------------------------------

/** Everything AskLaava keeps on this PC: chats, settings, that onboarding was seen, the drawing cards' places. */
function forgetThisPc(): void {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith('laava')) localStorage.removeItem(key);
  } catch {
    /* storage unreadable: nothing to clear */
  }
}

/** Signs out; AskLaava starts again at sign-in. Chats and settings stay on this PC. */
export async function logOut(): Promise<void> {
  await supabase.auth.signOut().catch(() => {});
  try {
    localStorage.removeItem('laava.onboarded');
  } catch {
    /* it will show sign-in anyway once the session is gone */
  }
  window.location.reload();
}

/**
 * Deletes the account for good: on the server, the user's connected apps and their account; on this PC, every
 * chat and setting. What the email has used of this month's plan is kept (as a fingerprint of the email), so
 * signing in again continues from it. Then AskLaava starts again at sign-in.
 */
export async function deleteAccount(): Promise<void> {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/account`, { method: 'DELETE', headers: { Authorization: `Bearer ${accessToken()}` } });
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!res.ok) throw new Error(body.error?.message ?? 'The account could not be deleted just now.');
  forgetThisPc();
  await supabase.auth.signOut().catch(() => {});
  window.location.reload();
}

/** The signed-in user's name, email and Google picture, for the Account page and their own connected accounts. */
export async function whoIsSignedIn(): Promise<{ name: string; email: string; picture: string } | null> {
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (!user) return null;
  const meta = user.user_metadata as { full_name?: string; name?: string; avatar_url?: string; picture?: string };
  return { name: meta.full_name ?? meta.name ?? '', email: user.email ?? '', picture: meta.avatar_url ?? meta.picture ?? '' };
}
