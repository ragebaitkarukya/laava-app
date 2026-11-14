/**
 * Curves the drawing engine works out from a few numbers, so a model never has to place hundreds of points by hand
 * (owner, 2026-11-14: "introduce complex geometrical ideas ... formulas ... so that the engine can create complex
 * shapes"; a stomach, a coiled intestine and a villus edge were beyond what it could trace). Each returns the points
 * of a line on the model's canvas (x to the right, y down); layouts/drawing.ts draws them with its pen.
 *
 *   wave      a sine wave (or a zigzag) running along any line: villi, muscle fibres, sound and light waves, a coast
 *   band      a closed shape around a centre line, as wide as asked at each place along it: a stomach, a leaf, a
 *             petal, a fish, a horn, a kidney bent round an arc, any tapering organ
 *   spiral    an Archimedean spiral: a cochlea, a snail's shell, a galaxy's arm, a watch spring
 *   arc       part of a circle: a wall, a rib, an arch, a lens face, a rainbow
 *   star      points round a centre, alternately far and near: gear teeth, a star, sun rays, a petal ring
 *   squircle  a superellipse |x/a|^k + |y/b|^k = 1: from an oval (k 2) through a rounded box (k 4) to a box (k 12)
 *   polar     r = f(t) round a centre: a cardioid, a rose, a limaçon, any closed curve in polar form
 *   param     x = f(t), y = g(t): a cycloid, a Lissajous figure, a helix seen side on, a spring
 *   wavy      a wave on the edge of any of these (cristae, gyri of a brain, a cloud, a frilled membrane)
 *   meander   a tube packed back and forth inside a region with round turns: the small intestine, a convoluted
 *             tubule, a coiled gland, a river's meanders
 *   helix     one or two strands winding along a line, with rungs between: DNA, a spring, a coiled cable
 *   inset     the same closed outline again, exactly parallel inside it: the layers of an eye, a cell's wall and
 *             membrane, an artery's walls, the Earth's crust and mantle
 *   superformula  Gielis' superformula: starfish, cells, flowers, leaves, rounded gears and blobs from six numbers
 *
 * Every line is smoothed (Chaikin's corner cutting) and freed of the little loops an offset makes inside a tight bend
 * (owner, 2026-11-14: the stomach's lining was "kind of off" where it bent sharply).
 *
 * Formulas go through the same allow-list as the graphs (numbers, arithmetic, sin, cos, sqrt...): nothing else runs.
 */

import { compileFormula } from './layouts/plot';
import type { Pt } from './sketch';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
/** Points per curve: smooth on a 600-wide canvas, few enough to draw fast. */
const SAMPLES = 160;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const finite = (pts: Pt[]) => pts.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));

