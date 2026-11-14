/**
 * Pictures of live 3D (the /?phase=3d preview) for looking at a model as a person would: the card once the model is
 * built, from the side it opens on and from two more turns round it. Needs the dev server (pnpm dev).
 *
 *   node tests/desktop/shoot_3d_preview.mjs                 the hand-made jet → measurements/3d/jet-*.png
 *   node tests/desktop/shoot_3d_preview.mjs a.ndjson b.ndjson  models' answers (as a trial wrote them)
 */
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';

const files = process.argv.slice(2);
const jobs = files.length ? files.map((f) => ({ name: basename(f).replace(/\.\w+$/, ''), text: readFileSync(f, 'utf8') })) : [{ name: 'jet' }];
mkdirSync('measurements/3d', { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 720 }, deviceScaleFactor: 1.5 });
const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
page.on('pageerror', (e) => problems.push(String(e)));

for (const job of jobs) {
  await page.goto(`http://localhost:1420/?phase=3d&scene=${job.text ? 'none' : job.name}`);
  await page.waitForFunction(() => typeof window.__load3d === 'function' && window.__scene3d);
  if (job.text) await page.evaluate((t) => window.__load3d(t, 20), job.text);
  await page.waitForFunction(() => window.__scene3d.builder.done || document.querySelector('[data-scene3d] [data-building]') === null, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  const card = page.locator('[data-scene3d]');
  const stats = await page.evaluate(() => {
    const s = window.__scene3d;
    return { parts: s.builder.objects.size, labels: s.builder.labels.length, captions: s.builder.captions.length, quality: { ratio: s.renderer.getPixelRatio(), shadows: s.renderer.shadowMap.enabled } };
  });
  for (const [i, turn] of [0, 2.1, 4.2].entries()) {
    await page.evaluate((a) => window.__scene3d.turnTo(a), turn);
    await page.waitForTimeout(900);
    await card.screenshot({ path: `measurements/3d/${job.name}-${i}.png` });
  }
  console.log(job.name, JSON.stringify(stats));
}
if (problems.length) console.log('page errors:\n' + [...new Set(problems)].join('\n'));
await browser.close();
