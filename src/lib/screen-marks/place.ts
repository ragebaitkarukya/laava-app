/**
 * What each mark looks like on the screen, in page pixels: the SlipPad's own pen strokes (its hand-drawn rings,
 * boxes and lines from drawing-engine/hand.ts, its colours, its handwriting and its paper behind labels),
 * placed around the exact spans of the words (locate.ts) or the box of a thing without words.
 *
 * A note goes where it covers the least of the screen's other words and the other marks: beside the mark,
 * above or below it, or out in the page's margin with a thin leader line, as the SlipPad's labels do. The notes of
 * an answer are placed together once all its marks are known (placeNotes), so none ends up beside another mark.
 */

import { SLIPPAD_CONFIG } from '../drawing-engine/config';
import { handEllipse, handPathD, handRoundedRect, toPathD } from '../drawing-engine/hand';
import { textWidth } from '../diagram/text';
import type { MarkKind } from './marks';
import { boundsOf, type ScreenWord, type Span } from './locate';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  /** A spot on the thing itself, when the pointing model gave one (an arched vessel's box has nothing in its middle). */
  point?: [number, number];
}

export interface InkStroke {
  kind: 'stroke';
  id: string;
  d: string;
  color: string;
  width: number;
  /** A highlighter's see-through ink. */
  opacity?: number;
  cap?: 'round' | 'butt';
  arrow?: boolean;
  /** The SlipPad's leader lines: thin, grey, dashed. */
  leader?: boolean;
}

export interface InkNote {
  kind: 'note';
  id: string;
  /** Where the text starts, on its baseline. */
  x: number;
  y: number;
  text: string;
  px: number;
  /** The paper behind the text. */
  paper: Box;
}

/** Words written by hand on the screen (a `write` mark): one text per line, written letter by letter by the pen. */
export interface InkWords {
  kind: 'words';
  id: string;
  /** Each line's start, on its baseline, and its words. */
  lines: { x: number; y: number; text: string }[];
  px: number;
  color: string;
}

export type InkShape = InkStroke | InkNote | InkWords;

export interface InkMark {
  id: string;
  /** What kind of mark; 'note' for a note placed after the marks (see placeNotes), drawn as a group of its own. */
  kind: MarkKind | 'note';
  /** A note's mark. */
  for?: string;
  /** Drawn in this order, each with the SlipPad's pen. */
  shapes: InkShape[];
  /** Everything the mark covers, note included. */
  bounds: Box;
}

/** What a mark is drawn round: spans of words, or the box of something without words. */
export type MarkTarget = { spans: readonly Span[] } | { box: Box };

export interface PlaceContext {
  /** Every word on the screen (a note avoids covering them). */
  words: readonly ScreenWord[];
  /** What earlier marks and notes cover (a note avoids them too). */
  taken: Box[];
  /** Each mark: what its strokes cover, and what it marked (a note must not read as another mark's). */
  marks?: { covers: Box; marked: Box }[];
  screen: { w: number; h: number };
}

const PALETTE = SLIPPAD_CONFIG.palette;
/** The SlipPad's emphasis width: on a screen, at full size, its pen reads clearly over any page. */
const PEN = 2.5;
const NOTE_PX = 18;
const LEADER = '#94A3B8';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const r1 = (v: number) => Math.round(v * 10) / 10;
const grow = (b: Box, by: number): Box => ({ x: b.x - by, y: b.y - by, w: b.w + by * 2, h: b.h + by * 2 });

function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** A ring round one line's span, a little larger than the letters, like a pen loop round a word. */
function ring(span: Box, id: string): string {
  const padX = clamp(span.h * 0.35 + 4, 6, 16);
  const padY = clamp(span.h * 0.45, 5, 14);
  return toPathD(handEllipse(span.x + span.w / 2, span.y + span.h / 2, span.w / 2 + padX, span.h / 2 + padY, id, 0.03));
}

/** A straight line drawn by hand (its ends exact, a pixel of waver between). */
function line(from: [number, number], to: [number, number], id: string): string {
  const d = `M ${r1(from[0])} ${r1(from[1])} L ${r1(to[0])} ${r1(to[1])}`;
  return handPathD(d, id) ?? d;
}