/** Points `step` apart (about) along a polyline, with the distance along it and the unit normal at each. */
export function resample(line: readonly Pt[], count = SAMPLES): { p: Pt; s: number; n: Pt }[] {
  const lengths = [0];
  for (let i = 1; i < line.length; i++) lengths.push(lengths[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = lengths[lengths.length - 1];
  if (total <= 0 || line.length < 2) return [];
  const out: { p: Pt; s: number; n: Pt }[] = [];
  let j = 1;
  for (let k = 0; k <= count; k++) {
    const s = (total * k) / count;
    while (j < line.length - 1 && lengths[j] < s) j++;
    const [a, b] = [line[j - 1], line[j]];
    const seg = lengths[j] - lengths[j - 1] || 1;
    const t = clamp((s - lengths[j - 1]) / seg, 0, 1);
    const [dx, dy] = [(b[0] - a[0]) / seg, (b[1] - a[1]) / seg];
    out.push({ p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], s, n: [-dy, dx] });
  }
  return out;
}

/** The forms a wave can take, each from -1 to 1 over one cycle of u. */
export const WAVE_FORMS = {
  sine: (u: number) => Math.sin(u),
  /** Straight sides, pointed peaks. */
  zigzag: (u: number) => (2 / Math.PI) * Math.asin(Math.sin(u)),
  /** A zigzag with its peaks rounded: (2/pi) asin(0.92 sin u), scaled to reach 1. */
  rounded: (u: number) => Math.asin(0.92 * Math.sin(u)) / Math.asin(0.92),
  /** Flat tops and bottoms with soft steps: tanh(4 sin u) / tanh(4). Battlements, villi, a digital signal. */
  square: (u: number) => Math.tanh(4 * Math.sin(u)) / Math.tanh(4),
  /** A slow rise and a quick soft drop: teeth of a saw, a heartbeat's sweep. */
  saw: (u: number) => {
    const f = (((u / TAU) % 1) + 1) % 1;
    return f < 0.85 ? -1 + (2 * f) / 0.85 : 1 - (2 * (f - 0.85)) / 0.15;
  },
} as const;
export type WaveForm = keyof typeof WAVE_FORMS;

/**
 * A wave along a line: `amp` either side, `count` whole waves from end to end, in a `form` (sine, zigzag, rounded,
 * square, saw); `decay` scales the amplitude by the end of the line (0.2: it dies away; 2: it grows), `phase` in
 * degrees shifts it along.
 */
export function wave(line: readonly Pt[], amp: number, count: number, form: WaveForm = 'sine', decay = 1, phase = 0): Pt[] {
  const along = smoothNormals(resample(line, Math.max(SAMPLES, Math.round(count * 32))));
  const total = along[along.length - 1]?.s ?? 0;
  if (!total) return [];
  const shape = WAVE_FORMS[form] ?? WAVE_FORMS.sine;
  return along.map(({ p, s, n }): Pt => {
    const u = s / total;
    const off = amp * (1 + (decay - 1) * u) * shape(u * count * TAU + phase * DEG);
    return [p[0] + n[0] * off, p[1] + n[1] * off];
  });
}

/**
 * The width wanted at a fraction `u` (0 to 1) along a band, from widths given evenly from end to end: a spline
 * through them (Catmull-Rom), so the width changes smoothly through each given value instead of pausing at it, which
 * left faint flat spots along the walls.
 */
function widthAt(widths: readonly number[], u: number): number {
  const n = widths.length;
  if (n === 1) return widths[0];
  const x = u * (n - 1);
  const i = Math.min(Math.floor(x), n - 2);
  const t = x - i;
  const w = (k: number) => widths[clamp(k, 0, n - 1)];
  const [p0, p1, p2, p3] = [w(i - 1), w(i), w(i + 1), w(i + 2)];
  const v = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  return Math.max(0, v);
}

/**
 * A closed shape round a centre line, `widths` wide (the whole width, given evenly from start to end): its two sides
 * follow the line at half the width each way, and a round end closes it wherever it is still wide. A stomach is a J of
 * centre line with widths [30, 70, 80, 50, 18]; a leaf a straight line with [0, 40, 0].
 */
export function band(line: readonly Pt[], widths: readonly number[]): Pt[] {
  if (!widths.length) return [];
  // A bend tighter than half the band's width folds its inner wall: the centre line is smoothed over a stretch about
  // that long first, so no bend is tighter than the walls can follow (the ends stay where they are).
  const along = smoothNormals(resample(soften(line, Math.max(...widths) / 2), SAMPLES * 2), 5);
  const total = along[along.length - 1]?.s ?? 0;
  if (!total) return [];
  const half = along.map(({ s }) => Math.max(0, widthAt(widths, s / total)) / 2);
  // Inside a bend tighter than the band is wide, an offset folds back on itself: the fold is cut out, softened (a cut
  // leaves a corner), and drawn again as a spline through its main points, so the edge is as smooth as the centre line.
  const side = (sign: number) => respline(soften(unloop(along.map(({ p, n }, i): Pt => [p[0] + n[0] * half[i] * sign, p[1] + n[1] * half[i] * sign]), false), 3), Math.max(0.6, Math.max(...half) * 0.04));
  const [left, right] = [side(1), side(-1)];
  // Each end is closed by a half circle from one wall's last point to the other's, bulging out along the line, so it
  // meets the walls exactly wherever smoothing left them (a cap drawn from the centre line crossed them, 2026-11-14).
  const cap = (from: Pt, to: Pt, out: Pt): Pt[] => {
    const c: Pt = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    const r = Math.hypot(to[0] - from[0], to[1] - from[1]) / 2;
    if (r < 0.5) return [];
    const a0 = Math.atan2(from[1] - c[1], from[0] - c[0]);
    // Round the side the line runs out of: the half way point lies along `out`.
    const turn = Math.cos(a0 + Math.PI / 2 - Math.atan2(out[1], out[0])) > 0 ? 1 : -1;
    return Array.from({ length: 9 }, (_, i): Pt => [c[0] + r * Math.cos(a0 + (turn * Math.PI * (i + 1)) / 10), c[1] + r * Math.sin(a0 + (turn * Math.PI * (i + 1)) / 10)]);
  };
  const ahead = (a: Pt, b: Pt): Pt => [b[0] - a[0], b[1] - a[1]];
  const end = cap(left[left.length - 1], right[right.length - 1], ahead(along[along.length - 2].p, along[along.length - 1].p));
  const start = cap(right[0], left[0], ahead(along[1].p, along[0].p));
  return chaikin([...left, ...end, ...right.reverse(), ...start], true, 2);
}

/** An Archimedean spiral from radius r0 to r1 in `turns` turns, starting at angle `from` (degrees, 0 to the right, 90 up). */
export function spiral(c: Pt, r0: number, r1: number, turns: number, from = 0): Pt[] {
  const steps = Math.round(clamp(turns, 0.1, 12) * 72);
  return Array.from({ length: steps + 1 }, (_, i): Pt => {
    const t = i / steps;
    const a = from * DEG + t * turns * TAU;
    const r = r0 + (r1 - r0) * t;
    return [c[0] + r * Math.cos(a), c[1] - r * Math.sin(a)];
  });
}

/** Part of a circle from angle `from` to `to` (degrees, 0 to the right, 90 up, counting anticlockwise). */
export function arc(c: Pt, r: number, from: number, to: number): Pt[] {
  const steps = Math.max(8, Math.round((Math.abs(to - from) / 360) * 96));
  return Array.from({ length: steps + 1 }, (_, i): Pt => {
    const a = (from + ((to - from) * i) / steps) * DEG;
    return [c[0] + r * Math.cos(a), c[1] - r * Math.sin(a)];
  });
}

/** `n` points round a centre at radius `outer`, with `inner` between them: a star, gear teeth, a ring of petals. */
export function star(c: Pt, n: number, outer: number, inner: number, from = 90): Pt[] {
  const k = Math.round(clamp(n, 3, 60));
  return Array.from({ length: k * 2 }, (_, i): Pt => {
    const a = from * DEG + (i * Math.PI) / k;
    const r = i % 2 ? inner : outer;
    return [c[0] + r * Math.cos(a), c[1] - r * Math.sin(a)];
  });
}

/** A superellipse w by h round a centre: |x/a|^k + |y/b|^k = 1 (k 2 an ellipse, 4 a rounded box, 12 nearly a box). */
export function squircle(c: Pt, w: number, h: number, k = 4): Pt[] {
  const e = 2 / clamp(k, 0.5, 40);
  return Array.from({ length: SAMPLES }, (_, i): Pt => {
    const a = (i / SAMPLES) * TAU;
    const [cos, sin] = [Math.cos(a), Math.sin(a)];
    return [c[0] + (w / 2) * Math.sign(cos) * Math.abs(cos) ** e, c[1] - (h / 2) * Math.sign(sin) * Math.abs(sin) ** e];
  });
}

/** r = f(t) round a centre, t from t0 to t1 (radians), y up as in maths. Null when the formula is not allowed. */
export function polar(c: Pt, formula: string, t0 = 0, t1 = TAU): Pt[] | null {
  const r = compileFormula(formula, 't');
  if (!r) return null;
  return finite(
    Array.from({ length: SAMPLES * 2 + 1 }, (_, i): Pt => {
      const t = t0 + ((t1 - t0) * i) / (SAMPLES * 2);
      const rt = r(t);
      return [c[0] + rt * Math.cos(t), c[1] - rt * Math.sin(t)];
    })
  );
}

/** x = f(t), y = g(t) from the centre c, t from t0 to t1, y up as in maths. Null when a formula is not allowed. */
export function param(c: Pt, fx: string, fy: string, t0 = 0, t1 = TAU): Pt[] | null {
  const [x, y] = [compileFormula(fx, 't'), compileFormula(fy, 't')];
  if (!x || !y) return null;
  return finite(
    Array.from({ length: SAMPLES * 2 + 1 }, (_, i): Pt => {
      const t = t0 + ((t1 - t0) * i) / (SAMPLES * 2);
      return [c[0] + x(t), c[1] - y(t)];
    })
  );
}

/** The same line with a wave on it, `amp` out and in, `count` waves round (or along) it. */
export function wavy(line: readonly Pt[], amp: number, count: number, closed: boolean, form: WaveForm = 'sine'): Pt[] {
  const ring = closed ? [...line, line[0]] : line;
  const out = wave(ring, amp, closed ? Math.max(1, Math.round(count)) : count, form);
  return closed ? out.slice(0, -1) : out;
}

/** Turns a point about a centre by `angle` radians (anticlockwise on the page). */
export function turn(p: Pt, c: Pt, angle: number): Pt {
  const [dx, dy] = [p[0] - c[0], p[1] - c[1]];
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return [c[0] + dx * cos + dy * sin, c[1] - dx * sin + dy * cos];
}

/** Normals averaged over a few neighbours either side, so an offset does not jitter where the line turns. */
function smoothNormals(along: { p: Pt; s: number; n: Pt }[], reach = 3): { p: Pt; s: number; n: Pt }[] {
  return along.map((a, i) => {
    let [x, y] = [0, 0];
    for (let k = Math.max(0, i - reach); k <= Math.min(along.length - 1, i + reach); k++) [x, y] = [x + along[k].n[0], y + along[k].n[1]];
    const l = Math.hypot(x, y) || 1;
    return { ...a, n: [x / l, y / l] };
  });
}

/** Where segments a-b and c-d cross, if they do. */
function crossing(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
  const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
  return t > 0 && t < 1 && u > 0 && u < 1 ? [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] : null;
}

/**
 * A line with its small loops cut out: where it crosses itself within a short stretch (an offset folding back inside
 * a tight bend), the loop between the two crossing segments goes and the crossing point stays.
 */
export function unloop(pts: Pt[], closed: boolean, window = 60): Pt[] {
  const out = [...pts];
  for (let i = 0; i < out.length - 3; i++) {
    for (let j = Math.min(out.length - 2, i + window); j >= i + 2; j--) {
      if (closed && i === 0 && j === out.length - 2) continue;
      const hit = crossing(out[i], out[i + 1], out[j], out[j + 1]);
      if (hit) {
        out.splice(i + 1, j - i, hit);
        break;
      }
    }
  }
  return out;
}

/** Chaikin's corner cutting, `passes` times: each corner replaced by points a quarter and three quarters along. */
export function chaikin(pts: Pt[], closed: boolean, passes = 1): Pt[] {
  let line = pts;
  for (let pass = 0; pass < passes; pass++) {
    const next: Pt[] = closed ? [] : [line[0]];
    const n = line.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const [a, b] = [line[i], line[(i + 1) % n]];
      next.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]], [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
    }
    if (!closed) next.push(line[n - 1]);
    line = next;
  }
  return line;
}

