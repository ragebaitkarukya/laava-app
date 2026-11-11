/**
 * Drawings: a picture of a real thing (a nephron, a pair of guard cells, a
 * heart, an engine) that the model draws itself, part by part, on a canvas of
 * its own: outlines as curves, tubes along a centre line, circles, lines and
 * dots. Nothing here knows what any subject looks like. The app's share is to
 * keep what the model drew exactly as drawn, turn tubes into two walls, and
 * set each label in a column beside the picture with a leader to its part,
 * the way a textbook figure is labelled. Parts are drawn one at a time, as
 * the model writes them, so the picture grows while it is being thought of.
 *
 * (Before this, structures were assembled from a fixed set of ready-made
 * shapes inside an oval, and the neuron and the heart were stored drawings:
 * every subject outside that set came out as ovals in an oval.)
 */

import { z } from 'zod';
import type { DrawingPart } from '../spec';
import type { Role } from '../../drawing-engine/protocol';
import { ROLE, INK, CONTENT_AREA, polyline, type Pt, type Seg, type Shape } from '../sketch';
import { formatScience, wrap, lineHeight } from '../text';

const num = z.number().finite();
/** One thing the model drew. Exactly one of d / tube / circle / ellipse / line / dots says what it is. */
const DrawnShape = z.object({
  d: z.string().max(2400).optional(),
  tube: z.string().max(1600).optional(),
  /** tube: its width. */
  w: num.optional(),
  circle: z.tuple([num, num, num]).optional(),
  /** [cx, cy, rx, ry] and optionally the angle it is turned by, in degrees. */
  ellipse: z.array(num).min(4).max(5).optional(),
  line: z.tuple([num, num, num, num]).optional(),
  dots: z.array(z.tuple([num, num])).max(60).optional(),
  /** dots: their radius. */
  r: num.optional(),
  fill: z.boolean().optional(),
  dashed: z.boolean().optional(),
  thick: z.boolean().optional(),
  arrow: z.boolean().optional(),
});
type DrawnShape = z.infer<typeof DrawnShape>;

/** How many numbers each path command takes. */
const ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/**
 * SVG path data as absolute segments. Relative commands, H/V and the smooth
 * forms (S, T) are worked out; an arc becomes a straight piece to its end
 * (the model is asked for curves, not arcs). Anything unreadable ends the
 * path there: a part drawn so far is kept.
 */
export function parsePath(d: string): Seg[] {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
  const segs: Seg[] = [];
  let i = 0;
  let cmd = '';
  let cur: Pt = [0, 0];
  let start: Pt = [0, 0];
  let lastCtrl: Pt | null = null;
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
    else if (cmd === 'M') cmd = 'L'; // further pairs after a move are lines
    else if (cmd === 'm') cmd = 'l';
    const upper = cmd.toUpperCase();
    const arity = ARITY[upper];
    if (arity === undefined) break;
    const n = tokens.slice(i, i + arity).map(Number);
    if (n.length < arity || n.some((v) => !Number.isFinite(v))) break;
    i += arity;
    const rel = cmd !== upper;
    const at = (x: number, y: number): Pt => (rel ? [cur[0] + x, cur[1] + y] : [x, y]);
    let ctrl: Pt | null = null;
    switch (upper) {
      case 'M':
        cur = start = at(n[0], n[1]);
        segs.push({ c: 'M', p: cur });
        break;
      case 'L':
      case 'A': {
        const [x, y] = upper === 'A' ? [n[5], n[6]] : n;
        cur = at(x, y);
        segs.push({ c: 'L', p: cur });
        break;
      }
      case 'H':
        cur = [rel ? cur[0] + n[0] : n[0], cur[1]];
        segs.push({ c: 'L', p: cur });
        break;
      case 'V':
        cur = [cur[0], rel ? cur[1] + n[0] : n[0]];
        segs.push({ c: 'L', p: cur });
        break;
      case 'C':
      case 'S': {
        const c1: Pt = upper === 'C' ? at(n[0], n[1]) : lastCtrl ? [2 * cur[0] - lastCtrl[0], 2 * cur[1] - lastCtrl[1]] : cur;
        const o = upper === 'C' ? 2 : 0;
        const c2 = at(n[o], n[o + 1]);
        const p = at(n[o + 2], n[o + 3]);
        segs.push({ c: 'C', c1, c2, p });
        ctrl = c2;
        cur = p;
        break;
      }
      case 'Q':
      case 'T': {
        const q: Pt = upper === 'Q' ? at(n[0], n[1]) : lastCtrl ? [2 * cur[0] - lastCtrl[0], 2 * cur[1] - lastCtrl[1]] : cur;
        const p = upper === 'Q' ? at(n[2], n[3]) : at(n[0], n[1]);
        segs.push({ c: 'Q', ctrl: q, p });
        ctrl = q;
        cur = p;
        break;
      }
      case 'Z':
        segs.push({ c: 'Z' });
        cur = start;
        break;
    }
    lastCtrl = ctrl;
    if (upper === 'Z' && i < tokens.length && !/[a-zA-Z]/.test(tokens[i])) break; // numbers after a close mean nothing
  }
  return segs[0]?.c === 'M' ? segs : [];
}

