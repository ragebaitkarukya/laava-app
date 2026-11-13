/**
 * Where the words a mark is about are on the screen.
 *
 * The screen's words and their boxes come from Windows' text reader (src-tauri/src/screen_text.rs), within a
 * pixel of the letters. The model only quotes the words; this finds the quote among the screen's words and
 * returns the part of each line it covers, so an underline lands under exactly those letters.
 *
 * Matching is on letters and digits only (the reader and the model disagree about quotes, dashes and commas),
 * case-insensitive, and forgiving of a letter or two the reader got wrong. A quote that covers part of a word
 * ("loadUser" in "loadUser(id:") gets that part of the word's box.
 */

export interface ScreenWord {
  text: string;
  /** Box in page (CSS) pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Line number in the listing given to the model (1-based). */
  line: number;
}

/** The part of one line of the screen that a quote covers, in page pixels. */
export interface Span {
  x: number;
  y: number;
  w: number;
  h: number;
  line: number;
}

/** One kept letter of the screen: which word it is in and where in that word. */
interface Letter {
  word: number;
  at: number;
}

interface Flat {
  /** Letters and digits of every word, lower case, words separated by a space. */
  text: string;
  /** For each character of `text`: its word and position (spaces point at nothing). */
  letters: (Letter | null)[];
}

const keep = (c: string) => /[\p{L}\p{N}]/u.test(c);
const fold = (c: string) => c.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

function flatten(words: readonly ScreenWord[]): Flat {
  let text = '';
  const letters: (Letter | null)[] = [];
  words.forEach((word, i) => {
    let any = false;
    [...word.text].forEach((c, at) => {
      if (!keep(c)) return;
      for (const f of fold(c)) {
        text += f;
        letters.push({ word: i, at });
      }
      any = true;
    });
    if (any) {
      text += ' ';
      letters.push(null);
    }
  });
  return { text, letters };
}

function normaliseQuote(quote: string): string {
  let out = '';
  for (const c of quote) out += keep(c) ? fold(c) : ' ';
  return out.replace(/\s+/g, ' ').trim();
}

/** Every place `needle` occurs in `hay`, exactly. */
function exactHits(hay: string, needle: string): [number, number][] {
  const hits: [number, number][] = [];
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) hits.push([i, i + needle.length]);
  return hits;
}

/**
 * The best approximate place of `needle` in `hay` (Sellers' algorithm: edit distance to any substring), or
 * null when even that needs more than about one edit in eight characters.
 */
function fuzzyHit(hay: string, needle: string): [number, number] | null {
  const m = needle.length;
  const allowed = Math.max(1, Math.floor(m / 8));
  if (m < 4) return null;
  let prev = new Array<number>(m + 1);
  let cur = new Array<number>(m + 1);
  // start[j]: where the match ending here began.
  let prevStart = new Array<number>(m + 1);
  let curStart = new Array<number>(m + 1);
  for (let j = 0; j <= m; j++) {
    prev[j] = j;
    prevStart[j] = 0;
  }
  let best: [number, number] | null = null;
  let bestCost = allowed + 1;
  for (let i = 1; i <= hay.length; i++) {
    cur[0] = 0;
    curStart[0] = i;
    for (let j = 1; j <= m; j++) {
      const sub = prev[j - 1] + (hay[i - 1] === needle[j - 1] ? 0 : 1);
      const del = prev[j] + 1;
      const ins = cur[j - 1] + 1;
      if (sub <= del && sub <= ins) {
        cur[j] = sub;
        curStart[j] = prevStart[j - 1];
      } else if (del <= ins) {
        cur[j] = del;
        curStart[j] = prevStart[j];
      } else {
        cur[j] = ins;
        curStart[j] = curStart[j - 1];
      }
    }
    if (cur[m] < bestCost) {
      bestCost = cur[m];
      best = [curStart[m], i];
    }
    [prev, cur] = [cur, prev];
    [prevStart, curStart] = [curStart, prevStart];
  }
  return best;
}

/**
 * How far along a word its `at`-th character starts (0..1), measured in a common font when one can be measured
 * (narrow commas, wide Ms), else by counting characters.
 */
let measurer: CanvasRenderingContext2D | null | undefined;
function fractionAt(text: string, at: number): number {
  if (at <= 0) return 0;
  if (at >= text.length) return 1;
  if (measurer === undefined) {
    try {
      measurer = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
      if (measurer) measurer.font = '16px "Segoe UI", Arial, sans-serif';
    } catch {
      measurer = null;
    }
  }
  const chars = [...text];
  if (measurer) {
    const whole = measurer.measureText(text).width;
    if (whole > 0) return measurer.measureText(chars.slice(0, at).join('')).width / whole;
  }
  return at / chars.length;
}

