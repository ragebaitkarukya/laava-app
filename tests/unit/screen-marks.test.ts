import { beforeEach, describe, expect, it } from 'vitest';
import { MarkStream, parseMarkLine, withoutMarks, type MarkRequest } from '../../src/lib/screen-marks/marks';
import { locate, type ScreenWord } from '../../src/lib/screen-marks/locate';
import { placeMark, placeVanishButton, VANISH_BUTTON, type InkNote, type InkStroke, type PlaceContext } from '../../src/lib/screen-marks/place';
import * as lookModule from '../../src/lib/screen-marks/look';
import { fromRaw, listScreenText } from '../../src/lib/screen-marks/look';
import { parseBoxes } from '../../src/lib/screen-marks/ground';
import { MarkSession } from '../../src/lib/screen-marks/session';
import { screenInk } from '../../src/lib/screen-marks/ink';

/** Words laid out like a page: each line's words 10 px per character apart, lines 30 px apart, 16 px tall. */
function page(lines: string[], left = 100, top = 100): ScreenWord[] {
  const words: ScreenWord[] = [];
  lines.forEach((line, i) => {
    let x = left;
    for (const text of line.split(' ')) {
      words.push({ text, x, y: top + i * 30, w: text.length * 10, h: 16, line: i + 1 });
      x += text.length * 10 + 8;
    }
  });
  return words;
}

const NOVEL = page([
  'The rain had not stopped for three days,',
  'and the house seemed to lean further into',
  'the hill. Eleanor kept the lamps lit long',
  'after supper; the dark had grown impertinent.',
]);

describe('mark lines', () => {
  it('reads each kind of mark, with and without a line number and a note', () => {
    expect(parseMarkLine('!circle 3 "Eleanor" = the heroine')).toEqual({ kind: 'circle', line: 3, target: 'Eleanor', area: false, note: 'the heroine' });
    expect(parseMarkLine('!underline 2 "seemed to lean"')).toEqual({ kind: 'underline', line: 2, target: 'seemed to lean', area: false, note: null });
    expect(parseMarkLine('!highlight "impertinent"')).toMatchObject({ kind: 'highlight', line: null, target: 'impertinent' });
    expect(parseMarkLine('!box area "the red record button, top left"')).toMatchObject({ kind: 'box', area: true, target: 'the red record button, top left' });
    expect(parseMarkLine('!arrow L5 “Export” — click here')).toMatchObject({ kind: 'arrow', line: 5, target: 'Export', note: 'click here' });
    expect(parseMarkLine('- !ring 4: "supper" | evening meal')).toMatchObject({ kind: 'circle', line: 4, target: 'supper', note: 'evening meal' });
  });

  it('leaves ordinary text alone', () => {
    expect(parseMarkLine('I have circled the hard words.')).toBeNull();
    expect(parseMarkLine('! not a mark')).toBeNull();
    expect(parseMarkLine('!circle')).toBeNull();
  });

  it('takes the mark lines out of a streaming reply, however it is cut up, and hands each mark over once', () => {
    const reply = '!circle 3 "Eleanor" = the heroine\n!underline 4 "grown impertinent"\n\nI circled Eleanor and underlined the last words.\nThat is all.';
    for (const size of [1, 2, 3, 7, 50]) {
      const marks: MarkRequest[] = [];
      const stream = new MarkStream((m) => marks.push(m));
      let shown = '';
      for (let i = 0; i < reply.length; i += size) shown += stream.push(reply.slice(i, i + size));
      shown += stream.end();
      expect(shown).toBe('I circled Eleanor and underlined the last words.\nThat is all.');
      expect(marks.map((m) => m.target)).toEqual(['Eleanor', 'grown impertinent']);
    }
  });

  it('shows ordinary text as it arrives, not a line later', () => {
    const stream = new MarkStream(() => {});
    expect(stream.push('Hello the')).toBe('Hello the');
    expect(stream.push('re')).toBe('re');
  });

  it('takes a mark from the very end of a reply that has no newline after it', () => {
    const marks: MarkRequest[] = [];
    const stream = new MarkStream((m) => marks.push(m));
    expect(stream.push('Here it is.\n!box 1 "rain"') + stream.end()).toBe('Here it is.\n');
    expect(marks).toHaveLength(1);
  });

  it('gives a finished reply without its marks', () => {
    expect(withoutMarks('!circle 1 "rain"\n\nThe rain is circled.')).toBe('The rain is circled.');
  });
});

