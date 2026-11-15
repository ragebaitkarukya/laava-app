/**
 * The AskLaava Chrome extension (extension/chrome) in a real Chromium, against AskLaava's real bridge
 * (src-tauri/src/chrome.rs), with nothing on screen: Playwright's Chromium, headless, with its own empty profile
 * and the extension loaded. Not the user's own Chrome, and not the desktop app.
 *
 *   node tests/live/chrome-extension.live.mjs
 *
 * Starts the bridge's live check (the Rust test `live_chrome`, built if needed), types the code it prints into the
 * extension's popup, and prints what the bridge got back: a search, a page, four pages at once (three tabs at
 * most), and the refusal of an address on this PC; then which tabs were left open (none should be).
 * Searches Google once from this PC. Port 47815 must be free (AskLaava with Chrome research not running).
 * CHROMIUM=<path to chrome.exe> uses that browser instead of Playwright's own (when its version is not installed).
 */

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const root = resolve(import.meta.dirname, '../..');
const extension = join(root, 'extension', 'chrome');
const bridge = spawn('cargo test --lib live_chrome -- --ignored --nocapture', { cwd: join(root, 'src-tauri'), shell: true });
let out = '';
const exited = new Promise((done) => bridge.on('exit', done));
const code = await new Promise((done, fail) => {
  bridge.stdout.on('data', (chunk) => {
    out += chunk;
    process.stdout.write(chunk);
    const found = out.match(/CODE ([A-Z0-9]{6})/);
    if (found) done(found[1]);
  });
  bridge.stderr.on('data', (chunk) => process.stderr.write(chunk));
  exited.then((status) => fail(new Error(`the bridge stopped (${status}) before giving a code`)));
});

const profile = mkdtempSync(join(tmpdir(), 'asklaava-extension-'));
let context;
try {
  context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
    // A headless browser says so in its user agent, and Google answers it with a check: say what Chrome says.
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36',
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const id = new URL(worker.url()).host;
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  // Typed the way a person might: with a dash, partly in small letters.
  await popup.fill('#code', `${code.slice(0, 3)}-${code.slice(3).toLowerCase()}`);
  await popup.click('#go');
  await popup.waitForSelector('#state.good', { timeout: 15_000 });
  console.log('POPUP', await popup.textContent('#state'));
  await popup.close();

  const status = await Promise.race([exited, new Promise((done) => setTimeout(() => done('timed out'), 240_000).unref())]);
  const left = context.pages().map((p) => p.url()).filter((url) => /^https?:/.test(url));
  console.log('TABS LEFT OPEN', left);
  console.log(status === 0 && left.length === 0 ? 'PASS' : `FAIL (bridge: ${status})`);
  process.exitCode = status === 0 && left.length === 0 ? 0 : 1;
} finally {
  await context?.close();
  // The bridge runs under a shell: stop the whole tree, or it would keep the port for two minutes.
  if (bridge.exitCode === null) spawn(process.platform === 'win32' ? `taskkill /pid ${bridge.pid} /T /F` : `kill ${bridge.pid}`, { shell: true });
  rmSync(profile, { recursive: true, force: true });
}
