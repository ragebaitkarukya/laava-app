/**
 * Drawings: a picture of a real thing (a nephron, a pair of guard cells, a
 * heart, an engine) that the model draws itself, part by part, on a canvas of
 * its own: outlines as curves, vessels along a centre line, circles, lines,
 * dots, fibres that branch and capsules strung along a line. Nothing here
 * knows what any subject looks like. The app's share is the pen: it keeps what
 * the model drew where it drew it, and draws it the way a good hand does.
 * Parts are drawn one at a time, as the model writes them, so the picture
 * grows while it is being thought of.
 *
 * The pen is taken from the two figures that used to be stored in the app (a
 * neuron and a heart, drawn by hand in code; removed 2026-11-12 because every
 * other subject came out as ovals in an oval). The owner found those two far
 * better looking than what the model then drew live, and what made them so
 * was never their subject:
 *   - a vessel was one thick stroke of solid colour, not two thin walls;
 *   - fibres branched, each a little different, with twigs (the dendrites);
 *   - repeated things were strung evenly along a line (the myelin);
 *   - outlines were firm (2 to 3 px), fills clearly tinted, the enclosing
 *     outline only faintly;
 *   - a wide figure filled the card's width with its labels above and below
 *     it, a tall one stood in the middle with its labels in a column on each
 *     side, and the labels were large.
 * All of that is the engine's now, for whatever the model draws.
 */

import { z } from 'zod';
import type { DrawingPart } from '../spec';
import type { Role } from '../../drawing-engine/protocol';
import { seeded, handEllipse } from '../../drawing-engine/hand';
import { ROLE, INK, CONTENT_AREA, polyline, type Pt, type Seg, type Shape } from '../sketch';
import { formatScience, wrap, lineHeight, textWidth } from '../text';

const num = z.number().finite();
/** One thing the model drew. Exactly one of d / tube / circle / ellipse / line / dots / branches / beads says what it is. */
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
  /** dots: their radius. branches: the radius of the round body they leave (0: they leave one point). */
  r: num.optional(),
  /** Fibres branching out from [x, y]: dendrites, roots, bronchi, nerve endings, twigs. */
  branches: z.tuple([num, num]).optional(),
  /** branches: the angles they fan across, in degrees (0 is to the right, 90 is up), how many, how long, and whether each ends in a small bulb instead of twigs. */
  from: num.optional(),
  to: num.optional(),
  n: num.optional(),
  len: num.optional(),
  bulbs: z.boolean().optional(),
  /** Capsules strung along a centre line (path data): myelin segments, vertebrae, a row of cells. n of them, w thick, gap apart. */
  beads: z.string().max(800).optional(),
  gap: num.optional(),
  /** true tints a closed outline; "light" barely (an outline that encloses the rest); "strong" for a small dense thing (a nucleus). */
  fill: z.union([z.boolean(), z.enum(['light', 'strong'])]).optional(),
  dashed: z.boolean().optional(),
  thick: z.boolean().optional(),
  arrow: z.boolean().optional(),
  /** Drawn in dark ink whatever the part's colour: a valve, an arrow of flow, a fine detail. */
  ink: z.boolean().optional(),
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

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Tints: a closed outline that is filled, one that only encloses the rest, and a small dense thing. */
const TINT = { true: 0.3, light: 0.08, strong: 0.58 } as const;
/** Pen widths on the card: an outline, a heavy one, a fibre and its twigs. */
const PEN = { line: 2.2, thick: 3.4, fibre: 2.4, twig: 1.6 } as const;

/**
 * Fibres leaving a point, or the rim of a round body, across a fan of angles: each a little different in
 * direction, length and bend, each with two twigs or ending in a bulb. Seeded by the part, so the same
 * lesson draws the same fibres. (How the stored neuron's dendrites and terminals were drawn.)
 */
