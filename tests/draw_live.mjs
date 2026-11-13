/**
 * Asks the real app (browser preview, real models) to draw things and saves a
 * picture of each finished card as the user would see it (hand-drawn strokes,
 * the card's own type). Nothing here is scripted or stored.
 *
 * Needs the dev server (pnpm dev) and the model proxy. One question at a
 * time; each costs one drawing request and one chat reply. To compare models
 * or settings, or to keep what the model wrote, use tests/live/drawing.live.ts.
 *
 *   node tests/draw_live.mjs <folder> "draw a nephron" ["how do guard cells work" ...]
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const [out, ...questions] = process.argv.slice(2);
if (!out || !questions.length) throw new Error('usage: node tests/draw_live.mjs <folder> "question" ...');
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true });
for (const question of questions) {
  const name = question.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  const page = await browser.newPage({ viewport: { width: 1400, height: 860 }, deviceScaleFactor: 1.5 });
  const started = performance.now();
  try {
    await page.goto('http://localhost:1420/?phase=mascot');
    const prompt = page.getByRole('textbox', { name: 'Prompt' }).filter({ visible: true });
    for (let i = 0; i < 10 && !(await prompt.isVisible()); i++) {
      await page.locator('.laava-island').getByRole('button', { name: /^(?:Summon AskLaava|Open AskLaava)/ }).first().click({ force: true });
      await page.waitForTimeout(500);
    }
    await prompt.fill(question);
    await prompt.press('Enter');
    await page.waitForFunction(() => window.__lastLessonResult, null, { timeout: 90_000 });
    const result = await page.evaluate(() => window.__lastLessonResult);
    if (result.drew) await page.locator('svg[role="img"][data-complete="true"]').first().waitFor({ timeout: 60_000 }).catch(() => {});
    await page.waitForTimeout(800);
    const attempts = result.attempts.map((a) => `${a.model}: ${a.outcome} in ${Math.round(a.ms)} ms${a.error ? ` (${a.error.slice(0, 80)})` : ''}`).join('; ');
    console.log(`\n> ${question}\n  ${result.drew ? 'drew' : 'DID NOT DRAW'}; first stroke after ${Math.round(result.timings.firstCommitMs ?? -1)} ms; ${attempts}`);
    if (result.issues.length) console.log(`  lines dropped: ${result.issues.slice(0, 3).map((i) => i.errors?.[0] ?? '').join(' | ').slice(0, 300)}`);
    const card = page.locator('svg[role="img"]').first();
    await ((await card.isVisible()) ? card : page).screenshot({ path: path.join(out, `${name}.png`) });
  } catch (err) {
    console.log(`\n> ${question}\n  failed after ${Math.round(performance.now() - started)} ms: ${err.message.split('\n')[0]}`);
  }
  await page.close();
  await new Promise((r) => setTimeout(r, 2500));
}
await browser.close();
