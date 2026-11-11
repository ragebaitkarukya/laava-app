/**
 * A plain Chrome for the checks in this folder: started the way a person
 * starts it (no automation switches, so it behaves towards other windows as
 * the user's own Chrome does), with a throwaway profile, and really closed at
 * the end. Its window is visible on the real desktop while a check runs.
 */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'].find((p) => existsSync(p));

/** Opens `url` in a new Chrome. Returns the page and a `close` that shuts that Chrome down and removes its profile. */
export async function openTestChrome(url, { port = 9337, fullscreen = false, muted = true } = {}) {
  if (!CHROME) throw new Error('Chrome is not installed where it usually is');
  const profile = mkdtempSync(path.join(tmpdir(), 'asklaava-check-'));
  const args = [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, '--no-first-run', '--no-default-browser-check', fullscreen ? '--start-fullscreen' : '--start-maximized', ...(muted ? ['--mute-audio'] : []), url];
  spawn(CHROME, args, { detached: true, stdio: 'ignore' }).unref();

  let browser;
  for (let i = 0; i < 40 && !browser; i++) {
    await new Promise((r) => setTimeout(r, 250));
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => undefined);
  }
  if (!browser) throw new Error('the test Chrome did not start');
  const page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith(url.slice(0, 12))) ?? browser.contexts()[0].pages()[0];

  const close = async () => {
    // Disconnecting does not close a browser that was attached to: it has to be told to quit.
    const session = await browser.newBrowserCDPSession().catch(() => null);
    await session?.send('Browser.close').catch(() => {});
    await new Promise((r) => setTimeout(r, 2000));
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    } catch {
      /* Chrome lets go of its profile a moment after closing; a leftover temp folder is harmless */
    }
  };
  return { page, close };
}

/** The AskLaava page inside the running desktop app (started from the "desktop" launch entry, which opens port 9223). */
export async function connectToAskLaava() {
  const app = await chromium.connectOverCDP('http://127.0.0.1:9223');
  const page = app.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('localhost:1420'));
  if (!page) throw new Error('AskLaava page not found on the debugging port');
  return { app, page };
}