/** Points along a path, curves sampled finely enough to offset or measure. */
export function flatten(segs: Seg[], perCurve = 14): Pt[] {
  const pts: Pt[] = [];
  let cur: Pt = [0, 0];
  for (const g of segs) {
    if (g.c === 'Z') continue;
    const from = cur;
    cur = g.p;
    if (g.c !== 'Q' && g.c !== 'C') {
      pts.push(g.p);
      continue;
    }
    for (let s = 1; s <= perCurve; s++) {
      const t = s / perCurve;
      const u = 1 - t;
      pts.push(
        g.c === 'Q'
          ? [u * u * from[0] + 2 * u * t * g.ctrl[0] + t * t * g.p[0], u * u * from[1] + 2 * u * t * g.ctrl[1] + t * t * g.p[1]]
          : [u ** 3 * from[0] + 3 * u * u * t * g.c1[0] + 3 * u * t * t * g.c2[0] + t ** 3 * g.p[0], u ** 3 * from[1] + 3 * u * u * t * g.c1[1] + 3 * u * t * t * g.c2[1] + t ** 3 * g.p[1]]
      );
    }
  }
  return pts;
}

/** The two walls of a tube of width w along a centre line, as one closed outline. */
export function tubeOutline(centre: Pt[], w: number): Pt[] {
  const left: Pt[] = [];
  const right: Pt[] = [];
  centre.forEach((p, i) => {
    const a = centre[Math.max(0, i - 1)];
    const b = centre[Math.min(centre.length - 1, i + 1)];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [nx, ny] = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
    left.push([p[0] + (nx * w) / 2, p[1] + (ny * w) / 2]);
    right.push([p[0] - (nx * w) / 2, p[1] - (ny * w) / 2]);
  });
  return [...left, ...right.reverse()];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** What the model drew as the engine's shapes. A shape that cannot be read gives nothing (the rest of the part is kept). */
function shapesOf(drawn: DrawnShape, role: Role): Shape[] {
  const width = drawn.thick ? 2.8 : 1.8;
  const dash = drawn.dashed ? 'dashed' : 'solid';
  const arrow = drawn.arrow ? 'end' : 'none';
  const path = (segs: Seg[], fill: boolean, fillOpacity = 0.26): Shape => ({ kind: 'path', segs, role, width, arrow, dash, fill, fillOpacity, hand: false });
  if (drawn.d) {
    const segs = parsePath(drawn.d);
    return segs.length > 1 ? [path(segs, !!drawn.fill)] : [];
  }
  if (drawn.tube) {
    const centre = flatten(parsePath(drawn.tube));
    if (centre.length < 2) return [];
    const outline = tubeOutline(centre, clamp(drawn.w ?? 14, 4, 80));
    return [path([...polyline(outline), { c: 'Z' }], true, 0.2)];
  }
  if (drawn.circle) {
    const [cx, cy, r] = drawn.circle;
    return r > 0 ? [{ kind: 'ellipse', cx, cy, rx: r, ry: r, role, fill: !!drawn.fill, hand: true }] : [];
  }
  if (drawn.ellipse) {
    const [cx, cy, rx, ry, deg = 0] = drawn.ellipse;
    if (rx <= 0 || ry <= 0) return [];
    if (!deg) return [{ kind: 'ellipse', cx, cy, rx, ry, role, fill: !!drawn.fill, hand: true }];
    const a = (deg * Math.PI) / 180;
    const ring: Pt[] = Array.from({ length: 36 }, (_, i) => {
      const t = (i / 36) * Math.PI * 2;
      const [x, y] = [rx * Math.cos(t), ry * Math.sin(t)];
      return [cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)];
    });
    return [path([...polyline(ring), { c: 'Z' }], !!drawn.fill)];
  }
  if (drawn.line) {
    const [x1, y1, x2, y2] = drawn.line;
    return [path(polyline([[x1, y1], [x2, y2]]), false)];
  }
  if (drawn.dots?.length) {
    // Each dot is a stroke of no length with round ends: one path for all of them.
    const segs = drawn.dots.flatMap((p): Seg[] => [{ c: 'M', p }, { c: 'L', p }]);
    return [{ kind: 'path', segs, role, width: clamp(drawn.r ?? 2.5, 1, 8) * 2, arrow: 'none', dash: 'solid', fill: false, hand: false }];
  }
  return [];
}

