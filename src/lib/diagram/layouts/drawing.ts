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
import { arc, asLayer, band, containerOf, fitStroke, insideOf, layerOf, helix, inset, meander, nearEllipse, param, polar, simplify, simplifyClosed, spiral, squircle, star, superformula, turn, wave, WAVE_FORMS, wavy, type WaveForm } from '../curves';

const num = z.number().finite();
/** A point the model gave: [x, y], or [x, y, 0] for a corner where an outline turns sharply (a heart's apex, a leaf's tip). */
const point = z.union([z.tuple([num, num]), z.tuple([num, num, num])]);
/** A shape's centre. */
const centre = z.tuple([num, num]);
/** One thing the model drew. One of outline / curve / wave / band / spiral / arc / star / squircle / polar / param / d / tube / circle / ellipse / line / dots / branches / beads says what it is. */
const DrawnShape = z.object({
  /** A closed shape through points round its edge, joined smoothly by the engine: organs, cells, leaves, petals, bones. */
  outline: z.array(point).min(3).max(48).optional(),
  /** An open line through points, joined smoothly: a wall, an edge, a fold, a root. */
  curve: z.array(point).min(2).max(48).optional(),
  /** outline and curve: joined with straight lines instead (a piston, a cylinder wall, a tooth). */
  sharp: z.boolean().optional(),
  /** The same shape again, mirrored across the upright line x = mirror: the other lung, kidney, guard cell or petal. */
  mirror: num.optional(),
  /** [n, cx, cy]: n copies in all, turned evenly round the centre: petals, spokes, gear teeth, a ring of cells. */
  around: z.tuple([num, num, num]).optional(),
  /** Curves the engine works out (see ../curves.ts). A wave along a line through points: "amp" either side, "n" waves. */
  wave: z.array(point).min(2).max(48).optional(),
  amp: num.optional(),
  /** A closed shape round a centre line through points, as wide as "widths" (given evenly from one end to the other). */
  band: z.array(point).min(2).max(48).optional(),
  widths: z.array(num).min(1).max(24).optional(),
  /** Centres of a spiral, an arc, a star (or gear) and a squircle. */
  spiral: centre.optional(),
  /** An arc's centre, and its radius as a third number or as "r" (written like a circle: [cx, cy, r]). */
  arc: z.union([centre, z.tuple([num, num, num])]).optional(),
  star: centre.optional(),
  squircle: centre.optional(),
  /** spiral: [start, end] radius; star: [outer, inner] radius. */
  radii: z.tuple([num, num]).optional(),
  turns: num.optional(),
  /** squircle: [width, height] and its exponent k (2 an oval, 4 a rounded box, 12 nearly a box). */
  size: z.union([num, z.tuple([num, num])]).optional(),
  k: num.optional(),
  /** r = f(t) round "c", or [x = f(t), y = g(t)] from "c"; t runs over "t" (radians, default a whole turn); y up as in maths. */
  polar: z.string().max(200).optional(),
  param: z.tuple([z.string().max(200), z.string().max(200)]).optional(),
  c: centre.optional(),
  t: z.tuple([num, num]).optional(),
  /** [amplitude, count]: a wave on the edge of an outline or any curve above (cristae, a brain's folds, a frill). */
  wavy: z.tuple([num, num]).optional(),
  /** wave and wavy: the wave's form, how much it grows or dies away by the end (1 steady), and its phase in degrees. */
  form: z.enum(Object.keys(WAVE_FORMS) as [WaveForm, ...WaveForm[]]).optional().catch(undefined),
  decay: num.optional(),
  phase: num.optional(),
  /** A tube packed back and forth in the box [x, y, w, h]: "rows" runs, "w" wide (the small intestine). */
  meander: z.tuple([num, num, num, num]).optional(),
  rows: num.optional(),
  /** One or two strands winding along a line through points: "amp", "turns", "strands" (1 or 2), "rungs" per turn (DNA). */
  helix: z.array(point).min(2).max(48).optional(),
  strands: num.optional(),
  rungs: num.optional(),
  /** Gielis' superformula round a centre, "size" across: "m" lobes, "n" [n1, n2, n3] how round or pinched. */
  superformula: centre.optional(),
  n3: z.tuple([num, num, num]).optional(),
  /** A line lining another part (its id): "depth" inside its outline, exactly parallel, over the angles "from" to "to". */
  layer: z.string().max(48).optional(),
  depth: num.optional(),
  /** Layers: the closed shape again this far inside it, for each distance (an eye's sclera, choroid and retina). */
  inset: z.array(num).min(1).max(6).optional(),
  d: z.string().max(2400).optional(),
  /** A vessel's centre line: through points (joined smoothly), or as path data. */
  tube: z.union([z.string().max(1600), z.array(point).min(2).max(48)]).optional(),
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
  /** Capsules strung along a centre line (path data, or points): myelin segments, vertebrae, a row of cells. n of them, w thick, gap apart. */
  beads: z.union([z.string().max(800), z.array(point).min(2).max(48)]).optional(),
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
  const centre = flatten(typeof drawn.beads === 'string' ? parsePath(drawn.beads) : through(drawn.beads!, false, false), 24);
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

/**
 * A smooth line through the model's points (a Catmull-Rom spline, as cubic curves): it passes through every point,
 * so a model need only say where the edge of a thing is, never where a curve's control points go, which it often
 * got wrong. A point [x, y, 0], or every point when `sharp`, is a corner: the line turns there without rounding it.
 */
export function through(points: readonly (readonly number[])[], closed: boolean, sharp: boolean): Seg[] {
  const pts = points.map((p): Pt => [p[0], p[1]]);
  const n = pts.length;
  const wrap = (i: number) => (closed ? (i + n) % n : clamp(i, 0, n - 1));
  const corner = (i: number) => sharp || points[wrap(i)][2] === 0;
  const segs: Seg[] = [{ c: 'M', p: pts[0] }];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [p0, p1, p2, p3] = [pts[wrap(i - 1)], pts[wrap(i)], pts[wrap(i + 1)], pts[wrap(i + 2)]];
    if (corner(i) && corner(i + 1)) {
      segs.push({ c: 'L', p: p2 });
      continue;
    }
    // Centripetal Catmull-Rom (alpha 1/2) as a cubic: unlike the uniform kind it never overshoots, loops or hooks
    // where the points are unevenly spaced (a long base beside a short side hooked at its ends, 2026-11-14).
    // A corner leaves straight along its chord: it turns there and nowhere else.
    const [d1, d2, d3] = [Math.sqrt(Math.hypot(p1[0] - p0[0], p1[1] - p0[1])), Math.sqrt(Math.hypot(p2[0] - p1[0], p2[1] - p1[1])), Math.sqrt(Math.hypot(p3[0] - p2[0], p3[1] - p2[1]))];
    const chord = (from: Pt, to: Pt): Pt => [from[0] + (to[0] - from[0]) / 3, from[1] + (to[1] - from[1]) / 3];
    const c1: Pt = corner(i) || d1 < 1e-6 || d2 < 1e-6
      ? chord(p1, p2)
      : [0, 1].map((k) => (d1 * d1 * p2[k] - d2 * d2 * p0[k] + (2 * d1 * d1 + 3 * d1 * d2 + d2 * d2) * p1[k]) / (3 * d1 * (d1 + d2))) as Pt;
    const c2: Pt = corner(i + 1) || d3 < 1e-6 || d2 < 1e-6
      ? chord(p2, p1)
      : [0, 1].map((k) => (d3 * d3 * p1[k] - d2 * d2 * p3[k] + (2 * d3 * d3 + 3 * d3 * d2 + d2 * d2) * p2[k]) / (3 * d3 * (d3 + d2))) as Pt;
    segs.push({ c: 'C', c1, c2, p: p2 });
  }
  if (closed) segs.push({ c: 'Z' });
  return segs;
}

/** A shape mirrored across the upright line x = m. */
function mirrored(shape: Shape, m: number): Shape {
  const flip = (p: Pt): Pt => [2 * m - p[0], p[1]];
  if (shape.kind === 'ellipse') return { ...shape, cx: 2 * m - shape.cx };
  if (shape.kind !== 'path') return shape;
  return {
    ...shape,
    segs: shape.segs.map((g): Seg => (g.c === 'Z' ? g : g.c === 'Q' ? { ...g, ctrl: flip(g.ctrl), p: flip(g.p) } : g.c === 'C' ? { ...g, c1: flip(g.c1), c2: flip(g.c2), p: flip(g.p) } : { ...g, p: flip(g.p) })),
  };
}

/** A shape turned about a centre by `angle` radians. */
function turned(shape: Shape, c: Pt, angle: number): Shape {
  return mapped(shape, (p) => turn(p, c, angle));
}

/** A shape with every point moved by `at`. */
function mapped(shape: Shape, at: (p: Pt) => Pt): Shape {
  if (shape.kind === 'ellipse') {
    const [cx, cy] = at([shape.cx, shape.cy]);
    return { ...shape, cx, cy };
  }
  if (shape.kind !== 'path') return shape;
  return { ...shape, segs: shape.segs.map((g): Seg => (g.c === 'Z' ? g : g.c === 'Q' ? { ...g, ctrl: at(g.ctrl), p: at(g.p) } : g.c === 'C' ? { ...g, c1: at(g.c1), c2: at(g.c2), p: at(g.p) } : { ...g, p: at(g.p) })) };
}

/** What the model drew as the engine's shapes, with its mirror image and its copies round a centre when it asked for them. */
function shapesOf(drawn: DrawnShape, partRole: Role, view: DrawingView, key: string, outlines: Map<string, Pt[]>, partId: string): Shape[] {
  let shapes = drawnShapes(drawn, partRole, view, key, outlines, partId);
  if (drawn.mirror !== undefined) shapes = [...shapes, ...shapes.map((shape) => mirrored(shape, drawn.mirror!))];
  if (drawn.around) {
    const [n, cx, cy] = drawn.around;
    // A shape written relative to the centre it goes round ("around":[4,300,140] with "circle":[20,0,8]) is put
    // there: taken as written, its copies landed far off the picture (2026-11-14).
    const pts = outlinePoints(shapes);
    if (pts.length) {
      const [mx, my] = [pts.reduce((sum, p) => sum + p[0], 0) / pts.length, pts.reduce((sum, p) => sum + p[1], 0) / pts.length];
      const inView = (x: number, y: number) => x >= view.x0 && x <= view.x1 && y >= view.y0 && y <= view.y1;
      if (!inView(mx, my) && inView(mx + cx, my + cy)) shapes = shapes.map((shape) => mapped(shape, (p) => [p[0] + cx, p[1] + cy]));
    }
    const copies = Math.round(clamp(n, 1, 36));
    shapes = Array.from({ length: copies }, (_, i) => shapes.map((shape) => (i ? turned(shape, [cx, cy], (i / copies) * Math.PI * 2) : shape))).flat();
  }
  return shapes;
}

/**
 * How far a closed outline turns at its point i, in degrees (0 runs straight on, 180 doubles back): negative where
 * it turns against the way the outline runs round, a dent (an apple's top, a heart's notch, a valley).
 */
function turnAt(pts: readonly (readonly number[])[], i: number): number {
  const n = pts.length;
  const [a, b, c] = [pts[(i - 1 + n) % n], pts[i], pts[(i + 1) % n]];
  const turn = ((((Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0])) * 180) / Math.PI + 540) % 360) - 180;
  let area = 0;
  for (let k = 0; k < n; k++) area += pts[k][0] * pts[(k + 1) % n][1] - pts[(k + 1) % n][0] * pts[k][1];
  return Math.sign(area) === Math.sign(turn) || !area ? Math.abs(turn) : -Math.abs(turn);
}
/** A marked corner that turns less than this is smoothed (points round a circle of ten turn 36 degrees each); a dent of more than DENT is kept. */
const SHARP_TURN = 50;
const DENT = 8;