/** Twice the signed area of a closed line: positive when it runs clockwise on the page (y down). */
function area2(pts: readonly Pt[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [a, b] = [pts[i], pts[(i + 1) % pts.length]];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum;
}

/** The same closed outline again, `by` inside it (outside for a negative `by`), exactly parallel and without folds. */
export function inset(outline: readonly Pt[], by: number): Pt[] {
  const ring = [...outline, outline[0]];
  const along = smoothNormals(resample(ring, SAMPLES * 2)).slice(0, -1);
  // Normals point to the left of travel; on a clockwise line (on the page) that is inside.
  const inward = area2(outline) > 0 ? 1 : -1;
  const moved = along.map(({ p, n }): Pt => [p[0] + n[0] * by * inward, p[1] + n[1] * by * inward]);
  return chaikin(unloop(moved, true), true, 1);
}

/**
 * A tube's centre line packed back and forth inside the box [x, y, w, h], `rows` runs across it joined by round
 * turns, with a gentle wobble so it reads as a living gut rather than a pipe. Drawn as a band, it is the small
 * intestine; with one end where the stomach's outlet is, it continues from it.
 */
export function meander(box: readonly [number, number, number, number], rows: number, wobble = 0.35): Pt[] {
  const [x, y, w, h] = box;
  const n = Math.round(clamp(rows, 2, 16));
  const gap = h / n;
  const r = gap / 2;
  const line: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const cy = y + gap * (i + 0.5);
    const leftToRight = i % 2 === 0;
    const [from, to] = leftToRight ? [x + r, x + w - r] : [x + w - r, x + r];
    for (let k = 0; k <= 24; k++) {
      const f = k / 24;
      const px = from + (to - from) * f;
      line.push([px, cy + Math.sin(f * TAU * 2 + i) * gap * 0.18 * wobble]);
    }
    if (i < n - 1) {
      // A round turn down to the next run, on the side it reached.
      const cx = to;
      const side = leftToRight ? 1 : -1;
      for (let k = 1; k < 12; k++) {
        const a = -Math.PI / 2 + (Math.PI * k) / 12;
        line.push([cx + side * r * Math.cos(a), cy + r + r * Math.sin(a)]);
      }
    }
  }
  return chaikin(line, false, 1);
}

