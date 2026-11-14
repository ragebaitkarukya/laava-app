/**
 * Full-size pictures of marks drawn on the screen (the /?phase=marks preview), one per example, for looking at
 * the result as a person would see it: measurements/marks-<scene>.png. Needs the dev server (pnpm dev).
 *
 *   node tests/desktop/shoot_marks_preview.mjs
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const COUNTS = { novel: 10, letter: 9, write: 1, code: 4, app: 3, picture: 8 }; // marks, and the notes written after them
mkdirSync('measurements', { recursive: true });
const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
for (const [scene, count] of Object.entries(COUNTS)) {
  await page.goto(`http://localhost:1420/?phase=marks&scene=${scene}`);
  await page.waitForFunction(
    (n) => document.querySelectorAll('[data-mark]').length === n && document.querySelector('[data-screen-ink][data-drawn]') !== null,
    count,
    { timeout: 30000 }
  );
  await page.waitForTimeout(300);
  await page.screenshot({ path: `measurements/marks-${scene}.png` });
  console.log(`measurements/marks-${scene}.png`);
}
await browser.close();
