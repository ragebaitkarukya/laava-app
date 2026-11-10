/**
 * Measures how smoothly the island moves in the real desktop app, on the
 * real screen: it puts the island through its changes of shape and reads the
 * time between the frames of each move, as the app itself recorded them
 * (IslandMotion.frames, from requestAnimationFrame timestamps).
 *
 * The app must be running with its debugging port open (the "desktop" entry
 * in .claude/launch.json). Nothing here uses the real keyboard or mouse.
 *
 *   node tests/desktop/measure_island.mjs [rounds=3]
 */
import { chromium } from '@playwright/test';

const rounds = Number(process.argv[2] ?? 3);
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
const page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('localhost:1420'));
if (!page) throw new Error('AskLaava page not found on the debugging port');

const centre = await page.evaluate(() => window.innerWidth / 2);
const refresh = await page.evaluate(
  () =>
    new Promise((resolve) => {
      const stamps = [];
      const tick = (t) => (stamps.push(t), stamps.length < 60 ? requestAnimationFrame(tick) : resolve((stamps.at(-1) - stamps[0]) / (stamps.length - 1)));
      requestAnimationFrame(tick);
    })
);
console.log(`screen frame time while idle: ${refresh.toFixed(2)} ms (${(1000 / refresh).toFixed(0)} Hz)`);

/** Each step changes the island's shape; the name says from what to what. */
const steps = [
  ['bead -> peek (pointer rests on it)', () => page.mouse.move(centre, 4)],
  ['peek -> chat (open)', () => page.keyboard.press('Alt+Space')],
  ['chat -> settings', () => page.getByRole('tab', { name: 'Settings' }).click()],
  ['settings -> agents', () => page.getByRole('tab', { name: /^Agents/ }).click()],
  ['agents -> chat', () => page.getByRole('tab', { name: 'Chat' }).click()],
  ['chat -> status line (Esc)', () => page.keyboard.press('Escape')],
  ['status line -> bead (Esc)', async () => (await page.mouse.move(centre, 400), page.keyboard.press('Escape'))],
];

const all = [];
for (let round = 1; round <= rounds; round++) {
  for (const [name, act] of steps) {
    await act();
    await page.waitForTimeout(900);
    const frames = await page.evaluate(() => window.__islandMotion.frames.slice(1)); // the first entry is the wait before the move began
    if (frames.length === 0) {
      console.log(`${name}: no movement recorded`);
      continue;
    }
    const worst = Math.max(...frames);
    const late = frames.filter((ms) => ms > refresh * 1.5).length;
    all.push(...frames);
    if (round === 1) console.log(`${name.padEnd(36)} ${String(frames.length).padStart(3)} frames over ${Math.round(frames.reduce((a, b) => a + b, 0))} ms, worst ${worst.toFixed(1)} ms, late ${late}`);
  }
}
const late = all.filter((ms) => ms > refresh * 1.5);
all.sort((a, b) => a - b);
console.log(`\n${rounds} rounds, ${all.length} frames in all: median ${all[Math.floor(all.length / 2)].toFixed(1)} ms, 99th percentile ${all[Math.floor(all.length * 0.99)].toFixed(1)} ms, worst ${all.at(-1).toFixed(1)} ms`);
console.log(`frames that took more than one and a half screen frames (a visible hitch): ${late.length} of ${all.length}${late.length ? ` (${late.map((ms) => ms.toFixed(0)).join(', ')} ms)` : ''}`);
await browser.close();