describe('finding the quoted words on the screen', () => {
  it('finds a single word exactly', () => {
    const spans = locate('Eleanor', 3, NOVEL)!;
    const word = NOVEL.find((w) => w.text === 'Eleanor')!;
    expect(spans).toEqual([{ x: word.x, y: word.y, w: word.w, h: word.h, line: 3 }]);
  });

  it('covers a phrase from its first letter to its last', () => {
    const [span] = locate('seemed to lean', 2, NOVEL)!;
    const first = NOVEL.find((w) => w.text === 'seemed')!;
    const last = NOVEL.find((w) => w.text === 'lean')!;
    expect(span.x).toBe(first.x);
    expect(span.x + span.w).toBe(last.x + last.w);
  });

  it('leaves the punctuation after a word outside the mark', () => {
    const [span] = locate('days', 1, NOVEL)!;
    const word = NOVEL.find((w) => w.text === 'days,')!;
    expect(span.x).toBe(word.x);
    expect(span.w).toBeCloseTo(word.w * (4 / 5));
  });

  it('gives each line its own span when a phrase runs over a line end', () => {
    const spans = locate('lamps lit long after supper', 3, NOVEL)!;
    expect(spans.map((s) => s.line)).toEqual([3, 4]);
  });

  it('ignores case, curly quotes and dashes, and a letter the reader got wrong', () => {
    expect(locate('THE HILL', null, NOVEL)).not.toBeNull();
    expect(locate('grown imperttinent', 4, NOVEL)).not.toBeNull();
  });

  it('picks the occurrence on the line the model named', () => {
    const spans = locate('the', 3, NOVEL)!;
    expect(spans[0].line).toBe(3);
    expect(locate('the', 2, NOVEL)![0].line).toBe(2);
  });

  it('marks part of a word when the quote is part of it, as in code', () => {
    const code = page(['const user = await loadUser(id);']);
    const [span] = locate('loadUser', 1, code)!;
    const word = code.find((w) => w.text.startsWith('loadUser'))!;
    expect(span.x).toBe(word.x);
    expect(span.w).toBeCloseTo(word.w * (8 / 'loadUser(id);'.length));
  });

  it('finds words the reader joined or split', () => {
    const joined = page(['set up the well known plan']);
    joined.splice(3, 2, { text: 'wellknown', x: 300, y: 100, w: 90, h: 16, line: 1 });
    expect(locate('well known', 1, joined)).not.toBeNull();
  });

  it('says so when the words are not on the screen', () => {
    expect(locate('photosynthesis', null, NOVEL)).toBeNull();
    expect(locate('  ', null, NOVEL)).toBeNull();
  });
});

const ctx = (words: ScreenWord[] = NOVEL): PlaceContext => ({ words, taken: [], screen: { w: 1920, h: 1080 } });
const pointsOf = (d: string) => [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);

