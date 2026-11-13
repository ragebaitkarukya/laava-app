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

import { check, type Update } from '@tauri-apps/plugin-updater';
import { isDesktopShell } from './desktop-shell';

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
  if (ready) return;
  try {
    const update = await check();
    if (!update) return;
    await update.download();
    ready = update;
  } catch (err) {
    // No network, or no release published yet: nothing to do until the next time.
    console.warn('Update check failed:', err);
  }
}

async function installWhenFree(hooks: UpdateHooks): Promise<void> {
  if (!ready || hooks.busy()) return;
  const update = ready;
  ready = null;
  hooks.installing?.(update.version);
  await new Promise((settle) => setTimeout(settle, 1500)); // long enough to read the notice
  try {
    await update.install();
  } catch (err) {
    console.warn('Update install failed:', err);
  }
}

/** Starts looking for updates (desktop only). Returns a function that stops it. */
export function keepUpToDate(hooks: UpdateHooks): () => void {
  if (!isDesktopShell) return () => {};
  const first = window.setTimeout(() => void lookForUpdate(), FIRST_AFTER_MS);
  const again = window.setInterval(() => void lookForUpdate(), EVERY_MS);
  const install = window.setInterval(() => void installWhenFree(hooks), RETRY_MS);
  return () => {
    window.clearTimeout(first);
    window.clearInterval(again);
    window.clearInterval(install);
  };
}
