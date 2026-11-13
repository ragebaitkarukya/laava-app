/**
 * Does a video in the browser keep playing while AskLaava is in use, and does
 * AskLaava give the screen back afterwards?
 *
 * The owner's report: "with a YouTube video playing, clicking AskLaava made
 * the video behind stop and look blurred". This plays a real YouTube video
 * (muted) in a plain Chrome under AskLaava and records, for each thing
 * AskLaava does to its window: whether the video is paused, how many of its
 * frames reached the screen, whether clicks pass through AskLaava, and who
 * has the keyboard. With a folder as the second argument it also saves a
 * screenshot of each state.
 *
 * What it found on 2026-11-11: the video never stopped, but after a summon
 * (Alt+Space or the tray) AskLaava's invisible window went on taking every
 * click on the screen and kept the keyboard, so the video could no longer be
 * clicked or paused. That is what this check now fails on.
 *
 * The app must be running with its debugging port open (the "desktop" entry in
 * .claude/launch.json). Nothing here uses the real keyboard or mouse. A Chrome
 * window appears for about 40 seconds and closes by itself.
 *
 *   node tests/desktop/check_video_under_overlay.mjs [maximized|fullscreen] [folder for screenshots]
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectToAskLaava, openTestChrome } from './test_chrome.mjs';

const mode = process.argv[2] ?? 'maximized';
const shotsDir = process.argv[3];
const here = path.dirname(fileURLToPath(import.meta.url));
// Big Buck Bunny, published by the Blender Foundation: long-lived and not age-restricted.
const VIDEO = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
if (shotsDir) mkdirSync(shotsDir, { recursive: true });

const { app, page: island } = await connectToAskLaava();
const { page: yt, close } = await openTestChrome(VIDEO, { port: 9338 });

const probe = () =>
  yt.evaluate(() => {
    const v = document.querySelector('video');
    const q = v?.getVideoPlaybackQuality?.();
    return { paused: v?.paused ?? null, t: v?.currentTime ?? 0, frames: q?.totalVideoFrames ?? 0, dropped: q?.droppedVideoFrames ?? 0, visible: document.visibilityState, size: v ? `${v.videoWidth}x${v.videoHeight}` : '' };
  });
const overlayState = () => JSON.parse(execFileSync('powershell', ['-NoProfile', '-File', path.join(here, 'overlay_state.ps1')], { encoding: 'utf8' }));
/** Whether the real pointer is on one of AskLaava's surfaces right now (then, and only then, AskLaava should take clicks). */
const pointerOnAskLaava = (overlay) =>
  island.evaluate(([x, y]) => {
    const scale = window.devicePixelRatio;
    return [...document.querySelectorAll('[data-hit-region], .laava-surface:not([data-no-hit])')].some((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 2 && x / scale >= r.left - 6 && x / scale <= r.right + 6 && y / scale >= r.top - 6 && y / scale <= r.bottom + 6;
    });
  }, overlay.pointer);

const WINDOW_MS = 2000;
const results = [];
async function watch(name) {
  const a = await probe();
  await new Promise((r) => setTimeout(r, WINDOW_MS));
  const b = await probe();
  const overlay = overlayState();
  overlay.pointerOnAskLaava = await pointerOnAskLaava(overlay);
  if (shotsDir) {
    const shot = await island.evaluate(() => window.__TAURI_INTERNALS__.invoke('capture_screen'));
    writeFileSync(path.join(shotsDir, `${String(results.length + 1).padStart(2, '0')}-${name.replace(/[^a-z0-9]+/gi, '-')}.jpg`), Buffer.from(shot.split(',')[1], 'base64'));
  }
  const r = { name, paused: b.paused, advancedMs: Math.round((b.t - a.t) * 1000), frames: b.frames - a.frames, dropped: b.dropped - a.dropped, visible: b.visible, overlay };
  results.push(r);
  console.log(
    `${name.padEnd(44)} ${r.paused ? 'PAUSED ' : 'playing'} +${String(r.advancedMs).padStart(4)} ms, ${String(r.frames).padStart(3)} frames (${r.dropped} dropped), page ${r.visible}; AskLaava ${overlay.clickThrough ? 'passes clicks through' : `TAKES CLICKS${overlay.pointerOnAskLaava ? ' (the real pointer is on it)' : ''}`}${overlay.hasKeyboard ? ' and has the keyboard' : ''}; in front: ${overlay.inFront.slice(0, 36)}`
  );
  return r;
}

