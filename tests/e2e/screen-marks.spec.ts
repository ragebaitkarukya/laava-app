import { expect, test, type Page } from '@playwright/test';

/**
 * Marks drawn on the screen, checked against where the words really are: the preview page (/?phase=marks) is a
 * pretend screen whose words the page itself knows exactly, with a model's reply streamed through the real path.
 */

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How many marks each pretend reply asks for. */
const MARKS: Record<string, number> = { novel: 6, code: 2, app: 3 };

async function open(page: Page, scene: string) {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`/?phase=marks&scene=${scene}`);
  // Every mark placed, the pen finished drawing them all, and the reply shown.
  await page.waitForFunction(
    (count) => {
      const drawn = [...document.querySelectorAll<SVGElement>('[data-mark] .anim-stroke, [data-mark] .anim-text')];
      return (
        document.querySelectorAll('[data-mark]').length === count &&
        drawn.every((el) => el.style.opacity === '1') &&
        document.querySelector('[data-reply]')!.textContent!.length > 20
      );
    },
    MARKS[scene],
    { timeout: 25000 }
  );
}

/** The box of the letters of a run of words on the pretend screen (as the text reader gives it). */
async function wordsBox(page: Page, words: string): Promise<Rect> {
  return page.evaluate((needle) => {
    const preview = (window as unknown as { __marksPreview: { words: { text: string; x: number; y: number; w: number; h: number }[] } }).__marksPreview;
    const parts = needle.split(' ');
    const list = preview.words;
    for (let i = 0; i < list.length; i++) {
      if (!parts.every((p, k) => list[i + k]?.text.replace(/[.,;]$/, '') === p)) continue;
      const run = list.slice(i, i + parts.length);
      const x = run[0].x;
      const last = run[run.length - 1];
      const y = Math.min(...run.map((w) => w.y));
      return { x, y, w: last.x + last.w - x, h: Math.max(...run.map((w) => w.y + w.h)) - y };
    }
    throw new Error(`not on the page: ${needle}`);
  }, words);
}

/** The points of every stroke of the marks of one kind. */
async function strokesOf(page: Page, kind: string): Promise<[number, number][][]> {
  return page.$$eval(`[data-kind="${kind}"] path.anim-stroke`, (paths) =>
    paths.filter((p) => !p.getAttribute('stroke-dasharray')).map((p) => [...p.getAttribute('d')!.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as [number, number]))
  );
}

const around = (pts: [number, number][]) => ({
  left: Math.min(...pts.map((p) => p[0])),
  right: Math.max(...pts.map((p) => p[0])),
  top: Math.min(...pts.map((p) => p[1])),
  bottom: Math.max(...pts.map((p) => p[1])),
});

test('marks the words of a novel page exactly: rings round words, an underline just under a phrase', async ({ page }) => {
  await open(page, 'novel');

  // The chat shows the reply only, never the mark lines.
  await expect(page.locator('[data-reply]')).not.toContainText('!circle');
  await expect(page.locator('[data-reply]')).toContainText("I've circled four words");

  const rings = await strokesOf(page, 'circle');
  expect(rings).toHaveLength(4);
  for (const [i, word] of ['impertinent', 'melancholy', 'labyrinth', 'ochre'].entries()) {
    const box = await wordsBox(page, word);
    const ring = around(rings[i]);
    expect(ring.left).toBeLessThan(box.x);
    expect(ring.right).toBeGreaterThan(box.x + box.w);
    expect(ring.top).toBeLessThan(box.y);
    expect(ring.bottom).toBeGreaterThan(box.y + box.h);
    // Snug round the word, not round its neighbours.
    expect(ring.right - ring.left - box.w).toBeLessThan(40);
  }

  const [underline] = await strokesOf(page, 'underline');
  const phrase = await wordsBox(page, 'handwriting deliberate and unfamiliar');
  const line = around(underline);
  expect(line.top - (phrase.y + phrase.h)).toBeGreaterThanOrEqual(0.5);
  expect(line.bottom - (phrase.y + phrase.h)).toBeLessThanOrEqual(7);
  expect(Math.abs(line.left - phrase.x)).toBeLessThanOrEqual(4);
  expect(Math.abs(line.right - (phrase.x + phrase.w))).toBeLessThanOrEqual(4);

  // Each meaning is written beside its word, on paper, without covering any other word of the page.
  const notes = await page.$$eval('[data-kind="circle"] text', (els) => els.map((e) => e.textContent));
  expect(notes).toEqual(['rude, too bold', 'deep sadness', 'a maze', 'earthy yellow']);
  const covered = await page.evaluate(() => {
    const preview = (window as unknown as { __marksPreview: { words: { text: string; x: number; y: number; w: number; h: number }[] } }).__marksPreview;
    return [...document.querySelectorAll('[data-mark] rect.anim-fill')].flatMap((paper) => {
      const p = (paper as SVGRectElement).getBBox();
      return preview.words.filter((w) => p.x < w.x + w.w && p.x + p.width > w.x && p.y < w.y + w.h && p.y + p.height > w.y).map((w) => w.text);
    });
  });
  expect(covered).toEqual([]);
});

test('marks part of a line of code', async ({ page }) => {
  await open(page, 'code');
  const [ring] = await strokesOf(page, 'circle');
  const word = await page.evaluate(() => {
    const preview = (window as unknown as { __marksPreview: { words: { text: string; x: number; y: number; w: number; h: number }[] } }).__marksPreview;
    return preview.words.find((w) => w.text.startsWith('data.mail'))!;
  });
  const r = around(ring);
  expect(r.left).toBeLessThan(word.x);
  expect(r.left).toBeGreaterThan(word.x - 20);
  // "data.mail};" is one word to the reader: the ring stops at "mail", not at the brace.
  expect(r.right).toBeLessThan(word.x + word.w + 16);
  const [underline] = await strokesOf(page, 'underline');
  const phrase = await wordsBox(page, 'total += item.price');
  expect(around(underline).top).toBeGreaterThan(phrase.y + phrase.h);
});

test('boxes a button by its label, points at it, and rings an icon that has no words', async ({ page }) => {
  await open(page, 'app');
  const label = await wordsBox(page, 'Export');
  const box = around((await strokesOf(page, 'box'))[0]);
  expect(box.left).toBeLessThan(label.x);
  expect(box.right).toBeGreaterThan(label.x + label.w);
  const arrow = (await strokesOf(page, 'arrow'))[0];
  const [ex, ey] = arrow[arrow.length - 1];
  expect(Math.max(label.x - ex, 0, ex - (label.x + label.w))).toBeLessThan(14);
  expect(Math.max(label.y - ey, 0, ey - (label.y + label.h))).toBeLessThan(14);
  await expect(page.locator('[data-kind="arrow"] text')).toHaveText('click here');
  const gear = await page.locator('[data-thing]').boundingBox();
  const ring = around((await strokesOf(page, 'circle'))[0]);
  expect(ring.left).toBeLessThan(gear!.x);
  expect(ring.right).toBeGreaterThan(gear!.x + gear!.width);
});

test('the marks fade away when the screen moves', async ({ page }) => {
  await open(page, 'novel');
  await page.getByRole('button', { name: 'scroll' }).click();
  await expect(page.locator('[data-screen-ink]')).toHaveCount(0);
});
