import { test, expect } from '@playwright/test';

/**
 * The small drawing beside a job, on the preview page (`/?phase=agents`), which
 * runs pretend jobs on a pretend computer, one tool per step (see
 * AgentsPreview.tsx). No model and no real computer are involved.
 */

const KINDS = ['app', 'close', 'search', 'look', 'read', 'write', 'folder', 'move', 'copy', 'bin', 'open', 'web', 'video', 'music', 'mail'];

test("a job's drawing follows the work: it changes with the tool that is running, and ends on how the job ended", async ({ page }) => {
  await page.goto('/?phase=agents');
  const home = page.getByRole('region', { name: 'Home tracks' });
  const track = home.getByRole('status', { name: 'Agent: Put the invoices in my downloads into a new folder' });
  const drawing = track.locator('.laava-track-tile svg');
  const seen: string[] = [];
  await expect(async () => {
    const kind = await drawing.getAttribute('data-kind');
    if (kind && seen.at(-1) !== kind) seen.push(kind);
    expect(kind).toBe('done');
  }).toPass({ timeout: 20_000, intervals: [80] });
  // Between steps it shows "working out the next step"; each step shows its own work.
  expect(seen[0]).toBe('think');
  expect(seen.filter((kind) => kind !== 'think')).toEqual(['search', 'look', 'folder', 'move', 'open', 'done']);

  // The trail keeps one mark per step, in order, and ends with how it went; the tile's light is out.
  const marks = track.getByRole('list', { name: 'Steps so far' }).locator('svg');
  expect(await marks.evaluateAll((all) => all.map((svg) => svg.getAttribute('data-kind')))).toEqual(['search', 'look', 'folder', 'move', 'open', 'done']);
  await expect(track.locator('.laava-track-tile')).toHaveAttribute('data-lit', 'false');

  // The job whose last step failed ends in red, and its trail shows which step that was.
  const failed = home.getByRole('status', { name: 'Agent: Delete old-notes.txt and close notepad' });
  await expect(failed).toHaveAttribute('data-agent-status', 'failed', { timeout: 15_000 });
  await expect(failed.getByRole('list', { name: 'Steps so far' }).locator('li[data-status="failed"] svg').first()).toHaveAttribute('data-kind', 'close');
});

test('every drawing moves while its work goes on, is still once it is not, and moves nothing that costs a layout', async ({ page }) => {
  await page.goto('/?phase=agents');
  await page.waitForTimeout(900); // past the strokes drawing in
  const sheet = await page.locator('figure[data-drawing]').evaluateAll((figures) =>
    figures.map((figure) => {
      const svg = figure.querySelector('svg')!;
      const looping = svg.getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().iterations === Infinity).length;
      const box = svg.getBoundingClientRect();
      return { kind: figure.getAttribute('data-drawing'), live: svg.getAttribute('data-live') === 'true', looping, size: Math.round(box.width) };
    })
  );
  for (const kind of KINDS) {
    expect(sheet.find((d) => d.kind === kind && d.live)?.looping, `${kind} at work`).toBeGreaterThan(0);
    expect(sheet.find((d) => d.kind === kind && !d.live)?.looping, `${kind} still`).toBe(0);
  }
  expect(new Set(sheet.map((d) => d.size))).toEqual(new Set([24]));

  const animated = await page.evaluate(() => {
    const props = new Set<string>();
    for (const animation of document.getAnimations()) {
      const effect = animation.effect as KeyframeEffect | null;
      if (effect?.getComputedTiming().iterations !== Infinity) continue;
      for (const frame of effect.getKeyframes()) for (const key of Object.keys(frame)) if (!['offset', 'easing', 'composite', 'computedOffset'].includes(key)) props.add(key);
    }
    return [...props].sort();
  });
  expect(animated).toEqual(['opacity', 'transform']);
});

test('a drawing is drawn stroke by stroke when it appears, and stays inside its tile while it moves', async ({ page }) => {
  await page.goto('/?phase=agents');
  // Every pen stroke of every drawing has its own drawing-in, each starting a little after the one before...
  const drawing = page.locator('figure[data-drawing="bin"] svg').first();
  await drawing.waitFor();
  const strokes = await drawing.locator('.ink').evaluateAll((all) =>
    all.map((stroke) => {
      const draw = stroke.getAnimations().find((a) => (a as CSSAnimation).animationName === 'laava-ink-draw');
      return { drawn: !!draw, startsAfterMs: Number(draw?.effect?.getComputedTiming().delay ?? -1) };
    })
  );
  expect(strokes.length).toBeGreaterThanOrEqual(4);
  expect(strokes.every((stroke) => stroke.drawn)).toBe(true);
  expect(new Set(strokes.map((stroke) => stroke.startsAfterMs)).size).toBeGreaterThan(2);
  // ...and a moment later every one is complete.
  const offsets = () => drawing.locator('.ink').evaluateAll((all) => all.map((stroke) => parseFloat(getComputedStyle(stroke).strokeDashoffset)));
  await expect.poll(async () => Math.max(...(await offsets())), { timeout: 3000 }).toBe(0);

  // Over a second and a half of motion, no part of any live drawing leaves its tile.
  const escaped = await page.evaluate(async () => {
    const out = new Set<string>();
    const until = performance.now() + 1500;
    while (performance.now() < until) {
      for (const tile of document.querySelectorAll<HTMLElement>('figure[data-drawing] .laava-track-tile[data-lit="true"]')) {
        const frame = tile.getBoundingClientRect();
        for (const part of tile.querySelectorAll<SVGGraphicsElement>('svg path, svg circle')) {
          const box = part.getBoundingClientRect();
          if (box.left < frame.left - 0.5 || box.right > frame.right + 0.5 || box.top < frame.top - 0.5 || box.bottom > frame.bottom + 0.5) out.add(tile.closest('figure')!.getAttribute('data-drawing')!);
        }
      }
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    return [...out];
  });
  expect(escaped).toEqual([]);
});

test('a job that finishes well gets its small burst once; one that fails does not; each job has its own pastel', async ({ page }) => {
  await page.goto('/?phase=agents');
  const home = page.getByRole('region', { name: 'Home tracks' });
  const done = home.getByRole('status', { name: 'Agent: Write down three ideas and play apocalypse' });
  const failed = home.getByRole('status', { name: 'Agent: Delete old-notes.txt and close notepad' });
  await expect(done).toHaveAttribute('data-agent-status', 'done', { timeout: 15_000 });
  await expect(failed).toHaveAttribute('data-agent-status', 'failed', { timeout: 15_000 });
  await expect(done.locator('.laava-track-tile')).toHaveAttribute('data-celebrated', 'true');
  expect(await failed.locator('.laava-track-tile').getAttribute('data-celebrated')).toBeNull();
  // The dots are gone again once they have flown.
  await expect(done.locator('.laava-spark')).toHaveCount(0, { timeout: 3000 });
  const colours = await home.getByRole('status').evaluateAll((all) => all.map((el) => getComputedStyle(el).getPropertyValue('--job').trim()));
  expect(new Set(colours).size).toBe(colours.length);
});
