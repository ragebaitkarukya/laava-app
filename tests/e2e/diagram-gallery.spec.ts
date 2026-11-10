import { test, expect } from '@playwright/test';
import { DIAGRAM_CARDS } from '../fixtures/diagram-cards.ts';
import { installModelReplay, askInChat } from './helpers/model-replay.ts';

/**
 * Every card kind, end to end through the real chat -> lesson -> card path,
 * checked on the live SVG after drawing finishes: no two texts overlap
 * (getBBox in viewBox units) and everything is inside the canvas.
 * Screenshots of each card are written to test-results/gallery/ for review.
 */

for (const [kind, lines] of Object.entries(DIAGRAM_CARDS)) {
  test(`${kind} card draws cleanly in the real app`, async ({ page }) => {
    await installModelReplay(page, { lessonLines: lines.map((l) => JSON.stringify(l)), intervalMs: 20 });
    await page.setViewportSize({ width: 1400, height: 860 });
    await page.goto('/?phase=mascot');
    await askInChat(page, `Draw ${kind}`);
    await page.waitForFunction(() => (window as any).__lastSlipPadOpTimings, null, { timeout: 25_000 });

    const report = await page.evaluate(() => {
      const svg = document.querySelector<SVGSVGElement>('svg[role="img"]')!;
      const vb = svg.viewBox.baseVal;
      const texts = [...svg.querySelectorAll<SVGTextElement>('g[data-group] text')].map((t) => {
        const b = t.getBBox();
        return { text: t.textContent ?? '', box: [b.x, b.y, b.x + b.width, b.y + b.height] as [number, number, number, number] };
      });
      const outside = texts.filter(({ box }) => box[0] < -1 || box[1] < -1 || box[2] > vb.width + 1 || box[3] > vb.height + 1).map((t) => t.text);
      const overlaps: string[] = [];
      // Glyph boxes include generous ascent/descent; shrink vertically a little so stacked lines don't count.
      const core = (b: number[]) => [b[0] + 0.5, b[1] + (b[3] - b[1]) * 0.18, b[2] - 0.5, b[3] - (b[3] - b[1]) * 0.18];
      for (let i = 0; i < texts.length; i++)
        for (let j = i + 1; j < texts.length; j++) {
          const [a, b] = [core(texts[i].box), core(texts[j].box)];
          if (a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]) overlaps.push(`${texts[i].text} | ${texts[j].text}`);
        }
      return { count: texts.length, outside, overlaps };
    });

    await page.locator('[aria-label^="SlipPad title bar"]').locator('..').screenshot({ path: `test-results/gallery/${kind}.png` });
    expect(report.count).toBeGreaterThan(2);
    expect(report.outside).toEqual([]);
    expect(report.overlaps).toEqual([]);
  });
}

test('a lesson with two cards opens two cards side by side and draws both', async ({ page }) => {
  const lines = [...DIAGRAM_CARDS.reaction, ...DIAGRAM_CARDS.cell.filter((l: any) => l.t !== 'chips')];
  await installModelReplay(page, { lessonLines: lines.map((l) => JSON.stringify(l)), intervalMs: 20 });
  await page.setViewportSize({ width: 1400, height: 860 });
  await page.goto('/?phase=mascot');
  await askInChat(page, 'How is aspirin made, and what is inside a cell?');
  await expect(page.locator('svg[role="img"][data-complete="true"]')).toHaveCount(2, { timeout: 40_000 });

  const bars = page.getByRole('group', { name: /SlipPad title bar/ });
  await expect(bars).toHaveCount(2);
  const [a, b] = [(await bars.nth(0).boundingBox())!, (await bars.nth(1).boundingBox())!];
  expect(Math.abs(a.y - b.y)).toBeLessThan(2); // same row
  expect(b.x).toBeGreaterThanOrEqual(a.x + a.width); // not overlapping
  await expect(bars.nth(0)).toContainText('Salicylic acid');
  await expect(bars.nth(1)).toContainText('Inside a human cell');
  await page.screenshot({ path: 'test-results/gallery/two-cards.png' });
});