function branchShapes(drawn: DrawnShape, role: Role, key: string): Shape[] {
  const [cx, cy] = drawn.branches!;
  const rim = clamp(drawn.r ?? 0, 0, 200);
  const n = clamp(Math.round(drawn.n ?? 6), 1, 14);
  const len = clamp(drawn.len ?? 48, 8, 260);
  const [a0, a1] = [drawn.from ?? 0, drawn.to ?? 360];
  const allRound = Math.abs(a1 - a0) >= 359;
  const rnd = seeded(key);
  const stroke = (from: Pt, ctrl: Pt, to: Pt, width: number): Shape => ({ kind: 'path', segs: [{ c: 'M', p: from }, { c: 'Q', ctrl, p: to }], role, width, arrow: 'none', dash: 'solid', fill: false, hand: false });
  const shapes: Shape[] = [];
  for (let i = 0; i < n; i++) {
    const t = allRound ? i / n : n === 1 ? 0.5 : i / (n - 1);
    const a = ((a0 + (a1 - a0) * t) * Math.PI) / 180 + (rnd() - 0.5) * 0.16;
    const l = len * (0.8 + rnd() * 0.4);
    const [ux, uy] = [Math.cos(a), -Math.sin(a)]; // y runs down the canvas
    const from: Pt = [cx + rim * ux, cy + rim * uy];
    const to: Pt = [cx + (rim + l) * ux, cy + (rim + l) * uy];
    const bend = (rnd() - 0.5) * l * 0.42;
    shapes.push(stroke(from, [(from[0] + to[0]) / 2 - uy * bend, (from[1] + to[1]) / 2 + ux * bend], to, PEN.fibre));
    if (drawn.bulbs) {
      const r = clamp(l * 0.09, 3, 9);
      shapes.push({ kind: 'ellipse', cx: to[0] + ux * r * 0.6, cy: to[1] + uy * r * 0.6, rx: r, ry: r, role, fill: true });
      continue;
    }
    for (const side of [-1, 1]) {
      const at = 0.5 + rnd() * 0.2;
      const base: Pt = [from[0] + (to[0] - from[0]) * at, from[1] + (to[1] - from[1]) * at];
      const b = a + side * (0.55 + rnd() * 0.3);
      const twig = l * (0.28 + rnd() * 0.16);
      const tip: Pt = [base[0] + Math.cos(b) * twig, base[1] - Math.sin(b) * twig];
      shapes.push(stroke(base, [(base[0] + tip[0]) / 2 + side * 2, (base[1] + tip[1]) / 2], tip, PEN.twig));
    }
  }
  return shapes;
}

/** The point a distance `at` along a line of points, and the direction of travel there. */
function along(pts: Pt[], at: number): { p: Pt; angle: number } {
  let left = at;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (left <= d || i === pts.length - 1) {
      const t = d ? clamp(left / d, 0, 1) : 0;
      return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], angle: Math.atan2(b[1] - a[1], b[0] - a[0]) };
    }
    left -= d;
  }
  return { p: pts[0], angle: 0 };
}

/** Capsules with round ends, evenly strung along a centre line with a gap between them. (The stored neuron's myelin.) */
function beadShapes(drawn: DrawnShape, role: Role): Shape[] {
  const centre = flatten(parsePath(drawn.beads!), 24);
  if (centre.length < 2) return [];
  let total = 0;
  for (let i = 1; i < centre.length; i++) total += Math.hypot(centre[i][0] - centre[i - 1][0], centre[i][1] - centre[i - 1][1]);
  const n = clamp(Math.round(drawn.n ?? 4), 1, 24);
  const w = clamp(drawn.w ?? 18, 4, 80);
  const gap = clamp(drawn.gap ?? w * 0.35, 0, (total / n) * 0.6);
  const each = (total - gap * (n - 1)) / n;
  if (each <= 2) return [];
  const cap = Math.min(w / 2, each / 2);
  const shapes: Shape[] = [];
  for (let k = 0; k < n; k++) {
    // The straight run of this capsule, between the centres of its two round ends.
    const [s0, s1] = [k * (each + gap) + cap, k * (each + gap) + each - cap];
    const run = Array.from({ length: 9 }, (_, i) => along(centre, s0 + ((s1 - s0) * i) / 8));
    const side = (sign: number) => run.map(({ p, angle }): Pt => [p[0] - Math.sin(angle) * (w / 2) * sign, p[1] + Math.cos(angle) * (w / 2) * sign]);
    const round = (end: { p: Pt; angle: number }, from: number): Pt[] => Array.from({ length: 7 }, (_, i): Pt => [end.p[0] + (w / 2) * Math.cos(from - (Math.PI * i) / 6), end.p[1] + (w / 2) * Math.sin(from - (Math.PI * i) / 6)]);
    const last = run[run.length - 1];
    const outline = [...side(1), ...round(last, last.angle + Math.PI / 2), ...side(-1).reverse(), ...round(run[0], run[0].angle - Math.PI / 2)];
    shapes.push({ kind: 'path', segs: [...polyline(outline), { c: 'Z' }], role, width: PEN.line, arrow: 'none', dash: 'solid', fill: true, fillOpacity: TINT.true, hand: false });
  }
  return shapes;
}