let failures = [];
let shade = '0';
let darkness = 0;
try {
  await yt.waitForSelector('video', { timeout: 20000 });
  await yt.waitForTimeout(2500);
  if ((await probe()).paused) await yt.keyboard.press('k');
  await yt.waitForFunction(() => { const v = document.querySelector('video'); return v && !v.paused && v.currentTime > 1; }, { timeout: 20000 });
  if (mode === 'fullscreen') {
    await yt.keyboard.press('f');
    await yt.waitForTimeout(1500);
  }
  const size = await island.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
  console.log(`YouTube ${mode}, video ${(await probe()).size}; AskLaava window ${size.w} x ${size.h}\n`);

  const idle = await watch('1 AskLaava idle');

  // The pointer "rests" on the bead (a synthetic pointer: the real one is elsewhere, so clicks still pass through).
  await island.mouse.move(size.w / 2, 4);
  await island.waitForTimeout(900);
  await watch('2 island open by a resting pointer');
  await island.mouse.move(size.w / 2, 700);
  await island.keyboard.press('Escape');
  await island.keyboard.press('Escape');
  await island.waitForTimeout(1500);

  // A held button makes the whole window count as AskLaava: the state it is in whenever the real pointer is on the island.
  await island.mouse.move(8, size.h - 200);
  await island.mouse.down();
  await island.waitForTimeout(300);
  await watch('3 AskLaava taking the mouse');
  await island.mouse.up();
  await island.waitForTimeout(600);

  // Exactly what Alt+Space and the tray do: AskLaava listens on the island (the chat stays shut).
  await island.evaluate(() => window.__TAURI_INTERNALS__.invoke('debug_summon'));
  await island.waitForTimeout(900);
  const summoned = await watch('4 summoned: AskLaava listens');
  await island.evaluate(() => window.__TAURI_INTERNALS__.invoke('debug_summon')); // the same keys again stop listening
  await island.waitForTimeout(600);
  await island.keyboard.press('Escape');

  // The chat open over the video (as it opens after something was said): no shade over the screen, and a
  // screenshot (AskLaava's own, the way any app takes one) has the video in it and not AskLaava.
  await island.locator('.laava-island').getByRole('button', { name: /^(?:Summon AskLaava|Open AskLaava)/ }).first().click({ force: true });
  await island.waitForFunction(() => document.querySelector('.laava-island')?.getAttribute('data-view') === 'chat', null, { timeout: 5000 });
  await island.waitForTimeout(700);
  await watch('6 the chat open over the video');
  shade = await island.evaluate(() => getComputedStyle(document.querySelector('.laava-island-shade')).opacity);
  const islandBox = await island.evaluate(() => {
    const r = document.querySelector('[data-layer="chat"]').getBoundingClientRect();
    return { x: r.x * devicePixelRatio, y: r.y * devicePixelRatio, w: r.width * devicePixelRatio, h: r.height * devicePixelRatio };
  });
  const shot = await island.evaluate(() => window.__TAURI_INTERNALS__.invoke('capture_screen'));
  // How dark the screenshot is where the (black) chat is on screen: dark means AskLaava is in the picture.
  darkness = await island.evaluate(async ({ shot, box }) => {
    const img = new Image();
    img.src = shot;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const k = img.width / (screen.width * devicePixelRatio);
    const d = ctx.getImageData(Math.round((box.x + box.w * 0.25) * k), Math.round((box.y + box.h * 0.3) * k), Math.round(box.w * 0.5 * k), Math.round(box.h * 0.4 * k)).data;
    let dark = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 40) dark++;
    return dark / (d.length / 4);
  }, { shot, box: islandBox });
  console.log(`   shade over the screen: opacity ${shade}; screenshot where the chat is: ${Math.round(darkness * 100)}% near-black`);
  if (shotsDir) writeFileSync(path.join(shotsDir, 'screenshot-with-chat-open.jpg'), Buffer.from(shot.split(',')[1], 'base64'));
  await island.keyboard.press('Escape');
  await island.keyboard.press('Escape');
  await island.waitForTimeout(1200);

  await island.keyboard.press('Escape');
  await island.keyboard.press('Escape');
  await island.waitForTimeout(1500);
  const after = await watch('5 island put away after the summon');

  failures = results.filter((r) => r.paused || r.advancedMs < WINDOW_MS / 2 || r.frames < 20).map((r) => `the video stopped while: ${r.name}`);
  // A browser leaves tool windows out when it works out whether its page is covered (and a covered page's video is
  // not drawn): AskLaava must be one in every state, above all while it takes the mouse (Alt held, marking).
  for (const r of results) if (!r.overlay.toolWindow) failures.push(`${r.name}: AskLaava's window is not a tool window, so a browser may count its page as covered`);
  if (summoned.overlay.hasKeyboard) failures.push('Alt+Space took the keyboard from the browser (it should only listen)');
  if (Number(shade) > 0.01) failures.push(`with the chat open the screen behind is shaded (opacity ${shade})`);
  if (darkness > 0.5) failures.push(`AskLaava is in screenshots (${Math.round(darkness * 100)}% of where the chat is came out near-black)`);
  // AskLaava takes clicks exactly when the real pointer is on one of its surfaces, and never otherwise.
  for (const r of [idle, summoned, after]) {
    if (r.overlay.clickThrough === r.overlay.pointerOnAskLaava) failures.push(`${r.name}: the real pointer was ${r.overlay.pointerOnAskLaava ? 'on' : 'not on'} AskLaava, yet clicks ${r.overlay.clickThrough ? 'passed through' : 'were taken'}`);
  }
  if (after.overlay.hasKeyboard) failures.push('after the island was put away AskLaava still had the keyboard');
  else if (!/YouTube|Chrome/i.test(after.overlay.inFront)) failures.push(`the keyboard went to "${after.overlay.inFront}", not back to the browser`);
} finally {
  await close();
  await app.close().catch(() => {});
}

console.log(failures.length ? `\nFAILED:\n  ${failures.join('\n  ')}` : '\nThe video kept playing in every state, clicks pass through whenever the pointer is not on AskLaava, and the keyboard went back to the browser.');
process.exit(failures.length ? 1 : 0);