/** The strokes of a mark, before any note. */
function strokes(kind: Exclude<MarkKind, 'write' | 'label'>, target: MarkTarget, id: string, ctx: PlaceContext, note: string | null): { shapes: InkStroke[]; covers: Box; arrowTail?: [number, number] } {
  const spans: Box[] = 'spans' in target ? [...target.spans] : [target.box];
  const all = boundsOf(spans);
  const stroke = (d: string, n: number, extra: Partial<InkStroke> = {}): InkStroke => ({ kind: 'stroke', id: `${id}-${n}`, d, color: PALETTE.primary, width: PEN, ...extra });

  switch (kind) {
    case 'circle': {
      // Something without words, or words on several lines that belong together, gets one loop; each line of a
      // long quote gets its own.
      const loops = 'box' in target || spans.length === 1 ? [all] : spans;
      const shapes = loops.map((s, n) => stroke(ring(s, `${id}-${n}`), n));
      return { shapes, covers: grow(all, 14) };
    }
    case 'underline': {
      const shapes = spans.map((s, n) => {
        const y = s.y + s.h + clamp(s.h * 0.22 + 1, 3, 6);
        return stroke(line([s.x - 2, y], [s.x + s.w + 2, y], `${id}-${n}`), n);
      });
      return { shapes, covers: { ...all, h: all.h + 8 } };
    }
    case 'highlight': {
      const shapes = spans.map((s, n) => {
        const y = s.y + s.h / 2;
        return stroke(line([s.x - 3, y], [s.x + s.w + 3, y], `${id}-${n}`), n, { width: s.h + 6, opacity: 0.24, cap: 'butt' });
      });
      return { shapes, covers: grow(all, 3) };
    }
    case 'box': {
      const b = grow(all, 'box' in target ? 3 : 5);
      return { shapes: [stroke(toPathD(handRoundedRect(b.x, b.y, b.w, b.h, 6, id)), 0)], covers: grow(b, 3) };
    }
    case 'arrow': {
      const { from, to } = arrowPath(all, ctx, note);
      const bend = 0.18;
      const mx = (from[0] + to[0]) / 2 - (to[1] - from[1]) * bend;
      const my = (from[1] + to[1]) / 2 + (to[0] - from[0]) * bend;
      const d = `M ${r1(from[0])} ${r1(from[1])} Q ${r1(mx)} ${r1(my)} ${r1(to[0])} ${r1(to[1])}`;
      const covers = boundsOf([all, { x: Math.min(from[0], to[0]), y: Math.min(from[1], to[1]), w: Math.abs(to[0] - from[0]), h: Math.abs(to[1] - from[1]) }]);
      return { shapes: [stroke(d, 0, { arrow: true })], covers: grow(covers, 6), arrowTail: from };
    }
  }
}

