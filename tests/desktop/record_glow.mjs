/**
 * Records the island's glow placements (wrap, orbit, twin) in each mood as short videos, for choosing by eye.
 * Needs the dev server: `pnpm exec vite --port 1431`. Writes measurements/glow/<shape>-<mood>.webm.
 *
 *   node tests/desktop/record_glow.mjs [seconds]
 */
import { chromium } from '@playwright/test';
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const seconds = Number(process.argv[2] ?? 7);
const out = 'measurements/glow';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge' });
for (const shape of (process.argv[3] ?? 'sweep,wrap,orbit,twin').split(',')) {
  for (const mood of ['listening', 'thinking', 'speaking']) {
    const tmp = join(out, `tmp-${shape}-${mood}`);
    rmSync(tmp, { recursive: true, force: true });
    const context = await browser.newContext({ viewport: { width: 480, height: 90 }, deviceScaleFactor: 2, recordVideo: { dir: tmp, size: { width: 960, height: 180 } } });
    const page = await context.newPage();
    await page.goto(`http://localhost:1431/?phase=island&mood=${mood}&shape=${shape}`);
    await page.waitForTimeout(seconds * 1000);
    await context.close();
    const [file] = readdirSync(tmp);
    renameSync(join(tmp, file), join(out, `${shape}-${mood}.webm`));
    rmSync(tmp, { recursive: true, force: true });
    console.log(`recorded ${shape}-${mood}`);
  }
}
await browser.close();