/**
 * One or two strands winding round a line through points, `turns` times, `amp` either side; with two strands, the
 * second half a turn behind, and rungs between them at every `rungs`th of a turn (DNA's base pairs). Lines in drawing
 * order: the strands, then each rung.
 */
export function helix(line: readonly Pt[], amp: number, turns: number, strands = 2, rungs = 0): Pt[][] {
  const first = wave(line, amp, turns, 'sine', 1, 0);
  if (strands < 2) return [first];
  const second = wave(line, amp, turns, 'sine', 1, 180);
  const out: Pt[][] = [first, second];
  const count = Math.round(clamp(turns * rungs, 0, 80));
  for (let k = 1; k < count; k++) {
    const i = Math.round((k / count) * (first.length - 1));
    out.push([first[i], second[i]]);
  }
  return out;
}

/**
 * Gielis' superformula round a centre, `size` across its widest:
 * r(t) = (|cos(m t / 4)|^n2 + |sin(m t / 4)|^n3)^(-1/n1). m is how many lobes (5 a starfish, 6 a flower, 0 a circle);
 * n1, n2, n3 how round or pinched they are ([1,1,1] soft lobes, [0.3,0.3,0.3] a spiky star, [2,8,8] a rounded square).
 */
export function superformula(c: Pt, size: number, m: number, n: readonly [number, number, number], from = 90): Pt[] {
  const [n1, n2, n3] = n.map((v) => clamp(v, 0.05, 60));
  const raw = Array.from({ length: SAMPLES * 2 }, (_, i) => {
    const t = (i / (SAMPLES * 2)) * TAU;
    const r = (Math.abs(Math.cos((m * t) / 4)) ** n2 + Math.abs(Math.sin((m * t) / 4)) ** n3) ** (-1 / n1);
    return { t, r: Number.isFinite(r) ? r : 0 };
  });
  const most = Math.max(...raw.map((p) => p.r)) || 1;
  return raw.map(({ t, r }): Pt => {
    const a = t + from * DEG;
    const rr = (r / most) * (size / 2);
    return [c[0] + rr * Math.cos(a), c[1] - rr * Math.sin(a)];
  });
}