describe('drawing the marks', () => {
  const word = NOVEL.find((w) => w.text === 'Eleanor')!;
  const spans = locate('Eleanor', 3, NOVEL)!;

  it('draws an underline just below the letters, from end to end', () => {
    const mark = placeMark('m', 'underline', { spans }, null, ctx());
    const pts = pointsOf((mark.shapes[0] as InkStroke).d);
    const bottom = word.y + word.h;
    for (const [, y] of pts) expect(y - bottom).toBeGreaterThan(0.5), expect(y - bottom).toBeLessThan(6.5);
    expect(pts[0][0]).toBeCloseTo(word.x - 2, 0);
    expect(pts[pts.length - 1][0]).toBeCloseTo(word.x + word.w + 2, 0);
  });

  it('draws a ring round the word, clear of its letters', () => {
    const mark = placeMark('m', 'circle', { spans }, null, ctx());
    const pts = pointsOf((mark.shapes[0] as InkStroke).d);
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    expect(Math.min(...xs)).toBeLessThan(word.x);
    expect(Math.max(...xs)).toBeGreaterThan(word.x + word.w);
    expect(Math.min(...ys)).toBeLessThan(word.y);
    expect(Math.max(...ys)).toBeGreaterThan(word.y + word.h);
    // Snug: not far outside the word either.
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(word.w + 40);
  });

  it('highlights with see-through ink as tall as the letters', () => {
    const stroke = placeMark('m', 'highlight', { spans }, null, ctx()).shapes[0] as InkStroke;
    expect(stroke.opacity).toBeLessThan(0.5);
    expect(stroke.width).toBeGreaterThanOrEqual(word.h);
  });

  it('puts a note on paper beside the mark, where it covers no other words', () => {
    const c = ctx();
    const mark = placeMark('m', 'circle', { spans }, 'the heroine', c);
    const note = mark.shapes.find((s): s is InkNote => s.kind === 'note')!;
    expect(note.text).toBe('the heroine');
    for (const w of NOVEL) {
      const apart = note.paper.x >= w.x + w.w || note.paper.x + note.paper.w <= w.x || note.paper.y >= w.y + w.h || note.paper.y + note.paper.h <= w.y;
      expect(apart).toBe(true);
    }
    expect(c.taken.length).toBe(2);
  });

  it('keeps two notes from landing on each other', () => {
    const c = ctx();
    const a = placeMark('a', 'circle', { spans: locate('lamps', 3, NOVEL)! }, 'oil lights', c);
    const b = placeMark('b', 'circle', { spans: locate('long', 3, NOVEL)! }, 'for hours', c);
    const pa = (a.shapes.find((s) => s.kind === 'note') as InkNote).paper;
    const pb = (b.shapes.find((s) => s.kind === 'note') as InkNote).paper;
    const apart = pa.x >= pb.x + pb.w || pa.x + pa.w <= pb.x || pa.y >= pb.y + pb.h || pa.y + pa.h <= pb.y;
    expect(apart).toBe(true);
  });

  it('points an arrow at a box, ending at its edge, with the note at its tail', () => {
    const box = { x: 900, y: 500, w: 40, h: 40 };
    const mark = placeMark('m', 'arrow', { box }, 'record', ctx([]));
    const stroke = mark.shapes[0] as InkStroke;
    expect(stroke.arrow).toBe(true);
    const pts = pointsOf(stroke.d);
    const end = pts[pts.length - 1];
    const dx = Math.max(box.x - end[0], 0, end[0] - (box.x + box.w));
    const dy = Math.max(box.y - end[1], 0, end[1] - (box.y + box.h));
    expect(Math.hypot(dx, dy)).toBeLessThan(12);
    expect(mark.shapes.some((s) => s.kind === 'note')).toBe(true);
  });

  it('keeps everything on the screen near its edges', () => {
    const corner = page(['Settings'], 1840, 8);
    const mark = placeMark('m', 'circle', { spans: locate('Settings', 1, corner)! }, 'open me', { words: corner, taken: [], screen: { w: 1920, h: 1080 } });
    const note = mark.shapes.find((s): s is InkNote => s.kind === 'note')!;
    expect(note.paper.x + note.paper.w).toBeLessThanOrEqual(1920);
    expect(note.paper.y).toBeGreaterThanOrEqual(0);
  });
});

describe('the look at the screen', () => {
  it('turns the reader\'s boxes into page pixels and numbers the lines from 1', () => {
    const look = fromRaw(
      { image: 'data:', words: [{ text: 'Hello', x: 20, y: 40, w: 100, h: 30, line: 0 }, { text: 'world', x: 20, y: 90, w: 100, h: 30, line: 3 }], origin: [200, 100], size: [800, 600] },
      2,
      { w: 960, h: 540 }
    );
    expect(look.words[0]).toEqual({ text: 'Hello', x: 110, y: 70, w: 50, h: 15, line: 1 });
    expect(look.words[1].line).toBe(2);
    expect(look.listing).toBe('1: Hello\n2: world');
    expect(look.shown).toEqual({ x: 100, y: 50, w: 400, h: 300 });
    expect(look.screenKey).toBe('');
  });

  it('says which monitor it is a look at, by where that monitor is on the desktop', () => {
    const raw = { image: 'data:', words: [], origin: [0, 0] as [number, number], size: [3840, 2160] as [number, number] };
    const side = fromRaw({ ...raw, screen: { x: -3840, y: -200, width: 3840, height: 2160, scale: 1.5 } }, 1.5, { w: 2560, h: 1440 });
    expect(side.screenKey).toBe('-3840,-200,3840x2160');
    expect(side.shown).toEqual({ x: 0, y: 0, w: 2560, h: 1440 });
    // The same monitor at another scale is still the same monitor.
    expect(fromRaw({ ...raw, screen: { x: -3840, y: -200, width: 3840, height: 2160, scale: 1 } }, 1, { w: 3840, h: 2160 }).screenKey).toBe(side.screenKey);
  });

  it('lists a great deal of text only in part, and says so', () => {
    const many = page(Array.from({ length: 400 }, (_, i) => `line number ${i}`));
    const listing = listScreenText(many);
    expect(listing.split('\n').length).toBeLessThanOrEqual(221);
    expect(listing.endsWith('(more text further on, not listed)')).toBe(true);
  });
});