/** The rectangle of the model's canvas that a drawing occupies. Labels stand in a column on each side of it. */
export interface DrawingView {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** How many of the model's units one unit of the card is. Labels are sized on the card, so they are the same size whatever the drawing's scale. */
  unit: number;
}
/** A label on the card: the gap between it and the picture, the width it wraps at, and its type size. */
const LABEL = { gap: 20, width: 118, px: 15 } as const;
/** As compile.ts: a small picture grows this much at most. */
const MAX_UPSCALE = 1.25;

function viewOf(x0: number, y0: number, x1: number, y1: number): DrawingView {
  const scale = Math.min(MAX_UPSCALE, (CONTENT_AREA.w - 2 * (LABEL.gap + LABEL.width)) / (x1 - x0), CONTENT_AREA.h / (y1 - y0));
  return { x0, y0, x1, y1, unit: 1 / scale };
}
const CANVAS = viewOf(0, 0, 600, 380);

/**
 * The view for a drawing from the box the model says it will draw in (so a
 * picture drawn in the middle of the canvas still fills the card). A box that
 * is missing, tiny or far off the canvas is ignored for the whole canvas.
 */
export function drawingView(box?: readonly number[]): DrawingView {
  if (!box || box.length !== 4 || box.some((v) => !Number.isFinite(v))) return CANVAS;
  const [x0, x1] = [Math.min(box[0], box[2]), Math.max(box[0], box[2])];
  const [y0, y1] = [Math.min(box[1], box[3]), Math.max(box[1], box[3])];
  if (x1 - x0 < 120 || y1 - y0 < 90 || x0 < -100 || y0 < -100 || x1 > 800 || y1 > 600) return CANVAS;
  return viewOf(x0 - 8, y0 - 8, x1 + 8, y1 + 8);
}

/** Everything a drawing may occupy, labels included: what the card is fitted to before the first part has arrived. */
export const drawingFrame = (view: DrawingView) => ({ minX: view.x0 - (LABEL.gap + LABEL.width) * view.unit, minY: view.y0, maxX: view.x1 + (LABEL.gap + LABEL.width) * view.unit, maxY: view.y1 });

/** Points along everything a part is made of: the places a label's leader may end. */
function outlinePoints(shapes: Shape[]): Pt[] {
  return shapes.flatMap((s): Pt[] => {
    if (s.kind === 'path') return flatten(s.segs);
    if (s.kind === 'ellipse') return Array.from({ length: 24 }, (_, i): Pt => [s.cx + s.rx * Math.cos((i / 24) * Math.PI * 2), s.cy + s.ry * Math.sin((i / 24) * Math.PI * 2)]);
    return [];
  });
}