/**
 * The fewest of a line's points that keep it within `tolerance` of where it was (Ramer-Douglas-Peucker): a smooth
 * curve worked out as hundreds of points is drawn from a few dozen, so a part stays well inside the protocol's line
 * limit (8 KB; a stomach and a coiled intestine of every point went over it, 2026-11-14).
 */
export function simplify(pts: Pt[], tolerance = 0.25): Pt[] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = pts[a];
    const [dx, dy] = [pts[b][0] - ax, pts[b][1] - ay];
    const len = Math.hypot(dx, dy) || 1;
    let [far, at] = [0, -1];
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / len;
      if (d > far) [far, at] = [d, i];
    }
    if (far > tolerance && at > 0) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** A closed line simplified: split at the point farthest from its start (a closed line's ends meet, so it has no chord to measure from). */
export function simplifyClosed(pts: Pt[], tolerance = 0.25): Pt[] {
  if (pts.length < 4) return pts;
  let far = 1;
  for (let i = 1; i < pts.length; i++) if (Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]) > Math.hypot(pts[far][0] - pts[0][0], pts[far][1] - pts[0][1])) far = i;
  return [...simplify(pts.slice(0, far + 1), tolerance), ...simplify([...pts.slice(far), pts[0]], tolerance).slice(1, -1)];
}