describe('pointing at things without words', () => {
  it('reads boxes from a pointing model\'s answer, in order or by number', () => {
    expect(parseBoxes('```json\n[{"i": 2, "box_2d": [100, 200, 300, 400]}, {"i": 1, "box_2d": null}]\n```', 2)).toEqual([null, [100, 200, 300, 400]]);
    expect(parseBoxes('not json', 1)).toEqual([null]);
    expect(parseBoxes('[{"box_2d": [0, 0, 0, 0]}]', 1)).toEqual([null]);
  });
});

/** A clean screen, as after Vanish. */
function wipe() {
  screenInk.vanish();
  screenInk.vanished();
}

describe('one answer\'s marks', () => {
  const look = { image: 'data:', words: NOVEL, listing: listScreenText(NOVEL), shown: { x: 0, y: 0, w: 1920, h: 1080 }, screen: { w: 1920, h: 1080 } };
  beforeEach(wipe);

  it('draws each mark as its line completes and shows only the reply', async () => {
    const session = new MarkSession(look, null);
    const sheet = screenInk.getSnapshot().sheet;
    let shown = session.push('!circle 3 "Eleanor" = the heroine\n');
    expect(screenInk.getSnapshot().marks).toHaveLength(1);
    shown += session.push('\nI circled her name.');
    shown += session.end();
    expect(shown).toBe('I circled her name.');
    expect(screenInk.getSnapshot().sheet).toBe(sheet);
    expect(session.summary()).toBe('Marked on the user\'s screen: circle "Eleanor" (the heroine).');
  });

  it('asks the pointing model, once, for everything it could not find in the words', async () => {
    const asked: string[][] = [];
    const session = new MarkSession(look, async (things) => {
      asked.push([...things]);
      return things.map((_, i) => ({ x: 500 + i * 100, y: 500, w: 40, h: 40 }));
    });
    session.push('!box area "the record button"\n!circle "photosynthesis"\n!underline 1 "rain"\n\nDone.');
    session.end();
    const { placed, missed } = await session.settled();
    expect(asked).toEqual([['the record button', 'the text "photosynthesis"']]);
    expect(placed).toHaveLength(3);
    expect(missed).toHaveLength(0);
  });

  it('writes the notes once the marks are known, each where it reads as its own mark\'s (seen on the owner\'s screen)', async () => {
    // Two ringed words on one line, each with a meaning: the first one's note must not end up beside the second.
    const lines = page([
      'Eleanor kept the lamps lit long after supper, not because she was afraid of',
      'the dark but because the dark had lately grown impertinent, pressing its',
      'Her brother called it melancholy; the doctor, more expensively, called it a disposition.',
      'She called it nothing at all, and went on mending the quilt her grandmother',
      'had left unfinished, a labyrinth of indigo and ochre that refused to resolve',
    ], 400); // a page with margins either side, as a book or a web page has
    const dense = { image: 'data:', words: lines, listing: listScreenText(lines), shown: { x: 0, y: 0, w: 1920, h: 1080 }, screen: { w: 1920, h: 1080 } };
    const session = new MarkSession(dense, null);
    session.push('!circle 3 "melancholy" = deep sadness\n!circle 3 "disposition" = temperament\n!circle 2 "impertinent" = rude\n!circle 5 "labyrinth" = a maze\n');
    // The rings are drawn as their lines arrive; the notes wait for the last mark line.
    expect(screenInk.getSnapshot().marks.map((m) => m.kind)).toEqual(['circle', 'circle', 'circle', 'circle']);
    session.push('\nI circled four words.');
    session.end();
    await session.settled();
    const marks = screenInk.getSnapshot().marks;
    const rings = marks.filter((m) => m.kind === 'circle');
    const notes = marks.filter((m) => m.kind === 'note');
    expect(notes.map((n) => n.for)).toEqual([rings[0].id, rings[1].id, rings[2].id, rings[3].id]);
    const apart = (a: { x: number; w: number }, b: { x: number; w: number }) => Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0);
    for (const note of notes) {
      const paper = (note.shapes.find((s) => s.kind === 'note') as InkNote).paper;
      // A ring's bounds are its words grown by 14 px: "level" is level with the words themselves.
      const words = (b: { x: number; y: number; w: number; h: number }) => ({ x: b.x + 14, y: b.y + 14, w: b.w - 28, h: b.h - 28 });
      const own = words(rings.find((r) => r.id === note.for)!.bounds);
      for (const other of rings.filter((r) => r.id !== note.for).map((r) => words(r.bounds))) {
        const level = other.y < paper.y + paper.h && other.y + other.h > paper.y;
        if (level) expect(apart(paper, other)).toBeGreaterThanOrEqual(apart(paper, own));
      }
      for (const w of lines) expect(paper.x >= w.x + w.w || paper.x + paper.w <= w.x || paper.y >= w.y + w.h || paper.y + paper.h <= w.y).toBe(true);
    }
    const papers = notes.map((n) => (n.shapes.find((s) => s.kind === 'note') as InkNote).paper);
    for (const [i, a] of papers.entries()) for (const b of papers.slice(i + 1)) expect(a.x >= b.x + b.w || a.x + a.w <= b.x || a.y >= b.y + b.h || a.y + a.h <= b.y).toBe(true);
  });

  it('keeps the marks of earlier answers: a new answer\'s marks join them, clear of them', () => {
    new MarkSession(look, null).push('!circle 1 "rain"\n');
    const later = new MarkSession(look, null);
    later.push('!circle 1 "rain" = water from the sky\n\nAgain.');
    later.end();
    return later.settled().then(() => {
      const marks = screenInk.getSnapshot().marks;
      expect(marks.filter((m) => m.kind === 'circle')).toHaveLength(2);
      expect(marks[0].id).not.toBe(marks[1].id);
    });
  });
});