/** Where an arrow comes from: the free side of the target, about 80 px out; it stops just short of it. */
function arrowPath(target: Box, ctx: PlaceContext, note: string | null): { from: [number, number]; to: [number, number] } {
  const cx = target.x + target.w / 2;
  const cy = target.y + target.h / 2;
  const reach = 80;
  const noteW = note ? textWidth(note, NOTE_PX, true) + 12 : 0;
  // Directions to come from, nicest first: from the lower left and right, then the sides, then above.
  const options: [number, number][] = [[-1, 1], [1, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [0, 1], [0, -1]];
  let best = { from: [cx, cy] as [number, number], to: [cx, cy] as [number, number], cost: Infinity };
  for (const [rank, [dx, dy]] of options.entries()) {
    const len = Math.hypot(dx, dy);
    const ux = dx / len;
    const uy = dy / len;
    // The point on the edge of the target (grown a little) facing this direction.
    const edgeX = cx + ux * (target.w / 2 + 6);
    const edgeY = cy + uy * (target.h / 2 + 6);
    const from: [number, number] = [edgeX + ux * reach, edgeY + uy * reach];
    const to: [number, number] = [edgeX, edgeY];
    const tail: Box = { x: dx < 0 ? from[0] - noteW : dx > 0 ? from[0] : from[0] - noteW / 2, y: from[1] - 14, w: Math.max(noteW, 10), h: 28 };
    let cost = rank * 40;
    if (tail.x < 4 || tail.y < 4 || tail.x + tail.w > ctx.screen.w - 4 || tail.y + tail.h > ctx.screen.h - 4) cost += 1e6;
    for (const word of ctx.words) cost += overlap(tail, word);
    for (const box of ctx.taken) cost += overlap(tail, box) * 3;
    if (cost < best.cost) best = { from, to, cost };
  }
  return best;
}

/** A note still to be placed. Notes are placed once every mark of an answer is known, so each keeps clear of all. */
export interface PendingNote {
  /** The mark it belongs to. */
  id: string;
  text: string;
  /** What the mark's strokes cover. */
  covers: Box;
  /** What was marked (the words, or the thing). */
  marked: Box;
}

interface Candidate {
  paper: Box;
  leader?: [number, number][];
  /** What this place costs on its own: how far it is from the best kind of place, and the words it covers. */
  cost: number;
}

const NOTE_H = Math.round(NOTE_PX * 1.25);
const noteWidth = (text: string) => textWidth(text, NOTE_PX, true) + 10;
const offScreen = (p: Box, ctx: PlaceContext) => p.x < 4 || p.y < 4 || p.x + p.w > ctx.screen.w - 4 || p.y + p.h > ctx.screen.h - 4;
/** The stretch of a leader line that runs along the gap under the marked line. */
const runOf = (leader: [number, number][]): Box => ({ x: Math.min(leader[0][0], leader[1][0]), y: leader[0][1] - 1, w: Math.abs(leader[1][0] - leader[0][0]), h: 2 });

/** Every place a note could go: beside the mark, above or below it, or out in either margin with a leader line. */
function noteCandidates(n: PendingNote, ctx: PlaceContext): Candidate[] {
  const { covers, marked } = n;
  const pw = noteWidth(n.text);
  const ph = NOTE_H;
  const paperAt = (left: number, top: number): Box => ({ x: left, y: top, w: pw, h: ph });
  const cy = covers.y + covers.h / 2;
  const out: Candidate[] = [
    { paper: paperAt(covers.x + covers.w + 6, cy - ph / 2), cost: 0 },
    { paper: paperAt(covers.x - 6 - pw, cy - ph / 2), cost: 15 },
  ];
  // Above and below, centred, or moved half a note aside to make room for a neighbour's.
  for (const shift of [0, -0.5, 0.5]) {
    const left = covers.x + covers.w / 2 - pw / 2 + shift * pw;
    out.push({ paper: paperAt(left, covers.y - 4 - ph), cost: 10 + Math.abs(shift) * 20 });
    out.push({ paper: paperAt(left, covers.y + covers.h + 4), cost: 10 + Math.abs(shift) * 20 });
  }
  // Out in the margin beside the text, level with the mark (or a row above or below it, when two notes want the
  // same row), joined to the mark by a leader line that runs in the gap under the marked line, so it never strikes
  // through words on the way.
  const column = ctx.words.filter((w) => Math.abs(w.y + w.h / 2 - cy) < 140 && w.x < marked.x + marked.w + 500 && w.x + w.w > marked.x - 500);
  if (column.length) {
    const textRight = Math.max(...column.map((w) => w.x + w.w));
    const textLeft = Math.min(...column.map((w) => w.x));
    // The leader runs in the gap under the marked line, or over it when the gap under it is taken.
    for (const [gap, extra] of [[gapBelow(marked, ctx), 0], [gapAbove(marked, ctx), 5]] as const) {
      for (const row of [0, -1, 1]) {
        const y = cy + row * (ph + 4);
        out.push({ paper: paperAt(textRight + 18, y - ph / 2), leader: [[marked.x + marked.w + 2, gap], [textRight + 10, gap], [textRight + 16, y]], cost: 60 + extra + Math.abs(row) * 25 });
        out.push({ paper: paperAt(textLeft - 18 - pw, y - ph / 2), leader: [[marked.x - 2, gap], [textLeft - 10, gap], [textLeft - 16, y]], cost: 70 + extra + Math.abs(row) * 25 });
      }
    }
  }
  for (const c of out) {
    if (offScreen(c.paper, ctx)) c.cost += 1e6;
    for (const word of ctx.words) c.cost += overlap(c.paper, word);
    if (c.leader) for (const word of ctx.words) c.cost += overlap(runOf(c.leader), word) * 20;
  }
  return out;
}

/** Horizontal distance between two boxes (0 when they overlap across). */
const apart = (a: Box, b: Box) => Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0);

