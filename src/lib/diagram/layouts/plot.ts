/**
 * Function and data plots: curves sampled from a formula (or given points),
 * axes through the origin when it is in range, "nice" ticks, labelled
 * points, guide lines and a shaded area. Formulas are parsed with mathjs and
 * checked against an allow-list before evaluation (variable x, numbers,
 * arithmetic, common functions and constants only).
 */

import { parse, type MathNode } from 'mathjs';
import type { z } from 'zod';
import type { PlotSchema } from '../spec';
import { Sketch, ROLE, INK, type Pt, type Seg, polyline } from '../sketch';
import type { Role } from '../../drawing-engine/protocol';
import { FONT, formatScience, textWidth } from '../text';

type Plot = z.infer<typeof PlotSchema>;

const W = 460;
const H = 260;
const SAMPLES = 160;

const FUNCTIONS = new Set(['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'exp', 'log', 'log10', 'log2', 'sqrt', 'abs', 'min', 'max', 'pow', 'floor', 'ceil', 'round', 'sign', 'cbrt']);
const SYMBOLS = new Set(['x', 'pi', 'e']);

/** Compiles a y = f(x) formula, or returns null if it uses anything outside the allow-list. */
export function compileFormula(expr: string): ((x: number) => number) | null {
  let node: MathNode;
  try {
    node = parse(expr.replace(/^\s*y\s*=\s*/, '').replace(/\*\*/g, '^'));
  } catch {
    return null;
  }
  let safe = true;
  node.traverse((n: MathNode, _path: string, parent: MathNode | null) => {
    switch (n.type) {
      case 'ConstantNode':
      case 'OperatorNode':
      case 'ParenthesisNode':
        break;
      case 'FunctionNode':
        if (!FUNCTIONS.has((n as unknown as { fn: { name: string } }).fn.name)) safe = false;
        break;
      case 'SymbolNode': {
        const name = (n as unknown as { name: string }).name;
        const isCallee = parent?.type === 'FunctionNode' && (parent as unknown as { fn: MathNode }).fn === n;
        if (!isCallee && !SYMBOLS.has(name)) safe = false;
        break;
      }
      default:
        safe = false;
    }
  });
  if (!safe) return null;
  const code = node.compile();
  return (x: number) => {
    try {
      const y = code.evaluate({ x });
      return typeof y === 'number' ? y : NaN;
    } catch {
      return NaN;
    }
  };
}

/** About `count` round tick values covering [min, max]. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  const span = max - min;
  if (!(span > 0)) return [min];
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count + 1) ?? 10 * mag;
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) ticks.push(Math.abs(v) < step * 1e-9 ? 0 : +v.toPrecision(12));
  return ticks;
}

type Rect = [number, number, number, number];
type Anchor = 'start' | 'middle' | 'end';

/**
 * Places plot labels so they clear the axes' labels, tick labels and each
 * other: tries each candidate position in order and takes the first free one.
 */
class LabelPlacer {
  readonly taken: Rect[] = [];
  box(text: string, x: number, y: number, px: number, anchor: Anchor, bold = false): Rect {
    const w = textWidth(text, px, bold);
    const x0 = anchor === 'start' ? x : anchor === 'middle' ? x - w / 2 : x - w;
    return [x0 - 2, y - px * 0.85, x0 + w + 2, y + px * 0.3];
  }
  reserve(r: Rect): void {
    this.taken.push(r);
  }
  place(sketch: Sketch, part: string, text: string, px: number, candidates: { x: number; y: number; anchor: Anchor }[], role: Role = 'primary'): void {
    const free = (c: (typeof candidates)[number]) => {
      const b = this.box(text, c.x, c.y, px, c.anchor);
      return !this.taken.some((t) => b[0] < t[2] && t[0] < b[2] && b[1] < t[3] && t[1] < b[3]);
    };
    const pick = candidates.find(free) ?? candidates[0];
    this.taken.push(this.box(text, pick.x, pick.y, px, pick.anchor));
    sketch.text(part, [text], pick.x, pick.y, { px, anchor: pick.anchor, role });
  }
}

/** Distinct colours when the model left every series on the same tone. */
const SERIES_TONES = ['main', 'output', 'accent', 'alt'] as const;

const fmt = (v: number) => (Math.abs(v) >= 1e4 || (Math.abs(v) < 1e-3 && v !== 0) ? v.toExponential(0) : String(+v.toPrecision(4)));

export function layoutPlot(card: Plot, sketch: Sketch): void {
  const { min: x0, max: x1 } = card.x;
  if (!(x1 > x0)) return;

  // Sample every series.
  const samples = new Map<string, Pt[]>();
  for (const s of card.series) {
    if (s.points?.length) {
      samples.set(s.id, [...s.points].sort((a, b) => a[0] - b[0]));
    } else if (s.expr) {
      const f = compileFormula(s.expr);
      if (!f) continue;
      samples.set(s.id, Array.from({ length: SAMPLES + 1 }, (_, i) => {
        const x = x0 + ((x1 - x0) * i) / SAMPLES;
        return [x, f(x)] as Pt;
      }));
    }
  }
  const sameTone = new Set(card.series.map((s) => s.tone)).size === 1 && card.series.length > 1;
  const series = card.series
    .filter((s) => samples.has(s.id))
    .map((s, i) => (sameTone ? { ...s, tone: SERIES_TONES[i % SERIES_TONES.length] } : s));
  if (!series.length) return;
  const toneOf = new Map(series.map((s) => [s.id, s.tone]));
  const labels = new LabelPlacer();

  // y-range: given, or from the finite samples with a 10% margin (ignoring asymptote spikes beyond the 2-98% range).
  const ys = [...samples.values()].flat().map((p) => p[1]).filter(Number.isFinite).sort((a, b) => a - b);
  const markYs = card.marks.map((m) => m.y).filter((y): y is number => y !== undefined);
  const lo = Math.min(ys[Math.floor(ys.length * 0.02)] ?? 0, ...markYs);
  const hi = Math.max(ys[Math.ceil(ys.length * 0.98) - 1] ?? 1, ...markYs);
  const pad = (hi - lo || 1) * 0.1;
  const y0 = card.y.min ?? lo - pad;
  const y1 = card.y.max ?? hi + pad;
  if (!(y1 > y0)) return;

  const X = (x: number) => ((x - x0) / (x1 - x0)) * W;
  const Y = (y: number) => H - ((y - y0) / (y1 - y0)) * H;
  const axisY = y0 <= 0 && y1 >= 0 ? Y(0) : H;
  const axisX = x0 <= 0 && x1 >= 0 ? X(0) : 0;

  // Axes, ticks and axis labels.
  sketch.part('axes');
  sketch.add('axes', { kind: 'path', segs: polyline([[-6, axisY], [W + 12, axisY]]), role: 'context', width: 1.4, arrow: 'end', dash: 'solid', fill: false });
  sketch.add('axes', { kind: 'path', segs: polyline([[axisX, H + 6], [axisX, -12]]), role: 'context', width: 1.4, arrow: 'end', dash: 'solid', fill: false });
  for (const t of niceTicks(x0, x1)) {
    if (Math.abs(X(t) - axisX) < 4) continue;
    sketch.add('axes', { kind: 'path', segs: polyline([[X(t), axisY - 3], [X(t), axisY + 3]]), role: 'context', width: 1, arrow: 'none', dash: 'solid', fill: false });
    sketch.text('axes', [fmt(t)], X(t), axisY + 16, { px: FONT.note - 1, anchor: 'middle', role: 'context' });
    labels.reserve(labels.box(fmt(t), X(t), axisY + 16, FONT.note - 1, 'middle'));
  }
  for (const t of niceTicks(y0, y1, 4)) {
    if (Math.abs(Y(t) - axisY) < 4) continue;
    sketch.add('axes', { kind: 'path', segs: polyline([[axisX - 3, Y(t)], [axisX + 3, Y(t)]]), role: 'context', width: 1, arrow: 'none', dash: 'solid', fill: false });
    sketch.text('axes', [fmt(t)], axisX - 7, Y(t) + 4, { px: FONT.note - 1, anchor: 'end', role: 'context' });
    labels.reserve(labels.box(fmt(t), axisX - 7, Y(t) + 4, FONT.note - 1, 'end'));
  }
  const xLabel = formatScience(card.x.label);
  const yLabel = formatScience(card.y.label);
  sketch.text('axes', [xLabel], W + 14, axisY + 4, { px: FONT.label, anchor: 'start', bold: true });
  sketch.text('axes', [yLabel], axisX + 8, -14, { px: FONT.label, anchor: 'start', bold: true });
  labels.reserve(labels.box(xLabel, W + 14, axisY + 4, FONT.label, 'start', true));
  labels.reserve(labels.box(yLabel, axisX + 8, -14, FONT.label, 'start', true));

  // Curves: split wherever the curve leaves the visible range (asymptotes, gaps).
  for (const s of series) {
    const pts = samples.get(s.id)!;
    const segs: Seg[] = [];
    let penDown = false;
    let last: Pt | null = null;
    for (const [x, y] of pts) {
      const visible = Number.isFinite(y) && y >= y0 - (y1 - y0) * 0.02 && y <= y1 + (y1 - y0) * 0.02;
      if (!visible) {
        penDown = false;
        continue;
      }
      const p: Pt = [X(x), Y(y)];
      segs.push({ c: penDown ? 'L' : 'M', p });
      penDown = true;
      last = p;
    }
    if (!segs.length) continue;
    sketch.part(s.id, [], ['axes']);
    sketch.add(s.id, { kind: 'path', segs, role: ROLE[s.tone], width: 2.2, arrow: 'none', dash: 'solid', fill: false });
    if (s.text && last) {
      const [lx, ly] = last;
      labels.place(sketch, s.id, formatScience(s.text), FONT.label, [
        { x: lx + 8, y: ly - 8, anchor: 'start' },
        { x: lx - 6, y: ly - 10, anchor: 'end' },
        { x: lx + 8, y: ly + 18, anchor: 'start' },
        { x: lx - 6, y: ly + 20, anchor: 'end' },
        { x: lx, y: ly - 26, anchor: 'end' },
        { x: lx, y: ly + 34, anchor: 'end' },
      ]);
    }
  }

  // Shaded area under one series.
  if (card.area && samples.has(card.area.series)) {
    const { from, to } = card.area;
    const base = y0 <= 0 && y1 >= 0 ? 0 : y0;
    const under = samples.get(card.area.series)!.filter(([x, y]) => x >= Math.min(from, to) && x <= Math.max(from, to) && Number.isFinite(y));
    if (under.length > 1) {
      const pts: Pt[] = [[X(under[0][0]), Y(base)], ...under.map(([x, y]) => [X(x), Y(Math.min(y1, Math.max(y0, y)))] as Pt), [X(under[under.length - 1][0]), Y(base)]];
      const tone = toneOf.get(card.area.series) ?? 'main';
      sketch.part(card.area.id, [], [card.area.series]);
      // A filled path, not a polygon: the outline follows every sample of the curve.
      sketch.add(card.area.id, { kind: 'path', segs: [...polyline(pts), { c: 'Z' }], role: ROLE[tone], width: 1, arrow: 'none', dash: 'solid', fill: true });
      if (card.area.text) {
        const mid = under[Math.floor(under.length / 2)];
        sketch.text(card.area.id, [formatScience(card.area.text)], X(mid[0]), (Y(base) + Y(Math.min(y1, mid[1]))) / 2 + 5, { px: FONT.note, anchor: 'middle' });
      }
    }
  }

  // Guide lines (x = a, y = b).
  for (const g of card.guides) {
    sketch.part(g.id, [], ['axes']);
    if (g.x !== undefined && g.x >= x0 && g.x <= x1) {
      sketch.add(g.id, { kind: 'path', segs: polyline([[X(g.x), H], [X(g.x), 0]]), role: 'context', width: 1.2, arrow: 'none', dash: 'dashed', fill: false });
      if (g.text) labels.place(sketch, g.id, formatScience(g.text), FONT.note, [{ x: X(g.x) + 5, y: 12, anchor: 'start' }, { x: X(g.x) - 5, y: 12, anchor: 'end' }, { x: X(g.x) + 5, y: H - 6, anchor: 'start' }], 'context');
    } else if (g.y !== undefined && g.y >= y0 && g.y <= y1) {
      sketch.add(g.id, { kind: 'path', segs: polyline([[0, Y(g.y)], [W, Y(g.y)]]), role: 'context', width: 1.2, arrow: 'none', dash: 'dashed', fill: false });
      if (g.text) labels.place(sketch, g.id, formatScience(g.text), FONT.note, [{ x: W - 2, y: Y(g.y) - 6, anchor: 'end' }, { x: W - 2, y: Y(g.y) + 16, anchor: 'end' }, { x: 8, y: Y(g.y) - 6, anchor: 'start' }], 'context');
    }
  }

  // Marked points: at (x, y), on a series at x, or where two series cross (solved here, not by the model).
  for (const m of card.marks) {
    const point = resolveMark(m, samples, series[0].id);
    if (!point) continue;
    const [mx, my] = point;
    if (mx < x0 || mx > x1 || my < y0 || my > y1) continue;
    const [px, py] = [X(mx), Y(my)];
    sketch.part(m.id, [], ['axes', ...(m.series ? [m.series] : []), ...(m.cross ? [m.cross] : [])]);
    sketch.add(m.id, { kind: 'ellipse', cx: px, cy: py, rx: 4, ry: 4, role: INK, fill: true });
    labels.place(sketch, m.id, formatScience(m.text), FONT.note, [
      { x: px + 9, y: py - 9, anchor: 'start' },
      { x: px - 9, y: py - 9, anchor: 'end' },
      { x: px + 9, y: py + 19, anchor: 'start' },
      { x: px - 9, y: py + 19, anchor: 'end' },
      { x: px, y: py - 16, anchor: 'middle' },
      { x: px, y: py + 26, anchor: 'middle' },
    ]);
  }
}

/** y on a sampled series at x, by linear interpolation; NaN outside its range. */
function yAt(pts: Pt[], x: number): number {
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    if (x >= a[0] && x <= b[0]) return a[0] === b[0] ? a[1] : a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
  }
  return NaN;
}

/** Where a mark goes, in data units; for `cross`, the crossing nearest the given x (or the first). */
export function resolveMark(
  m: { x?: number; y?: number; series?: string; cross?: string },
  samples: Map<string, Pt[]>,
  fallbackSeries: string
): Pt | null {
  const a = samples.get(m.series ?? fallbackSeries);
  if (m.cross) {
    const b = samples.get(m.cross);
    if (!a || !b) return null;
    const diff = (x: number) => yAt(a, x) - yAt(b, x);
    const xs = a.map((p) => p[0]);
    const roots: number[] = [];
    for (let i = 0; i < xs.length - 1; i++) {
      let [lo, hi] = [xs[i], xs[i + 1]];
      let [dlo, dhi] = [diff(lo), diff(hi)];
      if (!Number.isFinite(dlo) || !Number.isFinite(dhi)) continue;
      if (dlo === 0) roots.push(lo);
      if (dlo * dhi >= 0) continue;
      for (let k = 0; k < 50; k++) {
        const mid = (lo + hi) / 2;
        const dm = diff(mid);
        if (dlo * dm <= 0) [hi, dhi] = [mid, dm];
        else [lo, dlo] = [mid, dm];
      }
      roots.push((lo + hi) / 2);
    }
    if (!roots.length) return null;
    const x = m.x === undefined ? roots[0] : roots.reduce((best, r) => (Math.abs(r - m.x!) < Math.abs(best - m.x!) ? r : best));
    return [x, yAt(a, x)];
  }
  if (m.x === undefined) return null;
  if (m.y !== undefined) return [m.x, m.y];
  if (!a) return null;
  const y = yAt(a, m.x);
  return Number.isFinite(y) ? [m.x, y] : null;
}
