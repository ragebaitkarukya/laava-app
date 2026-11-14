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

/** How many groups each pretend reply draws: its marks, and a group for each note (written after the marks; an arrow's note is part of the arrow). */
const MARKS: Record<string, number> = { novel: 10, letter: 9, write: 1, code: 4, app: 3 };

async function open(page: Page, scene: string) {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`/?phase=marks&scene=${scene}`);
  // Every mark placed, the pen finished drawing them all, and the reply shown.
  await page.waitForFunction(
    (count) =>
      document.querySelectorAll('[data-mark]').length === count &&
      document.querySelector('[data-screen-ink][data-drawn]') !== null &&
      document.querySelector('[data-reply]')!.textContent!.length > 20,
    MARKS[scene],
    { timeout: 25000 }
  );
}

/** The box of the letters of a run of words on the pretend screen (as the text reader gives it). */
async function wordsBox(page: Page, words: string): Promise<Rect> {
  return (await lineBoxes(page, words))[0];
}

/** The box of the letters of a run of words, one per line it runs over. */
async function lineBoxes(page: Page, words: string): Promise<Rect[]> {
  return page.evaluate((needle) => {
    const preview = (window as unknown as { __marksPreview: { words: { text: string; x: number; y: number; w: number; h: number }[] } }).__marksPreview;
    const parts = needle.split(' ');
    const list = preview.words;
    for (let i = 0; i < list.length; i++) {
      if (!parts.every((p, k) => list[i + k]?.text.replace(/[.,;]$/, '') === p)) continue;
      const run = list.slice(i, i + parts.length);
      const lines = new Map<number, typeof run>();
      for (const w of run) {
        const key = [...lines.keys()].find((y) => Math.abs(y - w.y) < 6) ?? w.y;
        lines.set(key, [...(lines.get(key) ?? []), w]);
      }
      return [...lines.values()].map((line) => {
        const x = Math.min(...line.map((w) => w.x));
        const y = Math.min(...line.map((w) => w.y));
        return { x, y, w: Math.max(...line.map((w) => w.x + w.w)) - x, h: Math.max(...line.map((w) => w.y + w.h)) - y };
      });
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

  // One underline for each line the phrase runs over, each just under that line's letters, end to end.
  const underlines = await strokesOf(page, 'underline');
  const phraseLines = await lineBoxes(page, 'handwriting deliberate and unfamiliar');
  expect(underlines).toHaveLength(phraseLines.length);
  phraseLines.forEach((phrase, i) => {
    const line = around(underlines[i]);
    expect(line.top - (phrase.y + phrase.h)).toBeGreaterThanOrEqual(0.5);
    expect(line.bottom - (phrase.y + phrase.h)).toBeLessThanOrEqual(7);
    expect(Math.abs(line.left - phrase.x)).toBeLessThanOrEqual(4);
    expect(Math.abs(line.right - (phrase.x + phrase.w))).toBeLessThanOrEqual(4);
  });

  // Each meaning is written beside its word, on paper, without covering any other word of the page.
  const notes = await page.$$eval('[data-kind="note"] text', (els) => els.map((e) => e.textContent));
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

test('each note reads as its own word\'s, even with two ringed words on one line (as on the owner\'s screen)', async ({ page }) => {
  await open(page, 'letter');
  const problems = await page.evaluate(() => {
    const preview = (window as unknown as { __marksPreview: { words: { text: string; x: number; y: number; w: number; h: number }[] } }).__marksPreview;
    type Box = { x: number; y: number; w: number; h: number };
    // The words each ring went round.
    const ringed = new Map<string, Box>();
    for (const g of document.querySelectorAll('[data-kind="circle"]')) {
      const r = (g.querySelector('path') as SVGPathElement).getBBox();
      const inside = preview.words.filter((w) => w.x + w.w / 2 > r.x && w.x + w.w / 2 < r.x + r.width && w.y + w.h / 2 > r.y && w.y + w.h / 2 < r.y + r.height);
      const x = Math.min(...inside.map((w) => w.x));
      const y = Math.min(...inside.map((w) => w.y));
      ringed.set(g.getAttribute('data-mark')!, { x, y, w: Math.max(...inside.map((w) => w.x + w.w)) - x, h: Math.max(...inside.map((w) => w.y + w.h)) - y });
    }
    const apart = (a: Box, b: Box) => Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0);
    const out: string[] = [];
    for (const g of document.querySelectorAll('[data-kind="note"]')) {
      const b = (g.querySelector('rect') as SVGRectElement).getBBox();
      const paper = { x: b.x, y: b.y, w: b.width, h: b.height };
      const own = ringed.get(g.getAttribute('data-for')!)!;
      for (const [id, other] of ringed) {
        if (id === g.getAttribute('data-for')) continue;
        const level = other.y < paper.y + paper.h - 2 && other.y + other.h > paper.y + 2;
        if (level && apart(paper, other) < apart(paper, own)) out.push(`"${g.textContent}" sits nearer another ringed word than its own`);
      }
      // A leader line must not run under another ring's words.
      const leader = g.querySelector('path');
      if (leader) {
        const l = leader.getBBox();
        for (const [id, other] of ringed) if (id !== g.getAttribute('data-for') && l.x < other.x + other.w && l.x + l.width > other.x && l.y >= other.y - 8 && l.y <= other.y + other.h + 8 && l.height < 4) out.push(`"${g.textContent}"'s line runs under another ring`);
      }
    }
    return out;
  });
  expect(problems).toEqual([]);
  await expect(page.locator('[data-kind="note"] text')).toHaveText(['rude/presumptuous', 'deep sadness', 'natural temperament', 'intricate maze']);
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

test('the marks stay until Vanish is clicked, whose button sits in blank space; then they smudge away one after another', async ({ page }) => {
  await open(page, 'novel');
  const vanish = page.getByRole('button', { name: 'Vanish' });
  await expect(vanish).toBeVisible();
  // The button covers no word of the page and no mark or note.
  const covered = await page.evaluate(() => {
    const preview = (window as unknown as { __marksPreview: { words: { text: string; x: number; y: number; w: number; h: number }[] } }).__marksPreview;
    const b = document.querySelector('[data-vanish]')!.getBoundingClientRect();
    const hits = (r: { x: number; y: number; w: number; h: number }) => b.left < r.x + r.w && b.right > r.x && b.top < r.y + r.h && b.bottom > r.y;
    const marks = [...document.querySelectorAll('[data-mark]')].map((g) => g.getBoundingClientRect()).map((r) => ({ x: r.left, y: r.top, w: r.width, h: r.height }));
    return [...preview.words.filter(hits).map((w) => w.text), ...marks.filter(hits).map(() => '(a mark)')];
  });
  expect(covered).toEqual([]);
  // It takes the mouse on the desktop (the shell is told where it is).
  await expect(vanish).toHaveAttribute('data-hit-region');

  // Nothing goes on its own.
  await page.waitForTimeout(1500);
  await expect(page.locator('[data-mark]')).toHaveCount(10);

  await vanish.click();
  await expect(vanish).toHaveCount(0);
  // Smudged one after another, the newest first: part-way through, the last marks are fading and the first still whole.
  await page.waitForTimeout(250);
  const opacities = await page.$$eval('[data-mark]', (gs) => gs.map((g) => Number(getComputedStyle(g).opacity)));
  expect(opacities[0]).toBe(1);
  expect(opacities[opacities.length - 1]).toBeLessThan(1);
  await expect(page.locator('[data-screen-ink]')).toHaveCount(0, { timeout: 5000 });
});

test("words of the user's own are written by hand in blank space, and Vanish takes them away", async ({ page }) => {
  await open(page, 'write');
  const lines = page.locator('[data-kind="write"] text');
  await expect(lines.first()).toBeVisible();
  const written = (await lines.allTextContents()).join(' ');
  expect(written).toBe('The best way to predict the future is to create it, one honest step at a time.');
  const covered = await page.evaluate(() => {
    const preview = (window as unknown as { __marksPreview: { words: { text: string; x: number; y: number; w: number; h: number }[] } }).__marksPreview;
    return [...document.querySelectorAll('[data-kind="write"] text')].flatMap((t) => {
      const r = t.getBoundingClientRect();
      return preview.words.filter((w) => r.left < w.x + w.w && r.right > w.x && r.top < w.y + w.h && r.bottom > w.y).map((w) => w.text);
    });
  });
  expect(covered).toEqual([]);
  await page.getByRole('button', { name: 'Vanish' }).click();
  await expect(page.locator('[data-screen-ink]')).toHaveCount(0, { timeout: 5000 });
});