/** A Catmull-Rom spline through points, `per` points to each span: smooth, and through every point. */
export function spline(pts: readonly Pt[], closed: boolean, per = 10): Pt[] {
  const n = pts.length;
  if (n < 3) return [...pts];
  const at = (i: number) => (closed ? pts[(i + n) % n] : pts[clamp(i, 0, n - 1)]);
  const out: Pt[] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per;
      const [t2, t3] = [t * t, t * t * t];
      out.push([0, 1].map((d) => 0.5 * (2 * p1[d] + (-p0[d] + p2[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2 + (-p0[d] + 3 * p1[d] - 3 * p2[d] + p3[d]) * t3)) as Pt);
    }
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}

/** A line's small ripples taken out: only its main points (within `tolerance`), and a spline back through them. */
export function respline(pts: Pt[], tolerance = 0.8): Pt[] {
  return spline(simplify(pts, tolerance), false, 8);
}

/**
 * A line smoothed over `reach` of its own length either side (a moving average along it), its two ends held where
 * they are: bends tighter than about `reach` are rounded out, the line's course is kept.
 */
export function soften(line: readonly Pt[], reach: number): Pt[] {
  const along = resample(line, SAMPLES * 2);
  const total = along[along.length - 1]?.s ?? 0;
  if (!total || reach <= 0) return along.map((a) => a.p);
  const step = total / (along.length - 1);
  const k = Math.max(1, Math.round(reach / step));
  return along.map((_, i) => {
    // Near an end the stretch shrinks to what lies between the point and that end, so the end itself stays put.
    const r = Math.min(k, i, along.length - 1 - i);
    let [x, y] = [0, 0];
    for (let j = i - r; j <= i + r; j++) [x, y] = [x + along[j].p[0], y + along[j].p[1]];
    return [x / (2 * r + 1), y / (2 * r + 1)] as Pt;
  });
}

/**
 * A closed line drawn again from the first `harmonics` terms of its Fourier series (the line resampled evenly along
 * its length, as complex numbers): its overall form kept exactly, the small wobbles a hand-placed outline has taken
 * out (owner, 2026-11-14: a model's freehand eyeball came out lumpy). Few harmonics give a smooth blob, more keep
 * finer features such as a stomach's notch.
 */
export function fourierSmooth(pts: readonly Pt[], harmonics: number, samples = 256): Pt[] {
  const along = resample([...pts, pts[0]], samples).slice(0, -1).map((a) => a.p);
  const n = along.length;
  if (n < 8) return [...pts];
  const k = Math.round(clamp(harmonics, 1, Math.floor(n / 2) - 1));
  const coefficients: { k: number; re: number; im: number }[] = [];
  for (let f = -k; f <= k; f++) {
    let [re, im] = [0, 0];
    for (let i = 0; i < n; i++) {
      const a = (-TAU * f * i) / n;
      const [x, y] = along[i];
      re += x * Math.cos(a) - y * Math.sin(a);
      im += x * Math.sin(a) + y * Math.cos(a);
    }
    coefficients.push({ k: f, re: re / n, im: im / n });
  }
  return Array.from({ length: n }, (_, i): Pt => {
    let [x, y] = [0, 0];
    for (const c of coefficients) {
      const a = (TAU * c.k * i) / n;
      x += c.re * Math.cos(a) - c.im * Math.sin(a);
      y += c.re * Math.sin(a) + c.im * Math.cos(a);
    }
    return [x, y];
  });
}

/**
 * The exact ellipse a closed line nearly is, or null when it is not one (no point more than `tolerance` of the way
 * off it). An eyeball, a cell, a nucleus or a planet traced by hand comes out as the true oval it was meant to be.
 */
export function nearEllipse(pts: readonly Pt[], tolerance = 0.12): Pt[] | null {
  const along = resample([...pts, pts[0]], 180).slice(0, -1).map((a) => a.p);
  const n = along.length;
  if (n < 12) return null;
  const [cx, cy] = [along.reduce((s, p) => s + p[0], 0) / n, along.reduce((s, p) => s + p[1], 0) / n];
  let [sxx, syy, sxy] = [0, 0, 0];
  for (const [x, y] of along) [sxx, syy, sxy] = [sxx + (x - cx) ** 2, syy + (y - cy) ** 2, sxy + (x - cx) * (y - cy)];
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const [u, v]: Pt[] = [[Math.cos(angle), Math.sin(angle)], [-Math.sin(angle), Math.cos(angle)]];
  const local = along.map(([x, y]): Pt => [(x - cx) * u[0] + (y - cy) * u[1], (x - cx) * v[0] + (y - cy) * v[1]]);
  const a = Math.max(...local.map((p) => Math.abs(p[0])));
  const b = Math.max(...local.map((p) => Math.abs(p[1])));
  if (a < 1 || b < 1) return null;
  const off = Math.max(...local.map(([x, y]) => Math.abs(Math.sqrt((x / a) ** 2 + (y / b) ** 2) - 1)));
  if (off > tolerance) return null;
  return Array.from({ length: 160 }, (_, i): Pt => {
    const t = (i / 160) * TAU;
    const [x, y] = [a * Math.cos(t), b * Math.sin(t)];
    return [cx + x * u[0] + y * v[0], cy + x * u[1] + y * v[1]];
  });
}

/**
 * An open line that runs alongside a closed outline at a steady distance (a layer drawn freehand: the retina inside
 * an eyeball, a membrane inside a cell wall), redrawn as the exactly parallel stretch of that outline at that
 * distance, from where it starts to where it ends. Null when it does not run alongside any of `outlines`.
 */
export function asLayer(line: readonly Pt[], outlines: readonly Pt[][]): Pt[] | null {
  const samples = resample([...line], 40).map((a) => a.p);
  if (samples.length < 3) return null;
  for (const outline of outlines) {
    const ring = smoothNormals(resample([...outline, outline[0]], 240)).slice(0, -1);
    if (ring.length < 12) continue;
    const inward = area2(outline) > 0 ? 1 : -1;
    const size = Math.sqrt(Math.abs(area2(outline)) / 2);
    const nearest = (p: Pt) => {
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < ring.length; i++) {
        const d = Math.hypot(ring[i].p[0] - p[0], ring[i].p[1] - p[1]);
        if (d < bestD) [best, bestD] = [i, d];
      }
      const r = ring[best];
      return { i: best, d: ((p[0] - r.p[0]) * r.n[0] + (p[1] - r.p[1]) * r.n[1]) * inward };
    };
    const hits = samples.map(nearest);
    const depths = hits.map((h) => h.d).sort((a, b) => a - b);
    const depth = depths[Math.floor(depths.length / 2)];
    const spread = Math.max(...hits.map((h) => Math.abs(h.d - depth)));
    if (Math.abs(depth) > size * 0.3 || spread > Math.max(3, Math.abs(depth) * 0.45)) continue;
    // The stretch of the parallel layer from the line's start to its end, going the way its middle goes.
    const layer = Math.abs(depth) < 0.5 ? ring.map((r) => r.p) : inset(ring.map((r) => r.p), depth);
    const at = (p: Pt) => layer.reduce((best, q, i) => (Math.hypot(q[0] - p[0], q[1] - p[1]) < Math.hypot(layer[best][0] - p[0], layer[best][1] - p[1]) ? i : best), 0);
    const [from, to, mid] = [at(samples[0]), at(samples[samples.length - 1]), at(samples[Math.floor(samples.length / 2)])];
    const n = layer.length;
    const forward = (b: number) => (b - from + n) % n;
    const way = forward(mid) <= forward(to) ? 1 : -1;
    const out: Pt[] = [];
    for (let i = from; ; i = (i + way + n) % n) {
      out.push(layer[i]);
      if (i === to || out.length > n) break;
    }
    return out.length > 2 ? out : null;
  }
  return null;
}

