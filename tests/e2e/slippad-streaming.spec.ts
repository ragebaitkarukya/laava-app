import { test, expect } from '@playwright/test';

/**
 * Feeds the reference lesson into the real SlipPadCanvas2D one event at a time
 * (40 ms apart, with a 1.5 s producer stall after event 20) and checks the live
 * DOM: committed groups are never re-mounted or moved, every stroke is drawn
 * for its full duration, and drawing resumes after the stall.
 */

/**
 * Rendered placement of a node: CTM plus, for shapes, getBBox(). Text is
 * compared by its anchor attributes because a half-revealed string
 * legitimately has a narrower box than the finished one.
 */
const GEOMETRY_OF = `window.geometryOf = (el) => {
  const m = el.getCTM();
  const ctm = [m.a, m.b, m.c, m.d, m.e, m.f];
  if (el instanceof SVGTextElement) return { ctm, x: el.getAttribute('x'), y: el.getAttribute('y'), anchor: el.getAttribute('text-anchor') };
  const b = el.getBBox();
  return { ctm, bbox: [b.x, b.y, b.width, b.height] };
};`;
declare function geometryOf(el: Element): unknown;

const URL = '/?phase=slippad&stream=40&stallAfter=20&stallMs=1500';
const TOTAL_GROUPS = 11;

test('SlipPad canvas animates a streamed lesson group by group without disturbing committed groups', async ({ page }) => {
  await page.goto(URL);
  await page.addScriptTag({ content: GEOMETRY_OF });

  // 1. First committed group mounts while the producer is still streaming.
  await page.waitForSelector('svg g[data-group]');
  const early = await page.evaluate(() => {
    const layers = [...document.querySelectorAll<SVGGElement>('svg g[data-group]')];
    return {
      groupsMounted: layers.length,
      probes: layers.flatMap((layer) =>
        [...layer.querySelectorAll<SVGGraphicsElement>('.anim-stroke, .anim-text')].map((el) => {
          (el as unknown as { __probe?: boolean }).__probe = true;
          return { group: layer.dataset.group!, id: el.id, geometry: geometryOf(el) };
        })
      ),
    };
  });
  expect(early.groupsMounted).toBeLessThan(TOTAL_GROUPS);
  expect(early.probes.length).toBeGreaterThan(0);

  // 2. Wait for the scene to finish drawing (stall included).
  await page.waitForFunction(() => (window as any).__lastSlipPadOpTimings, null, { timeout: 25_000 });

  const late = await page.evaluate((ids: string[]) => {
    return {
      groupsMounted: document.querySelectorAll('svg g[data-group]').length,
      probes: ids.map((id) => {
        const el = document.getElementById(id) as unknown as SVGGraphicsElement & { __probe?: boolean };
        return { id, sameNode: el.__probe === true, geometry: geometryOf(el) };
      }),
      timings: (window as any).__lastSlipPadOpTimings as { id: string; intendedMs: number; measuredMs: number }[],
      deltas: (window as any).__lastSlipPadFrameDeltas as number[],
    };
  }, early.probes.map((p) => p.id));

  expect(late.groupsMounted).toBe(TOTAL_GROUPS);

  // Committed nodes are the same DOM nodes, at the same rendered geometry.
  for (const [i, probe] of late.probes.entries()) {
    expect(probe.sameNode, `${probe.id} was re-mounted`).toBe(true);
    expect(probe.geometry, `${probe.id} moved`).toEqual(early.probes[i].geometry);
  }

  // Every queued item was drawn across real frames for at least its intended duration.
  expect(late.timings.length).toBe(await page.locator('svg g[data-group] .anim-stroke, svg g[data-group] .anim-text').count());
  for (const t of late.timings) {
    expect(t.measuredMs, `${t.id} skipped`).toBeGreaterThanOrEqual(t.intendedMs - 1);
  }

  const sorted = [...late.deltas].sort((a, b) => a - b);
  const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  console.log(
    `[streaming] frames=${sorted.length} p50=${pct(0.5).toFixed(2)}ms p95=${pct(0.95).toFixed(2)}ms ` +
      `p99=${pct(0.99).toFixed(2)}ms max=${sorted[sorted.length - 1].toFixed(2)}ms >16.7ms=${sorted.filter((d) => d > 16.7).length} >33ms=${sorted.filter((d) => d > 33).length}`
  );
});