describe('labels on a picture (owner, 2026-11-14: "label it" on a heart picture with no labels)', () => {
  beforeEach(wipe);

  it('reads a label line', () => {
    expect(parseMarkLine('!label area "the right ventricle, lower left of the heart" = Right ventricle')).toEqual({
      kind: 'label',
      line: null,
      target: 'the right ventricle, lower left of the heart',
      area: true,
      note: 'Right ventricle',
    });
  });

  it('puts a dot on each part and its name beside the picture, left parts on the left, none on another', async () => {
    const picture = { x: 800, y: 300, w: 320, h: 360 };
    const parts: Record<string, { x: number; y: number; w: number; h: number }> = {
      'the aorta': { x: 950, y: 310, w: 60, h: 60 },
      'the right atrium': { x: 830, y: 400, w: 60, h: 60 },
      'the left atrium': { x: 1030, y: 400, w: 60, h: 60 },
      'the right ventricle': { x: 840, y: 520, w: 70, h: 70 },
      'the left ventricle': { x: 1010, y: 520, w: 70, h: 70 },
      'the vena cava': { x: 850, y: 330, w: 30, h: 50 },
    };
    const asked: string[][] = [];
    const blank = { image: 'data:', words: [], listing: '', shown: { x: 0, y: 0, w: 1920, h: 1080 }, screen: { w: 1920, h: 1080 } };
    const session = new MarkSession(blank, async (things) => {
      asked.push([...things]);
      return things.map((t) => parts[t] ?? (t.startsWith('the whole picture') ? picture : null));
    });
    session.push(Object.keys(parts).map((p) => `!label area "${p}" = ${p.slice(4)}`).join('\n') + '\n\nI have labelled the heart.');
    session.end();
    await session.settled();
    expect(asked).toHaveLength(1);
    expect(asked[0].at(-1)).toMatch(/^the whole picture/);
    const labels = screenInk.getSnapshot().marks.filter((m) => m.kind === 'label');
    expect(labels).toHaveLength(6);
    const papers = labels.map((m) => (m.shapes.find((s) => s.kind === 'note') as InkNote).paper);
    labels.forEach((m, i) => {
      expect(m.shapes.map((s) => s.kind)).toEqual(['stroke', 'stroke', 'note']);
      const part = Object.values(parts)[i];
      const left = part.x + part.w / 2 < picture.x + picture.w / 2;
      // Outside the picture, on the part's side.
      if (left) expect(papers[i].x + papers[i].w).toBeLessThanOrEqual(picture.x);
      else expect(papers[i].x).toBeGreaterThanOrEqual(picture.x + picture.w);
    });
    for (let i = 0; i < papers.length; i++)
      for (let j = i + 1; j < papers.length; j++) {
        const [a, b] = [papers[i], papers[j]];
        expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, `${i} and ${j} overlap`).toBe(false);
      }
    expect(session.summary()).toContain('label "the aorta" (aorta)');
  });
});