/** The form of a wave: as asked, or a zigzag for "sharp":true. */
const formOf = (drawn: DrawnShape): WaveForm => drawn.form ?? (drawn.sharp ? 'zigzag' : 'sine');

/** A smooth line through the model's points, as points (the base a wave or a band follows). */
const smoothLine = (points: readonly (readonly number[])[]) => flatten(through(points, false, false), 20);

/** The curves the engine works out (../curves.ts), as points, and whether each closes on itself. Null for any other shape. */
function curveOf(drawn: DrawnShape): { pts: Pt[]; closed: boolean } | null {
  const turns = (pts: Pt[] | null) => pts && { pts, closed: Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1 };
  if (drawn.wave) return { pts: wave(smoothLine(drawn.wave), clamp(drawn.amp ?? 6, 0, 120), clamp(drawn.n ?? 6, 0.5, 80), formOf(drawn), clamp(drawn.decay ?? 1, 0, 5), drawn.phase ?? 0), closed: false };
  if (drawn.meander) {
    // A tube no wider than three quarters of the gap between its runs: wider, neighbouring runs met and the walls'
    // folds were cut out with whole stretches of tube (a small intestine came out as two combs, 2026-11-14).
    const rows = Math.round(clamp(drawn.rows ?? 5, 2, 16));
    const gap = Math.abs(drawn.meander[3]) / rows;
    return { pts: band(meander(drawn.meander, rows), [clamp(drawn.w ?? 12, 2, gap * 0.75)]), closed: true };
  }
  if (drawn.superformula) return { pts: superformula(drawn.superformula, clamp((typeof drawn.size === 'number' ? drawn.size : drawn.size?.[0]) ?? drawn.r ?? 80, 4, 600), drawn.n ?? 5, drawn.n3 ?? [1, 1, 1], drawn.from ?? 90), closed: true };
  if (drawn.band) return { pts: band(smoothLine(drawn.band), (drawn.widths ?? [20]).map((w) => clamp(w, 0, 400))), closed: true };
  if (drawn.spiral && drawn.radii) return { pts: spiral(drawn.spiral, drawn.radii[0], drawn.radii[1], drawn.turns ?? 3, drawn.from ?? 0), closed: false };
  const arcR = drawn.arc?.[2] ?? drawn.r;
  if (drawn.arc && arcR) return { pts: arc([drawn.arc[0], drawn.arc[1]], arcR, drawn.from ?? 0, drawn.to ?? 180), closed: false };
  if (drawn.star && drawn.radii) {
    const pts = star(drawn.star, drawn.n ?? 5, drawn.radii[0], drawn.radii[1], drawn.from ?? 90);
    // Pointed by default; "sharp":false rounds it (a flower's ring of petals, a cog drawn softly).
    return { pts: drawn.sharp === false ? flatten(through(pts, true, false), 12) : pts, closed: true };
  }
  if (drawn.squircle && drawn.size !== undefined) {
    const [w, h] = typeof drawn.size === 'number' ? [drawn.size, drawn.size] : drawn.size;
    return { pts: squircle(drawn.squircle, w, h, drawn.k ?? 4), closed: true };
  }
  if (drawn.polar && drawn.c) return turns(polar(drawn.c, drawn.polar, drawn.t?.[0], drawn.t?.[1]));
  if (drawn.param && drawn.c) return turns(param(drawn.c, drawn.param[0], drawn.param[1], drawn.t?.[0], drawn.t?.[1]));
  // A freehand outline is drawn through the model's points by the centripetal spline (no wobble, no overshoot), and
  // made the exact oval it nearly is, when it is one. A Fourier cut of it trimmed a guitar's waist (2026-11-14).
  if (drawn.outline) {
    // A corner the model marked [x, y, 0] stays sharp where the outline really turns there (a peak, a valley, a
    // leaf's tip); one where it runs on nearly straight is a habit of writing ,0 (an eyeball came with five, each a
    // kink) and is smoothed; a dent is always meant. Counting corners instead turned a range of mountains into an
    // oval (2026-11-14).
    const sharpAt = (i: number) => {
      const turn = turnAt(drawn.outline!, i);
      return turn > SHARP_TURN || turn < -DENT;
    };
    const marked = drawn.outline.map((p, i) => (p[2] === 0 && sharpAt(i) ? [p[0], p[1], 0] : [p[0], p[1]]));
    const freehand = !drawn.sharp && !marked.some((p) => p.length === 3);
    const traced = flatten(through(marked, true, drawn.sharp ?? false), 20);
    return { pts: freehand ? (nearEllipse(traced) ?? traced) : traced, closed: true };
  }
  if (drawn.curve) return { pts: flatten(through(drawn.curve, false, drawn.sharp ?? false), 20), closed: false };
  return null;
}