/** Labels already standing on each side, as [top, bottom] spans, so the next one takes the nearest free place. */
export interface DrawingLabels {
  left: [number, number][];
  right: [number, number][];
}
export const noLabels = (): DrawingLabels => ({ left: [], right: [] });

/** The height nearest to `y` where a label `h` tall overlaps none of the spans (labels arrive one at a time, so each keeps its place). */
function freeSpot(spans: [number, number][], y: number, h: number, view: DrawingView): number {
  const gap = 5 * view.unit;
  const free = (at: number) => spans.every(([top, bottom]) => at + h / 2 + gap <= top || at - h / 2 - gap >= bottom);
  for (let off = 0; off <= view.y1 - view.y0; off += gap) {
    for (const at of [y - off, y + off]) if (at >= view.y0 + h / 2 - gap && at <= view.y1 - h / 2 + gap && free(at)) return at;
  }
  return y;
}

/**
 * One part as the engine's shapes: what the model drew, then its label and
 * the leader to it. Empty when none of its shapes could be read.
 */
export function drawPart(part: DrawingPart, index: number, labels: DrawingLabels, view: DrawingView): Shape[] {
  const role = ROLE[part.tone ?? (['alt', 'accent', 'input', 'output', 'warn', 'main'] as const)[index % 6]];
  const shapes = part.shapes.flatMap((raw) => {
    const drawn = DrawnShape.safeParse(raw);
    return drawn.success ? shapesOf(drawn.data, role) : [];
  });
  const points = outlinePoints(shapes);
  if (!shapes.length || !part.text || !points.length) return shapes;

  // The leader ends on the part itself. The model's "at" is a hint: it is often a little off the line it drew.
  const hint: Pt = part.at ?? [points.reduce((sum, p) => sum + p[0], 0) / points.length, points.reduce((sum, p) => sum + p[1], 0) / points.length];
  const nearest = (among: Pt[]) => among.reduce((best, p) => (Math.hypot(p[0] - hint[0], p[1] - hint[1]) < Math.hypot(best[0] - hint[0], best[1] - hint[1]) ? p : best));
  const mid = (view.x0 + view.x1) / 2;
  const xs = points.map((p) => p[0]);
  // A part that lies across the middle (a pore, a pair of cells) can be labelled from either side:
  // it takes the emptier column, and its leader ends on that side of it, so the lines do not all meet at one spot.
  const across = Math.min(...xs) < mid - 12 && Math.max(...xs) > mid + 12;
  const side = across ? (labels.left.length <= labels.right.length ? 'left' : 'right') : nearest(points)[0] < mid ? 'left' : 'right';
  const onSide = points.filter((p) => (side === 'left' ? p[0] <= mid : p[0] >= mid));
  const target = nearest(onSide.length ? onSide : points);
  const lines = wrap(formatScience(part.text), LABEL.px, LABEL.width, 3);
  const px = LABEL.px * view.unit;
  const line = lineHeight(LABEL.px) * view.unit;
  const height = lines.length * line;
  const y = freeSpot(labels[side], clamp(target[1], view.y0 + height / 2, view.y1 - height / 2), height, view);
  labels[side].push([y - height / 2, y + height / 2]);
  const x = side === 'left' ? view.x0 - LABEL.gap * view.unit : view.x1 + LABEL.gap * view.unit;
  const text = lines.map((words, i): Shape => ({ kind: 'text', x, y: y - height / 2 + px * 0.95 + i * line, text: words, px, bold: false, anchor: side === 'left' ? 'end' : 'start', role: INK }));
  const leader: Shape = { kind: 'path', segs: polyline([[x + (side === 'left' ? 5 : -5) * view.unit, y], target]), role: INK, width: 1.1, arrow: 'none', dash: 'solid', fill: false };
  return [...shapes, ...text, leader];
}