/** What the model drew as the engine's shapes. A shape that cannot be read gives nothing (the rest of the part is kept). */
function shapesOf(drawn: DrawnShape, partRole: Role, view: DrawingView, key: string): Shape[] {
  const role = drawn.ink ? INK : partRole;
  const width = drawn.thick ? PEN.thick : PEN.line;
  const dash = drawn.dashed ? 'dashed' : 'solid';
  const arrow = drawn.arrow ? 'end' : 'none';
  const tint = drawn.fill ? TINT[String(drawn.fill) as keyof typeof TINT] : undefined;
  const path = (segs: Seg[]): Shape => ({ kind: 'path', segs, role, width, arrow, dash, fill: tint !== undefined, fillOpacity: tint, hand: false });
  if (drawn.d) {
    const segs = parsePath(drawn.d);
    return segs.length > 1 ? [path(segs)] : [];
  }
  if (drawn.tube) {
    // A vessel is one thick stroke of solid colour along its centre line, as wide on the card as the model drew it.
    const segs = parsePath(drawn.tube);
    if (flatten(segs).length < 2) return [];
    return [{ kind: 'path', segs, role, width: clamp(clamp(drawn.w ?? 14, 3, 80) / view.unit, 2.4, 60), arrow, dash, fill: false, hand: false }];
  }
  if (drawn.branches) return branchShapes(drawn, role, key);
  if (drawn.beads) return beadShapes(drawn, role);
  if (drawn.circle) {
    const [cx, cy, r] = drawn.circle;
    return r > 0 ? [ring(cx, cy, r, r, 0, path, key)] : [];
  }
  if (drawn.ellipse) {
    const [cx, cy, rx, ry, deg = 0] = drawn.ellipse;
    return rx > 0 && ry > 0 ? [ring(cx, cy, rx, ry, deg, path, key)] : [];
  }
  if (drawn.line) {
    const [x1, y1, x2, y2] = drawn.line;
    return [{ kind: 'path', segs: polyline([[x1, y1], [x2, y2]]), role, width, arrow, dash, fill: false }];
  }
  if (drawn.dots?.length) {
    // Each dot is a stroke of no length with round ends: one path for all of them.
    const segs = drawn.dots.flatMap((p): Seg[] => [{ c: 'M', p }, { c: 'L', p }]);
    return [{ kind: 'path', segs, role, width: clamp(drawn.r ?? 2.5, 1, 8) * 2, arrow: 'none', dash: 'solid', fill: false, hand: false }];
  }
  return [];
}

/**
 * A circle or an ellipse (turned by `deg`) as a loop drawn by hand: gently uneven, overshooting a little where it
 * closes, as a pen does. It takes the same pen and tints as any other outline (a filled open loop is filled as closed).
 */
function ring(cx: number, cy: number, rx: number, ry: number, deg: number, path: (segs: Seg[]) => Shape, key: string): Shape {
  const a = (deg * Math.PI) / 180;
  const pts = handEllipse(0, 0, rx, ry, key).map(([x, y]): Pt => [cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)]);
  return path(polyline(pts));
}

/**
 * The rectangle of the model's canvas that a drawing occupies, and how it is labelled: a wide one with a row of
 * labels above it and one below, any other with a column of labels on each side.
 */