/** What the model drew as the engine's shapes. A shape that cannot be read gives nothing (the rest of the part is kept). */
/** `outlines`: each part's closed outline drawn so far in this drawing, by the part's id (for layers lining it). */
function drawnShapes(drawn: DrawnShape, partRole: Role, view: DrawingView, key: string, outlines: Map<string, Pt[]>, partId: string): Shape[] {
  const role = drawn.ink ? INK : partRole;
  const width = drawn.thick ? PEN.thick : PEN.line;
  const dash = drawn.dashed ? 'dashed' : 'solid';
  const arrow = drawn.arrow ? 'end' : 'none';
  const tint = drawn.fill ? TINT[String(drawn.fill) as keyof typeof TINT] : undefined;
  const path = (segs: Seg[]): Shape => ({ kind: 'path', segs, role, width, arrow, dash, fill: tint !== undefined, fillOpacity: tint, hand: false });
  // A worked-out curve is drawn from its main points: as a smooth spline through them, or with straight joins where
  // it is meant to have corners (a zigzag, a star, a sharp outline). Straight joins on a smooth curve looked faceted
  // once the card scaled the picture up (a stomach, 2026-11-14).
  const cornered = drawn.sharp === true || (drawn.star !== undefined && drawn.sharp !== false) || (drawn.wave !== undefined && formOf(drawn) !== 'sine' && formOf(drawn) !== 'rounded');
  // Each drawn line is one protocol line of at most 8 KB: a long wavy edge is simplified a little more until it fits.
  const budget = (pts: Pt[], ring: boolean) => {
    const most = cornered ? 380 : 150;
    let kept = pts;
    for (let tolerance = cornered ? 0.25 : 0.15; tolerance < 8; tolerance *= 1.6) {
      kept = ring ? simplifyClosed(pts, tolerance) : simplify(pts, tolerance);
      if (kept.length <= most) break;
    }
    return kept;
  };
  const open = (pts: Pt[], w: number = width): Shape => ({ kind: 'path', segs: cornered ? polyline(budget(pts, false)) : through(budget(pts, false), false, false), role, width: w, arrow, dash, fill: false, hand: false });
  const closed = (pts: Pt[]): Seg[] => (cornered ? [...polyline(budget(pts, true)), { c: 'Z' }] : through(budget(pts, true), true, false));
  // Other parts' outlines, which this stroke meets (../curves.ts fitStroke). A flow arrow or a dashed line crosses them freely.
  const others = () => [...outlines].filter(([id]) => id !== partId).map(([, o]) => o);
  const fits = !drawn.arrow && !drawn.dashed;
  if (drawn.helix) {
    const [first, second, ...rungs] = helix(smoothLine(drawn.helix), clamp(drawn.amp ?? 12, 1, 120), clamp(drawn.turns ?? 4, 0.5, 40), drawn.strands ?? 2, clamp(drawn.rungs ?? 0, 0, 6));
    return [...rungs.map((r) => ({ ...open(r, PEN.twig), role: INK })), open(first, PEN.thick), ...(second ? [open(second, PEN.thick)] : [])];
  }
  if (drawn.layer) {
    const base = outlines.get(drawn.layer);
    const pts = base ? layerOf(base, clamp(drawn.depth ?? 6, -200, 200), drawn.from ?? 0, drawn.to ?? 360) : [];
    return pts.length > 2 ? [open(pts)] : [];
  }
  const curve = curveOf(drawn);
  if (curve) {
    const pts = drawn.wavy ? wavy(curve.pts, clamp(drawn.wavy[0], 0, 60), clamp(drawn.wavy[1], 1, 120), curve.closed, formOf(drawn)) : curve.pts;
    if (pts.length < 2) return [];
    if (!curve.closed) {
      // A wall or membrane drawn freehand alongside an outline is made its exactly parallel layer.
      const layer = (drawn.curve || drawn.arc) && !drawn.wavy && !drawn.sharp ? asLayer(pts, [...outlines.values()]) : null;
      if (layer) return [open(layer)];
      const fit = !fits ? null : drawn.wave ? 'detail' : drawn.arc || drawn.curve ? 'cap' : null;
      return ((fit && fitStroke(pts, others(), fit)) || [pts]).map((piece) => open(piece));
    }
    if (!outlines.has(partId)) outlines.set(partId, pts);
    // Layers inside it, each exactly parallel to the one outside (drawn as outlines, the outer one keeps the tint).
    const layers = (drawn.inset ?? []).map((by) => inset(pts, clamp(by, -200, 200))).filter((l) => l.length > 2);
    return [path(closed(pts)), ...layers.map((l): Shape => ({ kind: 'path', segs: closed(l), role, width, arrow: 'none', dash, fill: false, hand: false }))];
  }
  if (drawn.d) {
    const segs = parsePath(drawn.d);
    return segs.length > 1 ? [path(segs)] : [];
  }
  if (drawn.tube) {
    // A vessel is one thick stroke of solid colour along its centre line, as wide on the card as the model drew it.
    let segs = typeof drawn.tube === 'string' ? parsePath(drawn.tube) : through(drawn.tube, false, false);
    if (flatten(segs).length < 2) return [];
    const met = fits && typeof drawn.tube !== 'string' ? fitStroke(flatten(segs, 20), others(), 'tube') : null;
    if (met) segs = through(simplify(met[0], 0.3), false, false);
    return [{ kind: 'path', segs, role, width: clamp(clamp(drawn.w ?? 14, 3, 80) / view.unit, 2.4, 60), arrow, dash, fill: false, hand: false }];
  }
  if (drawn.branches) return branchShapes(drawn, role, key);
  if (drawn.beads) return beadShapes(drawn, role);
  // A circle or ellipse is remembered as its part's outline too (an eyeball, then the layers lining it).
  const remember = (cx: number, cy: number, rx: number, ry: number, deg: number) => {
    const a = (deg * Math.PI) / 180;
    if (!outlines.has(partId))
      outlines.set(partId, Array.from({ length: 96 }, (_, i): Pt => {
        const t = (i / 96) * Math.PI * 2;
        const [x, y] = [rx * Math.cos(t), ry * Math.sin(t)];
        return [cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)];
      }));
  };
  if (drawn.circle) {
    const [cx, cy, r] = drawn.circle;
    if (r > 0) remember(cx, cy, r, r, 0);
    return r > 0 ? [ring(cx, cy, r, r, 0, path, key)] : [];
  }
  if (drawn.ellipse) {
    const [cx, cy, rx, ry, deg = 0] = drawn.ellipse;
    if (rx > 0 && ry > 0) remember(cx, cy, rx, ry, deg);
    return rx > 0 && ry > 0 ? [ring(cx, cy, rx, ry, deg, path, key)] : [];
  }
  if (drawn.line) {
    const [x1, y1, x2, y2] = drawn.line;
    const pieces = (fits && fitStroke([[x1, y1], [x2, y2]], others(), 'detail')) || [[[x1, y1], [x2, y2]] as Pt[]];
    return pieces.map((p): Shape => ({ kind: 'path', segs: polyline([p[0], p[p.length - 1]]), role, width, arrow, dash, fill: false }));
  }
  if (drawn.dots?.length) {
    // Dots drawn mostly inside a part (granules in a cell) all stay inside it.
    const holder = containerOf(drawn.dots, others());
    const dots = holder ? drawn.dots.filter((p) => insideOf(p, holder)) : drawn.dots;
    // Each dot is a stroke of no length with round ends: one path for all of them.
    const segs = dots.flatMap((p): Seg[] => [{ c: 'M', p }, { c: 'L', p }]);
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
export function drawPart(part: DrawingPart, index: number, labels: DrawingLabels, view: DrawingView, outlines = new Map<string, Pt[]>()): Shape[] {
  // A part with no colour of its own takes the drawing's main one: a picture in one or two colours reads as one thing.
  const role = ROLE[part.tone ?? 'alt'];
  const shapes = part.shapes.flatMap((raw, i) => {
    const drawn = DrawnShape.safeParse(raw);
    return drawn.success ? shapesOf(drawn.data, role, view, `${part.id}:${index}:${i}`, outlines, part.id) : [];
  });
  // A region of something already drawn has no shapes of its own: its label points at the spot it names.
  const points = shapes.length ? outlinePoints(shapes) : part.at ? [part.at] : [];
  if (!part.text || !points.length) return shapes;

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
  const wanted = across ? (labels.left.length <= labels.right.length ? 'left' : 'right') : nearest(points)[0] < mid ? 'left' : 'right';
  const lines = wrap(text, LABEL.px, LABEL.width, 3);
  const line = lineHeight(LABEL.px) * view.unit;
  const height = lines.length * line;
  // Its own side first; a full column sends it to the other one; with both full the part goes unlabelled. A label is
  // never put on another (owner, 2026-11-14: "the text is overlapped, and that should never happen").
  for (const side of [wanted, wanted === 'left' ? 'right' : 'left'] as const) {
    const onSide = points.filter((p) => (side === 'left' ? p[0] <= mid : p[0] >= mid));
    const target = nearest(onSide.length ? onSide : points);
    const wantedY = clamp(target[1], view.y0 + height / 2, view.y1 - height / 2);
    const y = freeSpot(labels[side], wantedY, height, view.y0, view.y1, 5 * view.unit);
    if (y === null) continue;
    labels[side].push([y - height / 2, y + height / 2]);
    const x = side === 'left' ? view.x0 - LABEL.gap * view.unit : view.x1 + LABEL.gap * view.unit;
    const words = lines.map((label, i): Shape => ({ kind: 'text', x, y: y - height / 2 + px * 0.95 + i * line, text: label, px, bold: false, anchor: side === 'left' ? 'end' : 'start', role: INK }));
    return [...shapes, ...words, leader([x + (side === 'left' ? 5 : -5) * view.unit, y], target)];
  }
  return shapes;
}

const TONES: ReadonlySet<string> = new Set(['main', 'input', 'output', 'warn', 'muted', 'accent', 'alt']);
const TONE_WORDS: Record<string, string> = { red: 'warn', pink: 'warn', blue: 'main', green: 'output', purple: 'alt', violet: 'alt', orange: 'accent', yellow: 'accent', brown: 'accent', teal: 'input', cyan: 'input', grey: 'muted', gray: 'muted', ink: 'muted', black: 'muted', dark: 'muted' };

/**
 * A centred shape with its other numbers written inside its list, the way a circle's radius is: a squircle as
 * [cx, cy, [w, h], k] or [cx, cy, w, h, k], a superformula as [cx, cy, size], a star as [cx, cy, n, outer, inner].
 * Live, 2026-11-16: a plant cell's wall written as {"squircle":["center",[380,260],6]} was dropped, and with it the
 * membrane drawn inside it, leaving two labels pointing at nothing.
 */
function compactCentre(out: Record<string, unknown>): void {
  const split = (v: unknown) => (Array.isArray(v) && v.length > 2 && typeof v[0] === 'number' && typeof v[1] === 'number' ? (v.slice(2) as unknown[]).flat() : null);
  const sq = split(out.squircle);
  if (sq && (out.squircle as unknown[]).length > 2) {
    const nums = sq.filter((x): x is number => typeof x === 'number');
    out.squircle = (out.squircle as unknown[]).slice(0, 2);
    if (out.size === undefined && nums.length) out.size = nums.length >= 2 ? [nums[0], nums[1]] : nums[0];
    if (out.k === undefined && nums.length >= 3) out.k = nums[2];
  }
  const sf = split(out.superformula);
  if (sf && (out.superformula as unknown[]).length > 2) {
    out.superformula = (out.superformula as unknown[]).slice(0, 2);
    if (out.size === undefined && typeof sf[0] === 'number') out.size = sf[0];
  }
  const st = split(out.star);
  if (st && (out.star as unknown[]).length > 2) {
    const nums = st.filter((x): x is number => typeof x === 'number');
    out.star = (out.star as unknown[]).slice(0, 2);
    if (out.n === undefined && nums.length) out.n = nums[0];
    if (out.radii === undefined && nums.length >= 3) out.radii = [nums[1], nums[2]];
  }
}

/**
 * The model's named points (its joints: where a vessel leaves a chamber, the centre of a lens) put in for their
 * names, in a part as the model wrote it: `"at":"apex"`, `"tube":["vc_top","ra_top"]`, `"circle":["lens",30]`,
 * `"line":["a","b"]`. Parts given the same point meet exactly. A name never given leaves that shape out (or the
 * part's label point, for "at"); `unknown` collects such names.
 */
export function withPoints(raw: unknown, points: ReadonlyMap<string, Pt>, unknown: Set<string>): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const part = { ...(raw as Record<string, unknown>) };
  const pt = (v: unknown): unknown => {
    // A named point written with numbers after it (["pancreas_c", 185]) is that point.
    if (Array.isArray(v) && typeof v[0] === 'string') v = v[0];
    if (typeof v !== 'string') return v;
    const p = points.get(v);
    if (!p) unknown.add(v);
    return p ? [...p] : undefined;
  };
  const list = (v: unknown) => (Array.isArray(v) ? v.map(pt) : v);
  const whole = (v: unknown) => !Array.isArray(v) || v.every((x) => x !== undefined);
  if (typeof part.at === 'string') part.at = pt(part.at);
  if (part.at === undefined) delete part.at;
  // A colour by name ("red", "ink") is the tone that draws in it; one the page has no tone for is left to the default.
  // Live, 2026-11-16: a stomach's part with "tone":"ink" was dropped whole.
  if (typeof part.tone === 'string' && !TONES.has(part.tone)) {
    const tone = TONE_WORDS[part.tone.toLowerCase()];
    if (tone) part.tone = tone;
    else delete part.tone;
  }
  const drawnShapes = Array.isArray(part.shapes) ? part.shapes.length : 0;
  if (Array.isArray(part.shapes))
    part.shapes = part.shapes
      .map((shape): unknown => {
        if (!shape || typeof shape !== 'object') return shape;
        const out = { ...(shape as Record<string, unknown>) };
        for (const key of ['outline', 'curve', 'dots', 'tube', 'beads', 'wave', 'band', 'helix'] as const) if (Array.isArray(out[key])) out[key] = list(out[key]);
        // A centre may be a point's name, alone or leading the shape's numbers (["lens", 30], like a circle).
        for (const key of ['branches', 'spiral', 'arc', 'star', 'squircle', 'superformula', 'c'] as const) {
          const v = out[key];
          if (typeof v === 'string') out[key] = pt(v);
          else if (Array.isArray(v) && typeof v[0] === 'string') {
            const c = pt(v[0]);
            out[key] = Array.isArray(c) ? [c[0], c[1], ...v.slice(1)] : undefined;
          }
        }
        compactCentre(out);
        if (Array.isArray(out.around) && typeof out.around[1] === 'string') {
          const c = pt(out.around[1]);
          out.around = Array.isArray(c) ? [out.around[0], c[0], c[1]] : undefined;
        }
        // A line, circle or ellipse may start with a point's name: ["a","b"], ["centre", r], ["centre", rx, ry, deg].
        if (Array.isArray(out.line) && out.line.length === 2) {
          const [a, b] = out.line.map(pt);
          out.line = Array.isArray(a) && Array.isArray(b) ? [a[0], a[1], b[0], b[1]] : undefined;
        }
        for (const key of ['circle', 'ellipse'] as const) {
          const v = out[key];
          if (Array.isArray(v) && typeof v[0] === 'string') {
            const c = pt(v[0]);
            out[key] = Array.isArray(c) ? [c[0], c[1], ...v.slice(1)] : undefined;
          }
        }
        const broken = ['outline', 'curve', 'dots', 'tube', 'beads', 'wave', 'band', 'helix', 'line', 'circle', 'ellipse', 'branches', 'spiral', 'arc', 'star', 'squircle', 'superformula', 'c', 'around'].some((key) => key in out && (out[key] === undefined || !whole(out[key])));
        return broken ? null : out;
      })
      .filter((shape) => shape !== null);
  // A part whose every shape was lost keeps no label: a label pointing at empty paper teaches nothing (a region,
  // drawn with no shapes on purpose, keeps its label).
  if (drawnShapes > 0 && Array.isArray(part.shapes) && part.shapes.length === 0) delete part.text;
  return part;
}