describe('Vanish', () => {
  const look = { image: 'data:', words: NOVEL, listing: listScreenText(NOVEL), shown: { x: 0, y: 0, w: 1920, h: 1080 }, screen: { w: 1920, h: 1080 } };
  beforeEach(wipe);

  it('puts its button beside the marks, in blank space: on no word and no mark', () => {
    new MarkSession(look, null).push('!circle 3 "Eleanor"\n!underline 4 "grown impertinent"\n');
    const { marks, button } = screenInk.getSnapshot();
    expect(button).not.toBeNull();
    const b = button!;
    expect(b.w).toBe(VANISH_BUTTON.w);
    const apart = (a: { x: number; y: number; w: number; h: number }) => b.x >= a.x + a.w || b.x + b.w <= a.x || b.y >= a.y + a.h || b.y + b.h <= a.y;
    for (const w of NOVEL) expect(apart(w), w.text).toBe(true);
    for (const m of marks) expect(apart(m.bounds)).toBe(true);
    // Near the marks, not off in a corner.
    const right = Math.max(...marks.map((m) => m.bounds.x + m.bounds.w));
    expect(b.x - right).toBeLessThan(200);
  });

  it('keeps clear of the island at the top of the screen and of the screen\'s edges', () => {
    const top = page(['Settings'], 940, 10);
    const marks = [placeMark('m', 'circle', { spans: locate('Settings', 1, top)! }, null, { words: top, taken: [], screen: { w: 1920, h: 1080 } })];
    const b = placeVanishButton(marks, top, { w: 1920, h: 1080 });
    expect(b.y >= 64 || b.x + b.w <= 960 - 340 || b.x >= 960 + 340).toBe(true);
    expect(b.x).toBeGreaterThanOrEqual(8);
  });

  it('takes the marks away only when clicked, and the screen is then clean', () => {
    new MarkSession(look, null).push('!circle 3 "Eleanor"\n');
    const sheet = screenInk.getSnapshot().sheet;
    screenInk.vanish();
    expect(screenInk.getSnapshot()).toMatchObject({ vanishing: true, sheet });
    expect(screenInk.getSnapshot().marks).toHaveLength(1); // still there while they smudge away
    screenInk.vanished();
    expect(screenInk.getSnapshot()).toMatchObject({ vanishing: false, sheet: sheet + 1, marks: [], button: null });
  });

  it('a mark that arrives while the others vanish waits, then starts the clean screen', () => {
    new MarkSession(look, null).push('!circle 3 "Eleanor"\n');
    screenInk.vanish();
    new MarkSession(look, null).push('!underline 1 "rain"\n');
    expect(screenInk.getSnapshot().marks.map((m) => m.kind)).toEqual(['circle']);
    screenInk.vanished();
    expect(screenInk.getSnapshot().marks.map((m) => m.kind)).toEqual(['underline']);
    expect(screenInk.getSnapshot().button).not.toBeNull();
  });

  it('keeps the marks of one monitor at a time: another monitor\'s marks start a clean sheet there', () => {
    const main = { ...look, screenKey: '0,0,1920x1080' };
    const side = { ...look, screenKey: '-1920,0,1920x1080' };
    new MarkSession(main, null).push('!circle 3 "Eleanor"\n');
    new MarkSession(main, null).push('!underline 1 "rain"\n');
    const sheet = screenInk.getSnapshot().sheet;
    expect(screenInk.getSnapshot()).toMatchObject({ screenKey: '0,0,1920x1080', sheet });
    expect(screenInk.getSnapshot().marks).toHaveLength(2); // the second answer's mark joins the first on the same monitor
    new MarkSession(side, null).push('!circle 3 "Eleanor"\n');
    expect(screenInk.getSnapshot()).toMatchObject({ screenKey: '-1920,0,1920x1080', sheet: sheet + 1 });
    expect(screenInk.getSnapshot().marks.map((m) => m.kind)).toEqual(['circle']);
  });

  it('a mark waiting out the vanish keeps the monitor it was made on', () => {
    new MarkSession({ ...look, screenKey: '0,0,1920x1080' }, null).push('!circle 3 "Eleanor"\n');
    screenInk.vanish();
    new MarkSession({ ...look, screenKey: '-1920,0,1920x1080' }, null).push('!underline 1 "rain"\n');
    screenInk.vanished();
    expect(screenInk.getSnapshot()).toMatchObject({ screenKey: '-1920,0,1920x1080' });
    expect(screenInk.getSnapshot().marks.map((m) => m.kind)).toEqual(['underline']);
  });
});