/**
 * The line `depth` inside a closed outline (outside for a negative depth), exactly parallel to it, over the angles
 * `from` to `to` round its centre (degrees, 0 to the right, 90 up, anticlockwise): the retina lining the back of an
 * eyeball, the enamel over a tooth, a wall of the heart, the Earth's crust. A whole ring when from and to meet.
 */
export function layerOf(outline: readonly Pt[], depth: number, from = 0, to = 360): Pt[] {
  const ring = Math.abs(depth) < 0.5 ? resample([...outline, outline[0]], 240).slice(0, -1).map((a) => a.p) : inset([...outline], depth);
  const [cx, cy] = [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
  const angle = (p: Pt) => ((Math.atan2(-(p[1] - cy), p[0] - cx) * 180) / Math.PI + 360) % 360;
  const start = ((from % 360) + 360) % 360;
  const sweep = (((to - from) % 360) + 360) % 360 || 360;
  const inside = (p: Pt) => ((angle(p) - start + 360) % 360) <= sweep;
  // Walk the ring anticlockwise (on the page) from the point nearest `from`, keeping what lies within the sweep.
  const ccw = area2(ring) < 0;
  const ordered = ccw ? ring : [...ring].reverse();
  const first = ordered.reduce((best, p, i) => (((angle(p) - start + 360) % 360) < ((angle(ordered[best]) - start + 360) % 360) ? i : best), 0);
  const out: Pt[] = [];
  for (let k = 0; k < ordered.length; k++) {
    const p = ordered[(first + k) % ordered.length];
    if (!inside(p)) break;
    out.push(p);
  }
  return out;
}

/** Whether `p` lies inside the closed outline (even-odd rule). */
export function insideOf(p: Pt, outline: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [[xi, yi], [xj, yj]] = [outline[i], outline[j]];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The point of a closed outline's edge nearest to `p`, and how far away it is. */
export function nearestOnEdge(p: Pt, outline: readonly Pt[]): { p: Pt; d: number } {
  let best: { p: Pt; d: number } = { p: outline[0], d: Infinity };
  for (let i = 0; i < outline.length; i++) {
    const [a, b] = [outline[i], outline[(i + 1) % outline.length]];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const len2 = dx * dx + dy * dy;
    const u = len2 ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2, 0, 1) : 0;
    const q: Pt = [a[0] + u * dx, a[1] + u * dy];
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d < best.d) best = { p: q, d };
  }
  return best;
}

const lengthOf = (pts: readonly Pt[]) => pts.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
const areaOf = (outline: readonly Pt[]) => Math.abs(area2(outline)) / 2;
/** Where the step a -> b crosses the outline's edge (b itself if no crossing is found). */
function edgeCrossing(a: Pt, b: Pt, outline: readonly Pt[]): Pt {
  for (let i = 0; i < outline.length; i++) {
    const hit = crossing(a, b, outline[i], outline[(i + 1) % outline.length]);
    if (hit) return hit;
  }
  return b;
}

/** The smallest of the outlines holding more than half of `pts`: the part these points are drawn in. */
export function containerOf(pts: readonly Pt[], outlines: readonly (readonly Pt[])[]): readonly Pt[] | null {
  let best: readonly Pt[] | null = null;
  for (const outline of outlines) {
    if (outline.length < 3 || pts.filter((p) => insideOf(p, outline)).length * 2 <= pts.length) continue;
    if (!best || areaOf(outline) < areaOf(best)) best = outline;
  }
  return best;
}