export interface DrawingView {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** How many of the model's units one unit of the card is. Labels are sized on the card, so they are the same size whatever the drawing's scale. */
  unit: number;
  rows: boolean;
}
/** A label on the card: the gap between it and the picture, the width it wraps at in a column, and its type size. */
const LABEL = { gap: 18, width: 118, px: 17 } as const;
/** A row of labels above or below: the room between the picture and the row (a leader crosses it), and the row's own height. */
const ROW = { gap: 24, height: lineHeight(LABEL.px) } as const;
/** As compile.ts: a small picture grows this much at most. */
const MAX_UPSCALE = 1.25;
/** Rows are chosen when they let the picture be at least this much larger than columns would. */
const ROWS_WIN = 1.1;

function viewOf(x0: number, y0: number, x1: number, y1: number): DrawingView {
  const columns = Math.min(MAX_UPSCALE, (CONTENT_AREA.w - 2 * (LABEL.gap + LABEL.width)) / (x1 - x0), CONTENT_AREA.h / (y1 - y0));
  const rowed = Math.min(MAX_UPSCALE, CONTENT_AREA.w / (x1 - x0), (CONTENT_AREA.h - 2 * (ROW.gap + ROW.height)) / (y1 - y0));
  const rows = rowed > columns * ROWS_WIN;
  return { x0, y0, x1, y1, unit: 1 / (rows ? rowed : columns), rows };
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
export const drawingFrame = (view: DrawingView) =>
  view.rows
    ? { minX: view.x0, minY: view.y0 - (ROW.gap + ROW.height) * view.unit, maxX: view.x1, maxY: view.y1 + (ROW.gap + ROW.height) * view.unit }
    : { minX: view.x0 - (LABEL.gap + LABEL.width) * view.unit, minY: view.y0, maxX: view.x1 + (LABEL.gap + LABEL.width) * view.unit, maxY: view.y1 };

/** Points along everything a part is made of: the places a label's leader may end. */
function outlinePoints(shapes: Shape[]): Pt[] {
  return shapes.flatMap((s): Pt[] => {
    if (s.kind === 'path') return flatten(s.segs);
    if (s.kind === 'ellipse') return Array.from({ length: 24 }, (_, i): Pt => [s.cx + s.rx * Math.cos((i / 24) * Math.PI * 2), s.cy + s.ry * Math.sin((i / 24) * Math.PI * 2)]);
    return [];
  });
}

/**
 * Labels already standing on each side, as [from, to] spans (heights for the columns, widths for the rows),
 * so the next one takes the nearest free place.
 */
export interface DrawingLabels {
  left: [number, number][];
  right: [number, number][];
  top: [number, number][];
  bottom: [number, number][];
}
export const noLabels = (): DrawingLabels => ({ left: [], right: [], top: [], bottom: [] });

/**
 * The place nearest to `at`, between `lo` and `hi`, where a label `size` long overlaps none of the spans
 * (labels arrive one at a time, so each keeps its place). Null when the row or column is full.
 */
function freeSpot(spans: [number, number][], at: number, size: number, lo: number, hi: number, gap: number): number | null {
  const free = (c: number) => spans.every(([from, to]) => c + size / 2 + gap <= from || c - size / 2 - gap >= to);
  for (let off = 0; off <= hi - lo; off += gap) {
    for (const c of [at - off, at + off]) if (c >= lo + size / 2 - gap && c <= hi - size / 2 + gap && free(c)) return c;
  }
  return null;
}

/**
 * One part as the engine's shapes: what the model drew, then its label and
 * the leader to it. Empty when none of its shapes could be read.
 */
export function drawPart(part: DrawingPart, index: number, labels: DrawingLabels, view: DrawingView): Shape[] {
  // A part with no colour of its own takes the drawing's main one: a picture in one or two colours reads as one thing.
  const role = ROLE[part.tone ?? 'alt'];
  const shapes = part.shapes.flatMap((raw, i) => {
    const drawn = DrawnShape.safeParse(raw);
    return drawn.success ? shapesOf(drawn.data, role, view, `${part.id}:${index}:${i}`) : [];
  });
  const points = outlinePoints(shapes);
  if (!shapes.length || !part.text || !points.length) return shapes;

  // The leader ends on the part itself. The model's "at" is a hint: it is often a little off the line it drew.
  const hint: Pt = part.at ?? [points.reduce((sum, p) => sum + p[0], 0) / points.length, points.reduce((sum, p) => sum + p[1], 0) / points.length];
  const nearest = (among: Pt[]) => among.reduce((best, p) => (Math.hypot(p[0] - hint[0], p[1] - hint[1]) < Math.hypot(best[0] - hint[0], best[1] - hint[1]) ? p : best));
  const text = formatScience(part.text);
  const px = LABEL.px * view.unit;
  const leader = (from: Pt, to: Pt): Shape => ({ kind: 'path', segs: polyline([from, to]), role: INK, width: 1.1, arrow: 'none', dash: 'solid', fill: false });

  if (view.rows) {
    // A wide picture: the label stands above or below it, over the part it names, and its leader comes straight down (or up) to it.
    const mid = (view.y0 + view.y1) / 2;
    const ys = points.map((p) => p[1]);
    // A part that lies across the middle, or whose named point is near it (most of a thing drawn along one line is),
    // can be labelled from either row: it takes the emptier one, so the two rows fill evenly.
    const across = Math.min(...ys) < mid - 12 && Math.max(...ys) > mid + 12;
    const nearMiddle = Math.abs(nearest(points)[1] - mid) < (view.y1 - view.y0) * 0.16;
    const wanted = across || nearMiddle ? (labels.top.length <= labels.bottom.length ? 'top' : 'bottom') : nearest(points)[1] < mid ? 'top' : 'bottom';
    const width = textWidth(text, LABEL.px) * view.unit;
    for (const row of [wanted, wanted === 'top' ? 'bottom' : 'top'] as const) {
      const onRow = points.filter((p) => (row === 'top' ? p[1] <= mid : p[1] >= mid));
      const target = nearest(onRow.length ? onRow : points);
      const x = freeSpot(labels[row], clamp(target[0], view.x0 + width / 2, view.x1 - width / 2), width, view.x0, view.x1, 16 * view.unit);
      if (x === null) continue;
      labels[row].push([x - width / 2, x + width / 2]);
      const baseline = row === 'top' ? view.y0 - ROW.gap * view.unit - px * 0.3 : view.y1 + ROW.gap * view.unit + px * 0.85;
      const from: Pt = [x, row === 'top' ? baseline + px * 0.42 : baseline - px * 0.95];
      return [...shapes, { kind: 'text', x, y: baseline, text, px, bold: false, anchor: 'middle', role: INK }, leader(from, target)];
    }
    return shapes; // both rows are full: the part is drawn and spoken of, without a label
  }

  const mid = (view.x0 + view.x1) / 2;
  const xs = points.map((p) => p[0]);
  // A part that lies across the middle (a pore, a pair of cells) can be labelled from either side:
  // it takes the emptier column, and its leader ends on that side of it, so the lines do not all meet at one spot.
  const across = Math.min(...xs) < mid - 12 && Math.max(...xs) > mid + 12;
  const side = across ? (labels.left.length <= labels.right.length ? 'left' : 'right') : nearest(points)[0] < mid ? 'left' : 'right';
  const onSide = points.filter((p) => (side === 'left' ? p[0] <= mid : p[0] >= mid));
  const target = nearest(onSide.length ? onSide : points);
  const lines = wrap(text, LABEL.px, LABEL.width, 3);
  const line = lineHeight(LABEL.px) * view.unit;
  const height = lines.length * line;
  const wantedY = clamp(target[1], view.y0 + height / 2, view.y1 - height / 2);
  const y = freeSpot(labels[side], wantedY, height, view.y0, view.y1, 5 * view.unit) ?? wantedY;
  labels[side].push([y - height / 2, y + height / 2]);
  const x = side === 'left' ? view.x0 - LABEL.gap * view.unit : view.x1 + LABEL.gap * view.unit;
  const words = lines.map((label, i): Shape => ({ kind: 'text', x, y: y - height / 2 + px * 0.95 + i * line, text: label, px, bold: false, anchor: side === 'left' ? 'end' : 'start', role: INK }));
  return [...shapes, ...words, leader([x + (side === 'left' ? 5 : -5) * view.unit, y], target)];
}
