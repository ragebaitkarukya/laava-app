/**
 * Keeping an installed AskLaava up to date. A copy asks, when it starts and
 * every few hours, whether there is a newer version (a small file,
 * latest.json, next to the installer in the public download bucket). A newer
 * one is downloaded in the background and checked against the update key the
 * app was built with: a file anyone else made is refused. It is installed
 * when nothing is in the way: the island is closed and no job is running.
 * Installing closes AskLaava; the installer puts the new version in place and
 * starts it again.
 *
 * The update key's private half never leaves the developer's PC (see
 * scripts/publish-release.mjs); releases are signed with it at build time.
 */

import { useSyncExternalStore } from 'react';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { isDesktopShell } from './desktop-shell';

/** Where updating stands, for the Update button (Settings and Home). */
export type UpdateState = { status: 'idle' | 'checking' | 'none' | 'failed' } | { status: 'ready' | 'installing'; version: string };
let state: UpdateState = { status: 'idle' };
const listeners = new Set<() => void>();
const setState = (next: UpdateState) => {
  state = next;
  listeners.forEach((l) => l());
};
export const getUpdateState = () => state;
export function useUpdateState(): UpdateState {
  return useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), getUpdateState);
}

/** How often a running copy asks again. */
const EVERY_MS = 4 * 60 * 60 * 1000;
/** The first question waits a little, so it does not compete with the app starting up. */
const FIRST_AFTER_MS = 20_000;
/** While something is in the way, a ready update is tried again this often. */
const RETRY_MS = 60_000;

export interface UpdateHooks {
  /** True while the island is open or a job is running: the update waits. */
  busy: () => boolean;
  /** Told the moment the update is about to be put in place (AskLaava will close for a few seconds). */
  installing?: (version: string) => void;
}

let ready: Update | null = null;

async function lookForUpdate(): Promise<void> {
  if (ready || state.status === 'checking' || state.status === 'installing') return;
  setState({ status: 'checking' });
  try {
    const update = await check();
    if (!update) return setState({ status: 'none' });
    await update.download();
    ready = update;
    setState({ status: 'ready', version: update.version });
  } catch (err) {
    // No network, or no release published yet: nothing to do until the next time.
    console.warn('Update check failed:', err);
    setState({ status: 'failed' });
  }
}

/** The "Check for updates" button: asks now instead of waiting for the next time. */
/**
 * Only an installed copy updates itself. A development build (pnpm tauri dev) carries the version it was cut at, so
 * any newer release looks like an update to it: on 2026-11-16 one installed the release over the owner's installed
 * AskLaava and closed itself.
 */
const updates = isDesktopShell && !import.meta.env.DEV;

export const checkForUpdate = (): Promise<void> => (updates ? lookForUpdate() : Promise.resolve());

/** The "Update" button: puts the downloaded version in place now (AskLaava closes and comes back). */
export async function installUpdate(): Promise<void> {
  const update = ready;
  if (!update) return;
  ready = null;
  setState({ status: 'installing', version: update.version });
  try {
    await update.install();
  } catch (err) {
    console.warn('Update install failed:', err);
    ready = update;
    setState({ status: 'ready', version: update.version });
  }
}

async function installWhenFree(hooks: UpdateHooks): Promise<void> {
  if (!ready || hooks.busy()) return;
  hooks.installing?.(ready.version);
  await new Promise((settle) => setTimeout(settle, 1500)); // long enough to read the notice
  await installUpdate();
}

/** Starts looking for updates (desktop only). Returns a function that stops it. */
export function keepUpToDate(hooks: UpdateHooks): () => void {
  if (!updates) return () => {};
  const first = window.setTimeout(() => void lookForUpdate(), FIRST_AFTER_MS);
  const again = window.setInterval(() => void lookForUpdate(), EVERY_MS);
  const install = window.setInterval(() => void installWhenFree(hooks), RETRY_MS);
  return () => {
    window.clearTimeout(first);
    window.clearInterval(again);
    window.clearInterval(install);
  };
}