/** The stretches of an (evenly sampled) line that lie inside the outline, each ending exactly on its edge. */
function runsInside(pts: readonly Pt[], outline: readonly Pt[]): Pt[][] {
  const runs: Pt[][] = [];
  let run: Pt[] = [];
  pts.forEach((p, i) => {
    const now = insideOf(p, outline);
    if (i && now !== insideOf(pts[i - 1], outline)) {
      const edge = edgeCrossing(pts[i - 1], p, outline);
      if (now) run = [edge];
      else {
        run.push(edge);
        if (run.length > 1) runs.push(run);
        run = [];
      }
    }
    if (now) run.push(p);
  });
  if (run.length > 1) runs.push(run);
  return runs;
}

/**
 * How a stroke meets what was drawn before it (other parts' closed outlines), the way parts meet in a textbook
 * figure, whatever small slips a model made in its arithmetic (2026-11-14, gemini-3.6-flash: folds of a stomach's
 * lining ran out over its edge, an iris stuck out of the eyeball, a cornea floated off it, an optic nerve began in
 * the middle of the eye):
 *   detail  a stroke drawn mostly inside a part (folds, a flap, a fibre) keeps only what lies inside it;
 *   cap     a dome or bulge drawn just off a part, bulging away from it (a cornea), is moved until its ends sit on
 *           the part's edge; one drawn mostly inside is detail;
 *   tube    a vessel, duct or nerve that leaves a part starts (or ends) at its edge, not inside it.
 * The stroke's pieces come back, never less than 40% of it; null when no rule applies (the stroke stays as drawn).
 */
export function fitStroke(line: readonly Pt[], outlines: readonly (readonly Pt[])[], fit: 'detail' | 'cap' | 'tube'): Pt[][] | null {
  const length = lengthOf(line);
  if (line.length < 2 || length < 2 || !outlines.length) return null;
  const pts = resample(line, Math.max(24, Math.ceil(length / 2))).map((a) => a.p);
  const [first, last] = [pts[0], pts[pts.length - 1]];

  if (fit === 'tube') {
    let out = pts;
    for (const end of [0, 1]) {
      const from = end ? [...out].reverse() : out;
      const holder = outlines.filter((o) => o.length > 2 && insideOf(from[0], o)).sort((a, b) => areaOf(a) - areaOf(b))[0];
      if (!holder || from.filter((p) => insideOf(p, holder)).length * 2 >= from.length) continue;
      const exit = from.findIndex((p) => !insideOf(p, holder));
      const cut = [edgeCrossing(from[exit - 1], from[exit], holder), ...from.slice(exit)];
      out = end ? cut.reverse() : cut;
    }
    return out !== pts && lengthOf(out) >= length * 0.4 ? [out] : null;
  }

  const outside = outlines.filter((o) => o.length > 2);
  if (fit === 'cap' && !outside.some((o) => insideOf(first, o) || insideOf(last, o))) {
    const mid: Pt = [(first[0] + last[0]) / 2, (first[1] + last[1]) / 2];
    const gap = (o: readonly Pt[]) => Math.max(nearestOnEdge(first, o).d, nearestOnEdge(last, o).d);
    const near = outside.filter((o) => gap(o) > 1 && gap(o) <= Math.sqrt(areaOf(o) / Math.PI) * 0.6).sort((a, b) => gap(a) - gap(b))[0];
    if (near) {
      const target = nearestOnEdge(mid, near).p;
      const reach = Math.hypot(target[0] - mid[0], target[1] - mid[1]);
      const dir: Pt = reach ? [(target[0] - mid[0]) / reach, (target[1] - mid[1]) / reach] : [0, 0];
      // A cap bulges away from what it sits on: its farthest point from its chord lies on the far side.
      const chord = Math.hypot(last[0] - first[0], last[1] - first[1]) || 1;
      const offChord = (p: Pt) => Math.abs((p[0] - first[0]) * (last[1] - first[1]) - (p[1] - first[1]) * (last[0] - first[0])) / chord;
      const apex = pts.reduce((best, p) => (offChord(p) > offChord(best) ? p : best));
      if (reach && (apex[0] - mid[0]) * dir[0] + (apex[1] - mid[1]) * dir[1] < 0) {
        const on = (p: Pt) => insideOf(p, near) || nearestOnEdge(p, near).d <= 1;
        for (let t = 0.5; t <= gap(near) * 1.5 + 2; t += 0.5) {
          const move = (p: Pt): Pt => [p[0] + dir[0] * t, p[1] + dir[1] * t];
          if (on(move(first)) && on(move(last))) return [line.map((p) => move([p[0], p[1]]))];
        }
      }
    }
    return null;
  }

  const holder = containerOf(pts, outside);
  if (!holder || pts.every((p) => insideOf(p, holder))) return null;
  const runs = runsInside(pts, holder);
  return runs.reduce((sum, run) => sum + lengthOf(run), 0) >= length * 0.4 ? runs : null;
}
