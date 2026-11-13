/**
 * What each mark looks like on the screen, in page pixels: the SlipPad's own pen strokes (its hand-drawn rings,
 * boxes and lines from drawing-engine/hand.ts, its colours, its handwriting and its paper behind labels),
 * placed around the exact spans of the words (locate.ts) or the box of a thing without words.
 *
 * A note goes where it covers the least of the screen's other words and the other marks: beside the mark,
 * above or below it, or out in the page's margin with a thin leader line, as the SlipPad's labels do.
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

export type InkShape = InkStroke | InkNote;

export interface InkMark {
  id: string;
  kind: MarkKind;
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
  /** What earlier marks cover (a note avoids them too). */
  taken: Box[];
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
function strokes(kind: MarkKind, target: MarkTarget, id: string, ctx: PlaceContext, note: string | null): { shapes: InkStroke[]; covers: Box; arrowTail?: [number, number] } {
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

/** The note's box and baseline at each candidate place, and what it would cover there. */
function placeNote(text: string, covers: Box, marked: Box, ctx: PlaceContext, id: string, tail?: [number, number]): InkShape[] {
  const tw = textWidth(text, NOTE_PX, true);
  const ph = Math.round(NOTE_PX * 1.25);
  const pw = tw + 10;
  const paperAt = (left: number, top: number): Box => ({ x: left, y: top, w: pw, h: ph });
  const cy = covers.y + covers.h / 2;

  const candidates: { paper: Box; leader?: [number, number][]; cost: number }[] = [];
  if (tail) {
    // An arrow's note sits at its tail, on the side away from the target.
    const left = tail[0] < covers.x ? tail[0] - pw - 2 : tail[0] > covers.x + covers.w ? tail[0] + 2 : tail[0] - pw / 2;
    candidates.push({ paper: paperAt(left, tail[1] - ph / 2), cost: 0 });
  } else {
    candidates.push({ paper: paperAt(covers.x + covers.w + 6, cy - ph / 2), cost: 0 });
    candidates.push({ paper: paperAt(covers.x - 6 - pw, cy - ph / 2), cost: 15 });
    candidates.push({ paper: paperAt(covers.x + covers.w / 2 - pw / 2, covers.y - 4 - ph), cost: 10 });
    candidates.push({ paper: paperAt(covers.x + covers.w / 2 - pw / 2, covers.y + covers.h + 4), cost: 10 });
    // Out in the margin beside the text, level with the mark, joined to it by a leader line that runs in the gap
    // under the marked line, so it never strikes through words on the way.
    const column = ctx.words.filter((w) => Math.abs(w.y + w.h / 2 - cy) < 140 && w.x < marked.x + marked.w + 500 && w.x + w.w > marked.x - 500);
    if (column.length) {
      const textRight = Math.max(...column.map((w) => w.x + w.w));
      const textLeft = Math.min(...column.map((w) => w.x));
      const gap = gapBelow(marked, ctx);
      candidates.push({ paper: paperAt(textRight + 18, cy - ph / 2), leader: [[marked.x + marked.w + 2, gap], [textRight + 10, gap], [textRight + 16, cy]], cost: 60 });
      candidates.push({ paper: paperAt(textLeft - 18 - pw, cy - ph / 2), leader: [[marked.x - 2, gap], [textLeft - 10, gap], [textLeft - 16, cy]], cost: 70 });
    }
  }
  for (const c of candidates) {
    const p = c.paper;
    if (p.x < 4 || p.y < 4 || p.x + p.w > ctx.screen.w - 4 || p.y + p.h > ctx.screen.h - 4) c.cost += 1e6;
    for (const word of ctx.words) c.cost += overlap(p, word);
    for (const box of ctx.taken) c.cost += overlap(p, box) * 3;
    if (c.leader) {
      const [[x0, y], [x1]] = c.leader;
      const run: Box = { x: Math.min(x0, x1), y: y - 1, w: Math.abs(x1 - x0), h: 2 };
      for (const word of ctx.words) c.cost += overlap(run, word) * 20;
      for (const box of ctx.taken) c.cost += overlap(run, box) * 3;
    }
  }
  const best = candidates.reduce((a, b) => (b.cost < a.cost ? b : a));
  const shapes: InkShape[] = [];
  if (best.leader) {
    shapes.push({ kind: 'stroke', id: `${id}-leader`, d: best.leader.map(([x, y], i) => `${i ? 'L' : 'M'} ${r1(x)} ${r1(y)}`).join(' '), color: LEADER, width: 1.2, leader: true });
  }
  const p = best.paper;
  shapes.push({ kind: 'note', id: `${id}-note`, x: r1(p.x + 5), y: r1(p.y + ph * 0.76), text, px: NOTE_PX, paper: p });
  return shapes;
}

/** Halfway down the gap between the marked words and the line under them. */
function gapBelow(marked: Box, ctx: PlaceContext): number {
  const bottom = marked.y + marked.h;
  const under = ctx.words.filter((w) => w.y >= bottom - 1 && w.y < bottom + 40 && w.x < marked.x + marked.w + 600 && w.x + w.w > marked.x - 600);
  const next = under.length ? Math.min(...under.map((w) => w.y)) : bottom + 10;
  return bottom + Math.max(2, (next - bottom) / 2);
}

/** Everything one mark draws, with what it covers added to `ctx.taken` for the marks after it. */
export function placeMark(id: string, kind: MarkKind, target: MarkTarget, note: string | null, ctx: PlaceContext): InkMark {
  const { shapes, covers, arrowTail } = strokes(kind, target, id, ctx, note);
  const marked = boundsOf('spans' in target ? [...target.spans] : [target.box]);
  const all: InkShape[] = [...shapes];
  let bounds = covers;
  if (note) {
    const noteShapes = placeNote(note, covers, marked, ctx, id, arrowTail);
    all.push(...noteShapes);
    const paper = noteShapes.find((s): s is InkNote => s.kind === 'note')!.paper;
    bounds = boundsOf([covers, paper]);
    ctx.taken.push(paper);
  }
  ctx.taken.push(covers);
  return { id, kind, shapes: all, bounds };
}