/** The spans (one per line) covered by the characters `from`..`to` of `flat`. */
function spansOf(flat: Flat, from: number, to: number, words: readonly ScreenWord[]): Span[] {
  // Per word: the first and last of its characters inside the match.
  const covered = new Map<number, [number, number]>();
  for (let i = from; i < to; i++) {
    const letter = flat.letters[i];
    if (!letter) continue;
    const seen = covered.get(letter.word);
    covered.set(letter.word, seen ? [Math.min(seen[0], letter.at), Math.max(seen[1], letter.at)] : [letter.at, letter.at]);
  }
  const byLine = new Map<number, Span>();
  for (const [index, [first, last]] of [...covered.entries()].sort((a, b) => a[0] - b[0])) {
    const word = words[index];
    // Punctuation at either end of the match ("risen," or "(id") stays outside the mark.
    const x0 = word.x + word.w * fractionAt(word.text, first);
    const x1 = word.x + word.w * fractionAt(word.text, last + 1);
    const span = byLine.get(word.line);
    if (!span) {
      byLine.set(word.line, { x: x0, y: word.y, w: x1 - x0, h: word.h, line: word.line });
    } else {
      const left = Math.min(span.x, x0);
      const right = Math.max(span.x + span.w, x1);
      const top = Math.min(span.y, word.y);
      const bottom = Math.max(span.y + span.h, word.y + word.h);
      byLine.set(word.line, { x: left, y: top, w: right - left, h: bottom - top, line: word.line });
    }
  }
  return [...byLine.values()].sort((p, q) => p.line - q.line);
}

/** Words in reading order: line by line, left to right. */
function readingOrder(words: readonly ScreenWord[]): ScreenWord[] {
  return [...words].sort((a, b) => a.line - b.line || a.x - b.x);
}

/**
 * Where `quote` is on the screen: the part of each line it covers, or null when it is not there. With several
 * places, the one nearest `line` (the line the model said) wins, else the first.
 */
export function locate(quote: string, line: number | null, screen: readonly ScreenWord[]): Span[] | null {
  const needle = normaliseQuote(quote);
  if (!needle) return null;
  const words = readingOrder(screen);
  const flat = flatten(words);
  const lineAt = (i: number) => {
    for (let k = i; k < flat.letters.length; k++) {
      const letter = flat.letters[k];
      if (letter) return words[letter.word].line;
    }
    return Infinity;
  };
  let hits = exactHits(flat.text, needle);
  // The reader sometimes joins two words or splits one: try again without spaces on either side.
  if (!hits.length && needle.includes(' ')) {
    const squeezed = squeeze(flat);
    hits = exactHits(squeezed.text, needle.replace(/ /g, '')).map(([a, b]) => [squeezed.map[a], squeezed.map[b - 1] + 1]);
  }
  if (!hits.length) {
    // Near the line the model named first (its quote is most likely from there), then anywhere.
    const fuzzy = (line !== null && nearLine(flat, words, line, needle)) || fuzzyHit(flat.text, needle);
    if (fuzzy) hits = [fuzzy];
  }
  if (!hits.length) return null;
  const [from, to] = line === null ? hits[0] : hits.reduce((best, hit) => (Math.abs(lineAt(hit[0]) - line) < Math.abs(lineAt(best[0]) - line) ? hit : best));
  const spans = spansOf(flat, from, to, words);
  return spans.length ? spans : null;
}

/** The flat text without its spaces, and where each character came from. */
function squeeze(flat: Flat): { text: string; map: number[] } {
  let text = '';
  const map: number[] = [];
  for (let i = 0; i < flat.text.length; i++) {
    if (flat.text[i] === ' ') continue;
    text += flat.text[i];
    map.push(i);
  }
  return { text, map };
}

/** A fuzzy match looked for only within a line either side of `line`. */
function nearLine(flat: Flat, words: readonly ScreenWord[], line: number, needle: string): [number, number] | null {
  let start = -1;
  let end = -1;
  flat.letters.forEach((letter, i) => {
    if (!letter || Math.abs(words[letter.word].line - line) > 1) return;
    if (start < 0) start = i;
    end = i + 1;
  });
  if (start < 0) return null;
  const hit = fuzzyHit(flat.text.slice(start, end), needle);
  return hit && [hit[0] + start, hit[1] + start];
}

/** The smallest box round some spans. */
export function boundsOf(spans: readonly { x: number; y: number; w: number; h: number }[]): { x: number; y: number; w: number; h: number } {
  const left = Math.min(...spans.map((s) => s.x));
  const top = Math.min(...spans.map((s) => s.y));
  const right = Math.max(...spans.map((s) => s.x + s.w));
  const bottom = Math.max(...spans.map((s) => s.y + s.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
}