describe('words written on the screen (owner, 2026-11-14: "I wanted to write" on the screen)', () => {
  const look = { image: 'data:', words: NOVEL, listing: listScreenText(NOVEL), shown: { x: 0, y: 0, w: 1920, h: 1080 }, screen: { w: 1920, h: 1080 } };
  beforeEach(wipe);

  it('reads a write line, keeping quotes inside the words', () => {
    expect(parseMarkLine('!write "She said \u201chello\u201d and left."')).toEqual({ kind: 'write', line: null, target: 'She said \u201chello\u201d and left.', area: false, note: null });
    expect(parseMarkLine('!write 8 "Due on Friday"')).toMatchObject({ kind: 'write', line: 8, target: 'Due on Friday' });
    expect(parseMarkLine('!write ""')).toBeNull();
  });

  it('writes a long sentence in blank space: wrapped, large, on no word of the page and clear of the island', () => {
    const sentence = 'The best way to predict the future is to create it, one small honest step after another, every single day.';
    new MarkSession(look, null).push(`!write "${sentence}"\n\nDone.`);
    const [mark] = screenInk.getSnapshot().marks;
    expect(mark.kind).toBe('write');
    const words = mark.shapes[0] as { kind: string; lines: { text: string }[]; px: number };
    expect(words.kind).toBe('words');
    expect(words.lines.map((l) => l.text).join(' ')).toBe(sentence);
    expect(words.lines.length).toBeGreaterThan(1);
    expect(words.px).toBe(34);
    const b = mark.bounds;
    for (const w of NOVEL) expect(b.x >= w.x + w.w || b.x + b.w <= w.x || b.y >= w.y + w.h || b.y + b.h <= w.y, w.text).toBe(true);
    expect(b.y >= 70 || b.x + b.w <= 960 - 340 || b.x >= 960 + 340).toBe(true);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.w).toBeLessThanOrEqual(1920);
  });

  it('writes next to the line the model named', () => {
    new MarkSession(look, null).push('!write 4 "see chapter 2"\n');
    const b = screenInk.getSnapshot().marks[0].bounds;
    const line4 = NOVEL.filter((w) => w.line === 4);
    const bottom = Math.max(...line4.map((w) => w.y + w.h));
    expect(Math.abs(b.y - bottom)).toBeLessThan(160);
  });
});

describe('a question about the screen that does not say so', () => {
  const PAPER = page(['3.1 Encoder and Decoder Stacks', 'Encoder: The encoder is composed of a stack of N = 6 identical layers.', 'Decoder: The decoder is also composed of a stack of N = 6 identical layers.']);
  it('is about the screen when the words it is about are on it', () => {
    const { questionOnScreen } = lookModule;
    expect(questionOnScreen('what are encoder and decoder stacks', PAPER)).toBe(true);
    expect(questionOnScreen('What is an encoder stack?', PAPER)).toBe(true);
  });
  it('is not when they are not, or when it says too little', () => {
    const { questionOnScreen } = lookModule;
    expect(questionOnScreen('what is the capital of france?', PAPER)).toBe(false);
    expect(questionOnScreen('how are you?', PAPER)).toBe(false);
    expect(questionOnScreen('what is a stack?', PAPER)).toBe(false); // one short word is too little to go on
    expect(questionOnScreen('explain identical twins and their genetics', PAPER)).toBe(false);
  });
});