/**
 * What a place costs among the other marks and the notes already placed. A note must read as its own mark's: one
 * level with another mark that is nearer to it than its own (the meaning of "melancholy" out in the margin right
 * beside a ringed "disposition", seen on the owner's screen, 2026-11-14) is all but ruled out, and so is a leader
 * line that runs under another mark.
 */
function costAmong(c: Candidate, own: PendingNote, ctx: PlaceContext): number {
  let cost = c.cost;
  for (const box of ctx.taken) if (box !== own.covers) cost += overlap(c.paper, box) * 3;
  const others = (ctx.marks ?? []).filter((m) => m.covers !== own.covers);
  // A ring reaches about 8 px past its words: a leader through that is a leader through the ring.
  if (c.leader) for (const m of others) cost += overlap(runOf(c.leader), grow(m.marked, 8)) * 20;
  const p = c.paper;
  // Level with another mark's words (not merely its ring's edge), and nearer to them than to its own.
  for (const m of others) {
    const level = m.marked.y < p.y + p.h - 2 && m.marked.y + m.marked.h > p.y + 2;
    if (level && apart(p, m.marked) < apart(p, own.marked)) cost += 5000;
  }
  return cost;
}

/** One note's own group: its leader line (if any) and the note on its paper. */
function noteMark(n: PendingNote, c: Candidate): InkMark {
  const shapes: InkShape[] = [];
  if (c.leader) shapes.push({ kind: 'stroke', id: `${n.id}-leader`, d: c.leader.map(([x, y], i) => `${i ? 'L' : 'M'} ${r1(x)} ${r1(y)}`).join(' '), color: LEADER, width: 1.2, leader: true });
  const p = c.paper;
  shapes.push({ kind: 'note', id: `${n.id}-note`, x: r1(p.x + 5), y: r1(p.y + NOTE_H * 0.76), text: n.text, px: NOTE_PX, paper: p });
  const parts: Box[] = [p];
  if (c.leader) {
    const xs = c.leader.map(([x]) => x);
    const ys = c.leader.map(([, y]) => y);
    parts.push({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
  }
  return { id: `${n.id}-note`, kind: 'note', for: n.id, shapes, bounds: boundsOf(parts) };
}

/**
 * Places the notes of an answer's marks together, once the marks are all known: the note with the fewest good places
 * goes first, each where it costs least among everything placed before it. Returned in the marks' order, so the pen
 * writes them in reading order.
 */
export function placeNotes(pending: readonly PendingNote[], ctx: PlaceContext): InkMark[] {
  const options = pending.map((n) => ({ n, candidates: noteCandidates(n, ctx) }));
  const freedom = (o: (typeof options)[number]) => o.candidates.filter((c) => costAmong(c, o.n, ctx) < 200).length;
  const order = options.map((o) => ({ o, free: freedom(o) })).sort((a, b) => a.free - b.free).map(({ o }) => o);
  const placed = new Map<string, InkMark>();
  for (const { n, candidates } of order) {
    const best = candidates.map((c) => ({ c, cost: costAmong(c, n, ctx) })).reduce((a, b) => (b.cost < a.cost ? b : a)).c;
    ctx.taken.push(best.paper);
    placed.set(n.id, noteMark(n, best));
  }
  return pending.map((n) => placed.get(n.id)!);
}

/** An arrow's note: at its tail, on the side away from what it points at (the arrow came from the free side). */
function tailNote(id: string, text: string, covers: Box, tail: [number, number], ctx: PlaceContext): InkShape {
  const pw = noteWidth(text);
  const left = tail[0] < covers.x ? tail[0] - pw - 2 : tail[0] > covers.x + covers.w ? tail[0] + 2 : tail[0] - pw / 2;
  const top = tail[1] - NOTE_H / 2;
  const paper = { x: clamp(left, 4, ctx.screen.w - 4 - pw), y: clamp(top, 4, ctx.screen.h - 4 - NOTE_H), w: pw, h: NOTE_H };
  return { kind: 'note', id: `${id}-note`, x: r1(paper.x + 5), y: r1(paper.y + NOTE_H * 0.76), text, px: NOTE_PX, paper };
}

/** Halfway up the gap between the marked words and the line over them. */
function gapAbove(marked: Box, ctx: PlaceContext): number {
  const over = ctx.words.filter((w) => w.y + w.h <= marked.y + 1 && w.y + w.h > marked.y - 40 && w.x < marked.x + marked.w + 600 && w.x + w.w > marked.x - 600);
  const prev = over.length ? Math.max(...over.map((w) => w.y + w.h)) : marked.y - 10;
  return marked.y - Math.max(2, (marked.y - prev) / 2);
}

/** Halfway down the gap between the marked words and the line under them. */
function gapBelow(marked: Box, ctx: PlaceContext): number {
  const bottom = marked.y + marked.h;
  const under = ctx.words.filter((w) => w.y >= bottom - 1 && w.y < bottom + 40 && w.x < marked.x + marked.w + 600 && w.x + w.w > marked.x - 600);
  const next = under.length ? Math.min(...under.map((w) => w.y)) : bottom + 10;
  return bottom + Math.max(2, (next - bottom) / 2);
}

/**
 * A mark's strokes, placed at once (an arrow's note with them: it belongs at the arrow's tail), and its note, if it
 * has one, to be placed with the others by placeNotes. What the strokes cover is added to `ctx` for what comes after.
 */
export function placeStrokes(id: string, kind: Exclude<MarkKind, 'write' | 'label'>, target: MarkTarget, note: string | null, ctx: PlaceContext): { mark: InkMark; note: PendingNote | null } {
  const { shapes, covers, arrowTail } = strokes(kind, target, id, ctx, note);
  const marked = boundsOf('spans' in target ? [...target.spans] : [target.box]);
  const all: InkShape[] = [...shapes];
  let bounds = covers;
  if (note && arrowTail) {
    const shape = tailNote(id, note, covers, arrowTail, ctx);
    all.push(shape);
    if (shape.kind === 'note') {
      bounds = boundsOf([covers, shape.paper]);
      ctx.taken.push(shape.paper);
    }
  }
  ctx.taken.push(covers);
  (ctx.marks ??= []).push({ covers, marked });
  return { mark: { id, kind, shapes: all, bounds }, note: note && !arrowTail ? { id, text: note, covers, marked } : null };
}

/** One mark with its note placed straight away (when it is the only one, or the others are not known). */
export function placeMark(id: string, kind: Exclude<MarkKind, 'write' | 'label'>, target: MarkTarget, note: string | null, ctx: PlaceContext): InkMark {
  const { mark, note: pending } = placeStrokes(id, kind, target, note, ctx);
  if (!pending) return mark;
  const [placed] = placeNotes([pending], ctx);
  return { ...mark, shapes: [...mark.shapes, ...placed.shapes], bounds: boundsOf([mark.bounds, placed.bounds]) };
}

/** The Vanish button's size, in page pixels. */
/** Where a label's dot goes: the spot the pointing model gave on the part, when it lies within the part's box; else its middle. */
function onPart(part: Box): [number, number] {
  const p = part.point;
  const inside = p && p[0] >= part.x - 4 && p[0] <= part.x + part.w + 4 && p[1] >= part.y - 4 && p[1] <= part.y + part.h + 4;
  return inside ? p : [part.x + part.w / 2, part.y + part.h / 2];
}

/** A part of a picture to name: where the pointing model found it, and its name. */
export interface PendingLabel {
  id: string;
  text: string;
  part: Box;
}

/**
 * Labels on a picture, as a textbook labels one: a dot on each part and a line out to its name, the names in a
 * column on each side of the picture (a part left of the middle is named on the left), level with their parts as
 * far as they can be without one covering another. `picture` is the whole picture's box; without it, the parts'.
 */
export function placeLabels(labels: readonly PendingLabel[], picture: Box | null, ctx: PlaceContext): InkMark[] {
  if (!labels.length) return [];
  const frame = picture ?? grow(boundsOf(labels.map((l) => l.part)), 40);
  const middle = frame.x + frame.w / 2;
  const gap = 28;
  const out = new Map<string, InkMark>();
  for (const left of [true, false]) {
    const side = labels
      .map((l) => ({ l, dot: onPart(l.part), pw: noteWidth(l.text) }))
      .filter((s) => s.dot[0] < middle === left)
      .sort((a, b) => a.dot[1] - b.dot[1]);
    // Level with its part, below the one above it.
    const tops: number[] = [];
    let floor = -Infinity;
    for (const s of side) {
      const top = Math.max(s.dot[1] - NOTE_H / 2, floor);
      tops.push(top);
      floor = top + NOTE_H + 6;
    }
    // A column that runs off the bottom of the screen moves up as a whole.
    const over = side.length ? tops[side.length - 1] + NOTE_H - (ctx.screen.h - 4) : 0;
    if (over > 0) for (let i = 0; i < tops.length; i++) tops[i] = Math.max(4, tops[i] - over);
    side.forEach(({ l, dot, pw }, i) => {
      const x = clamp(left ? frame.x - gap - pw : frame.x + frame.w + gap, 4, ctx.screen.w - 4 - pw);
      const paper: Box = { x, y: tops[i], w: pw, h: NOTE_H };
      const end: [number, number] = [left ? paper.x + paper.w + 2 : paper.x - 2, paper.y + NOTE_H / 2];
      const shapes: InkShape[] = [
        { kind: 'stroke', id: `${l.id}-dot`, d: toPathD(handEllipse(dot[0], dot[1], 2.2, 2.2, `${l.id}-dot`, 0)), color: PALETTE.primary, width: 3.6 },
        { kind: 'stroke', id: `${l.id}-line`, d: line(dot, end, `${l.id}-line`), color: PALETTE.primary, width: 1.6 },
        { kind: 'note', id: `${l.id}-note`, x: r1(paper.x + 5), y: r1(paper.y + NOTE_H * 0.76), text: l.text, px: NOTE_PX, paper },
      ];
      const bounds = boundsOf([paper, { x: Math.min(dot[0], end[0]) - 4, y: Math.min(dot[1], end[1]) - 4, w: Math.abs(end[0] - dot[0]) + 8, h: Math.abs(end[1] - dot[1]) + 8 }]);
      ctx.taken.push(paper);
      out.set(l.id, { id: l.id, kind: 'label', shapes, bounds });
    });
  }
  return labels.map((l) => out.get(l.id)!);
}

export const VANISH_BUTTON = { w: 92, h: 32 };

/**
 * Where the Vanish button goes: in blank space beside the marks, covering no word, no mark and no note (owner,
 * 2026-11-14: "the button should not hide anything"), and clear of the island's bar at the top of the screen.
 * Nearest places first: to the right of the marks, to the left, below, above; then a little further out.
 */
export function placeVanishButton(marks: readonly InkMark[], words: readonly Box[], screen: { w: number; h: number }): Box {
  const all = boundsOf(marks.map((m) => m.bounds));
  const { w, h } = VANISH_BUTTON;
  const island: Box = { x: screen.w / 2 - 340, y: 0, w: 680, h: 64 };
  const candidates: Box[] = [];
  for (const d of [14, 54, 134]) {
    candidates.push(
      { x: all.x + all.w + d, y: all.y, w, h },
      { x: all.x + all.w + d, y: all.y + all.h - h, w, h },
      { x: all.x - d - w, y: all.y, w, h },
      { x: all.x - d - w, y: all.y + all.h - h, w, h },
      { x: all.x + all.w - w, y: all.y + all.h + d, w, h },
      { x: all.x, y: all.y + all.h + d, w, h },
      { x: all.x + all.w - w, y: all.y - d - h, w, h },
      { x: all.x, y: all.y - d - h, w, h }
    );
  }
  const cost = (b: Box, rank: number) => {
    let c = rank * 3;
    if (b.x < 8 || b.y < 8 || b.x + b.w > screen.w - 8 || b.y + b.h > screen.h - 8) c += 1e9;
    const room = grow(b, 6);
    for (const word of words) c += overlap(room, word) * 4;
    for (const mark of marks) c += overlap(room, mark.bounds) * 12;
    c += overlap(room, island) * 12;
    return c;
  };
  return candidates.map((b, rank) => ({ b, c: cost(b, rank) })).reduce((a, z) => (z.c < a.c ? z : a)).b;
}

/** Words written on the screen: the SlipPad's handwriting, large and bold, in the pen's blue. */
const WRITE_SIZES = [34, 28, 23];
const WRITE_LEADING = 1.3;

/** The words broken into lines no wider than `width` at `px` (a word longer than that keeps a line to itself). */
function wrapWords(text: string, px: number, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && textWidth(next, px, true) > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Words written by hand on the screen (owner, 2026-11-14), in blank space: the place, size and line breaks that
 * cover the fewest of the screen's words and marks, clear of the island, as large as fits (34, 28 or 23 px).
 * With `near` (the line the model named), next to that line: under it, or beside it; otherwise near the middle of
 * the screen.
 */
export function placeWords(id: string, text: string, near: Box | null, ctx: PlaceContext): InkMark {
  const { w: sw, h: sh } = ctx.screen;
  const island: Box = { x: sw / 2 - 340, y: 0, w: 680, h: 70 };
  const wanted = near ? { x: near.x + near.w / 2, y: near.y + near.h + 40 } : { x: sw / 2, y: sh * 0.42 };
  let best: { cost: number; box: Box; lines: string[]; px: number } | null = null;
  for (const [rank, px] of WRITE_SIZES.entries()) {
    const lines = wrapWords(text, px, Math.min(760, sw * 0.46));
    const w = Math.max(...lines.map((l) => textWidth(l, px, true))) + 8;
    const h = lines.length * px * WRITE_LEADING + 6;
    for (let y = 24; y + h <= sh - 24; y += 24) {
      for (let x = 24; x + w <= sw - 24; x += 24) {
        const box = { x, y, w, h };
        const room = grow(box, 10);
        let cost = rank * 4000 + Math.hypot(x + w / 2 - wanted.x, y + h / 2 - wanted.y) * 0.6;
        cost += overlap(room, island) * 50;
        for (const word of ctx.words) cost += overlap(room, word) * 6;
        for (const taken of ctx.taken) cost += overlap(room, taken) * 12;
        if (!best || cost < best.cost) best = { cost, box, lines, px };
      }
    }
  }
  if (!best) {
    // A screen too small for even the smallest size: from the top left, as it comes.
    const lines = wrapWords(text, WRITE_SIZES[2], sw - 48);
    best = { cost: 0, box: { x: 24, y: 24, w: sw - 48, h: lines.length * WRITE_SIZES[2] * WRITE_LEADING }, lines, px: WRITE_SIZES[2] };
  }
  const { box, lines, px } = best;
  const shape: InkWords = {
    kind: 'words',
    id: `${id}-words`,
    lines: lines.map((line, i) => ({ x: r1(box.x + 4), y: r1(box.y + px * 0.95 + i * px * WRITE_LEADING), text: line })),
    px,
    color: PALETTE.primary,
  };
  ctx.taken.push(box);
  return { id, kind: 'write', shapes: [shape], bounds: box };
}
