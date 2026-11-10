/**
 * Coordinate geometry, vectors, force diagrams, trajectories and ray
 * diagrams. The model gives points in mathematical units (a 3-4-5 triangle
 * is [0,0],[4,0],[0,3]); this layout scales them uniformly with y pointing
 * up, so proportions and angles are exact.
 *
 * Strokes are drawn first and registered as obstacles; then every label is
 * placed where it is clear of the strokes and of the labels before it (see
 * labels.ts). Arrows that share a tip therefore get separate labels instead
 * of one printed over the other, and a label repeated on nearby parts is
 * written once.
 *
 * A `box` is a body (a block, a cart, a mass); arrows that start at its
 * centre start at its edge instead, as in a force diagram.
 */

import type { z } from 'zod';
import type { GeometrySchema } from '../spec';
import type { Role } from '../../drawing-engine/protocol';
import { Sketch, ROLE, type Pt, type Seg, polyline } from '../sketch';
import { FONT, formatScience, textWidth } from '../text';
import { LabelPlacer, around, beside, type Candidate } from '../labels';

type Geometry = z.infer<typeof GeometrySchema>;

const MAX_W = 420;
const MAX_H = 270;
/** A label is not repeated within this distance (px) of itself, nor written more than twice on a card. */
const REPEAT_DISTANCE = 70;
/** Symbols (F, O, 2F) may recur as often as the figure needs, just not at the same spot. */
const SYMBOL_LENGTH = 3;
/** Conventional point names (A, B, O, P', A1) are written; working names (mid, f2, top) are not. */
const POINT_NAME = /^[A-Z][0-9']?$/;

interface LabelRequest {
  part: string;
  text: string;
  px: number;
  bold: boolean;
  role: Role;
  /** Where the label belongs, for the repeat check. */
  anchor: Pt;
  candidates: Candidate[];
}

export function layoutGeometry(card: Geometry, sketch: Sketch): void {
  // A shape may give a coordinate inline ("5,1.8") where a point name belongs; treat it as an unnamed point.
  const points: Record<string, Pt> = { ...card.points };
  for (const s of card.shapes)
    for (const ref of s.pts) {
      const m = points[ref] ? null : /^\s*\(?\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)?\s*$/.exec(ref);
      if (m) points[ref] = [Number(m[1]), Number(m[2])];
    }
  const names = Object.keys(points);
  if (!names.length) return;
  const raw = names.map((n) => points[n]);
  // Circles, bodies and lenses extend beyond their centre; include them in the frame.
  const extents: Pt[] = [...raw];
  for (const s of card.shapes) {
    const c = points[s.pts[0]];
    if (!c) continue;
    if (s.type === 'circle' && s.r) extents.push([c[0] - s.r, c[1] - s.r], [c[0] + s.r, c[1] + s.r]);
    if (s.type === 'box') {
      const [hw, hh] = [(s.w ?? s.r ?? 1) / 2, (s.h ?? s.r ?? 0.7) / 2];
      extents.push([c[0] - hw, c[1] - hh], [c[0] + hw, c[1] + hh]);
    }
    if (s.type === 'lens' && s.h) extents.push([c[0], c[1] - s.h / 2], [c[0], c[1] + s.h / 2]);
  }
  const xs = extents.map((p) => p[0]);
  const ys = extents.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.min(MAX_W / (maxX - minX || 1), MAX_H / (maxY - minY || 1));
  const P = (p: Pt): Pt => [(p[0] - minX) * k, (maxY - p[1]) * k];
  const at = (name: string): Pt | undefined => (points[name] ? P(points[name]) : undefined);
  const centroid: Pt = [raw.reduce((s, p) => s + P(p)[0], 0) / raw.length, raw.reduce((s, p) => s + P(p)[1], 0) / raw.length];

  // Bodies, by their centre point: arrows leaving a centre start at the body's edge.
  const bodies = new Map<string, { hw: number; hh: number }>();
  for (const s of card.shapes) {
    if (s.type === 'box' && points[s.pts[0]]) bodies.set(s.pts[0], { hw: ((s.w ?? s.r ?? 1) / 2) * k, hh: ((s.h ?? s.r ?? 0.7) / 2) * k });
  }
  /** An arrow leaving a body's centre: it starts at the body's edge; one too short to reach the edge is moved out whole. */
  const leaveBody = (name: string, from: Pt, to: Pt): [Pt, Pt] => {
    const body = bodies.get(name);
    if (!body) return [from, to];
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    if (!dx && !dy) return [from, to];
    const t = Math.min(dx ? body.hw / Math.abs(dx) : Infinity, dy ? body.hh / Math.abs(dy) : Infinity);
    const edge: Pt = [from[0] + dx * t, from[1] + dy * t];
    return t < 1 ? [edge, to] : [edge, [edge[0] + dx, edge[1] + dy]];
  };

  const physical = card.shapes.some((s) => s.type === 'arrow' || s.type === 'curve' || s.type === 'lens' || s.type === 'box');
  const placer = new LabelPlacer();
  const pointNames: LabelRequest[] = [];
  const labels: LabelRequest[] = [];
  const named = new Set<string>();
  const namePoints = (part: string, pts: string[]) => {
    for (const name of pts) {
      const p = at(name);
      if (!p || named.has(name) || !POINT_NAME.test(name)) continue;
      named.add(name);
      pointNames.push({ part, text: name, px: FONT.label, bold: true, role: 'primary', anchor: p, candidates: around(p, unit(p, centroid), 12, FONT.label) });
    }
  };
  const label = (part: string, text: string, anchor: Pt, candidates: Candidate[], opts: { px?: number; bold?: boolean } = {}) =>
    labels.push({ part, text: formatScience(text), px: opts.px ?? FONT.label, bold: opts.bold ?? false, role: 'primary', anchor, candidates });
  const strokeLine = (pts: Pt[]) => pts.slice(1).forEach((p, i) => placer.reserveLine(pts[i], p));

  // 1. Strokes.
  for (const shape of card.shapes) {
    const pts = shape.pts.map(at);
    if (pts.some((p) => !p)) continue;
    const ps = pts as Pt[];
    const role = ROLE[shape.tone];
    const dash = shape.dashed ? 'dashed' : 'solid';
    sketch.part(shape.id);

    switch (shape.type) {
      case 'segment':
      case 'arrow': {
        if (ps.length < 2) break;
        const isArrow = shape.type === 'arrow';
        const [start, end] = isArrow ? leaveBody(shape.pts[0], ps[0], ps[1]) : [ps[0], ps[1]];
        sketch.add(shape.id, { kind: 'path', segs: polyline([start, end]), role, width: isArrow ? 2.4 : 2, arrow: isArrow ? 'end' : 'none', dash, fill: false });
        strokeLine([start, end]);
        if (shape.text) {
          const mid: Pt = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2];
          const u = unit(end, start);
          let n: Pt = [-u[1], u[0]];
          if ((mid[0] - centroid[0]) * n[0] + (mid[1] - centroid[1]) * n[1] < 0) n = [-n[0], -n[1]];
          const along = (t: number): Pt => [start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t];
          const sides = [0.5, 0.7, 0.3].flatMap((t) => [beside(along(t), n, 10, FONT.label), beside(along(t), [-n[0], -n[1]], 10, FONT.label)]);
          // A force or velocity is named at its tip; a side is named at its middle, outside the figure.
          if (isArrow) label(shape.id, shape.text, end, [...around(end, u, 9, FONT.label).slice(0, 5), ...sides, ...around(end, u, 9, FONT.label).slice(5)], { bold: true });
          else label(shape.id, shape.text, mid, [...sides, ...around(mid, n, 22, FONT.label)]);
        }
        break;
      }
      case 'curve': {
        if (ps.length < 2) break;
        const line = smooth(ps);
        sketch.add(shape.id, { kind: 'path', segs: polyline(line), role, width: 2.2, arrow: 'none', dash, fill: false });
        strokeLine(line);
        if (shape.text) {
          // Beside the curve, on its outer side; a quarter of the way along first, so the apex stays free for what happens there.
          const spots = [0.28, 0.72, 0.5, 0.12, 0.88].map((t) => {
            const i = Math.min(line.length - 2, Math.max(1, Math.round(t * (line.length - 1))));
            const tangent = unit(line[i + 1], line[i - 1]);
            let n: Pt = [-tangent[1], tangent[0]];
            if ((line[i][0] - centroid[0]) * n[0] + (line[i][1] - centroid[1]) * n[1] < 0) n = [-n[0], -n[1]];
            return { p: line[i], n };
          });
          label(shape.id, shape.text, spots[0].p, [...spots.map((s) => beside(s.p, s.n, 9, FONT.label)), ...spots.flatMap((s) => around(s.p, s.n, 9, FONT.label))]);
        }
        break;
      }
      case 'box': {
        const body = bodies.get(shape.pts[0])!;
        const c = ps[0];
        sketch.add(shape.id, { kind: 'rect', x: c[0] - body.hw, y: c[1] - body.hh, w: body.hw * 2, h: body.hh * 2, radius: 6, role, fill: true });
        if (shape.text) {
          const text = formatScience(shape.text);
          const fits = textWidth(text, FONT.label) <= body.hw * 2 - 10 && FONT.label <= body.hh * 2 - 4;
          // Inside when it fits (and then nothing else may print there); otherwise beside the body.
          const inside: Candidate = { x: c[0], y: c[1] + 5, anchor: 'middle' };
          const outside = [beside([c[0], c[1] - body.hh], [0, -1], 6, FONT.label), beside([c[0], c[1] + body.hh], [0, 1], 6, FONT.label), beside([c[0] + body.hw, c[1]], [1, 0], 8, FONT.label), beside([c[0] - body.hw, c[1]], [-1, 0], 8, FONT.label)];
          label(shape.id, shape.text, c, fits ? [inside, ...outside] : outside);
        }
        const [x0, y0, x1, y1] = [c[0] - body.hw, c[1] - body.hh, c[0] + body.hw, c[1] + body.hh];
        strokeLine([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]);
        break;
      }
      case 'polygon': {
        if (ps.length < 3) break;
        sketch.add(shape.id, { kind: 'poly', pts: ps, closed: true, role, fill: shape.fill ?? false });
        strokeLine([...ps, ps[0]]);
        if (shape.text) {
          const c: Pt = [ps.reduce((s, p) => s + p[0], 0) / ps.length, ps.reduce((s, p) => s + p[1], 0) / ps.length];
          const top = Math.min(...ps.map((p) => p[1]));
          const bottom = Math.max(...ps.map((p) => p[1]));
          label(shape.id, shape.text, c, [{ x: c[0], y: c[1] + 5, anchor: 'middle' }, beside([c[0], top], [0, -1], 8, FONT.label), beside([c[0], bottom], [0, 1], 8, FONT.label), ...around(c, [0, -1], 20, FONT.label)]);
        }
        break;
      }
      case 'circle': {
        if (!shape.r) break;
        const r = shape.r * k;
        const c = ps[0];
        sketch.add(shape.id, { kind: 'ellipse', cx: c[0], cy: c[1], rx: r, ry: r, role, fill: shape.fill ?? false, hand: true });
        const steps = Math.max(12, Math.ceil(r / 2));
        const ring: Pt[] = Array.from({ length: steps + 1 }, (_, i) => [c[0] + r * Math.cos((i / steps) * Math.PI * 2), c[1] + r * Math.sin((i / steps) * Math.PI * 2)]);
        strokeLine(ring);
        if (shape.text) {
          const outward = (u: Pt) => beside([c[0] + u[0] * r, c[1] + u[1] * r], u, 7, FONT.label);
          label(shape.id, shape.text, c, [[0, -1], [0, 1], [0.71, -0.71], [-0.71, -0.71], [1, 0], [-1, 0], [0.71, 0.71], [-0.71, 0.71]].map((u) => outward(u as Pt)));
        }
        break;
      }
      case 'lens': {
        const c = ps[0];
        const H = shape.h ? (shape.h * k) / 2 : Math.max(40, (maxY - minY) * k * 0.3);
        const top: Pt = [c[0], c[1] - H];
        const bottom: Pt = [c[0], c[1] + H];
        let segs: Seg[];
        if (shape.concave) {
          const t = Math.max(7, H * 0.16);
          const sag = t * 0.7;
          const r = (H * H + sag * sag) / (2 * sag);
          segs = [{ c: 'M', p: [c[0] - t, top[1]] }, { c: 'L', p: [c[0] + t, top[1]] }, { c: 'A', r, large: false, sweep: false, p: [c[0] + t, bottom[1]] }, { c: 'L', p: [c[0] - t, bottom[1]] }, { c: 'A', r, large: false, sweep: false, p: [c[0] - t, top[1]] }];
        } else {
          const sag = Math.max(6, H * 0.2);
          const r = (H * H + sag * sag) / (2 * sag);
          segs = [{ c: 'M', p: top }, { c: 'A', r, large: false, sweep: true, p: bottom }, { c: 'A', r, large: false, sweep: true, p: top }];
        }
        sketch.add(shape.id, { kind: 'path', segs, role, width: 2, arrow: 'none', dash: 'solid', fill: true, fillOpacity: 0.18 });
        strokeLine([top, bottom]);
        if (shape.text) label(shape.id, shape.text, top, [beside(top, [0, -1], 8, FONT.label), beside(bottom, [0, 1], 8, FONT.label), ...around(top, [0, -1], 8, FONT.label)]);
        break;
      }
      case 'angle':
      case 'right': {
        if (ps.length < 3) break;
        const [a, v, b] = ps;
        const ua = unit(a, v);
        const ub = unit(b, v);
        if (shape.type === 'right') {
          const s = 13;
          const p1: Pt = [v[0] + ua[0] * s, v[1] + ua[1] * s];
          const p2: Pt = [p1[0] + ub[0] * s, p1[1] + ub[1] * s];
          const p3: Pt = [v[0] + ub[0] * s, v[1] + ub[1] * s];
          sketch.add(shape.id, { kind: 'path', segs: polyline([p1, p2, p3]), role, width: 1.4, arrow: 'none', dash: 'solid', fill: false });
          strokeLine([p1, p2, p3]);
        } else {
          const r = 24;
          const start: Pt = [v[0] + ua[0] * r, v[1] + ua[1] * r];
          const end: Pt = [v[0] + ub[0] * r, v[1] + ub[1] * r];
          const cross = ua[0] * ub[1] - ua[1] * ub[0];
          sketch.add(shape.id, { kind: 'path', segs: [{ c: 'M', p: start }, { c: 'A', r, large: false, sweep: cross > 0, p: end }], role, width: 1.4, arrow: 'none', dash: 'solid', fill: false });
          strokeLine([start, end]);
          if (shape.text) {
            const bis = unit([ua[0] + ub[0] + v[0], ua[1] + ub[1] + v[1]], v);
            const spot: Pt = [v[0] + bis[0] * 40, v[1] + bis[1] * 40];
            label(shape.id, shape.text, spot, [{ x: spot[0], y: spot[1] + 5, anchor: 'middle' }, ...around(spot, bis, 10, FONT.note)], { px: FONT.note });
          }
        }
        break;
      }
    }
    // Point names belong to figures (triangles, angles). In a physical diagram (forces, a trajectory,
    // rays through a lens) the points are construction points, and their names would only be clutter;
    // so are the ends of a dashed line (an axis, a construction line).
    if (shape.type === 'polygon' || shape.type === 'angle' || shape.type === 'right' || (shape.type === 'segment' && !physical && !shape.dashed)) namePoints(shape.id, shape.pts);
  }

  // 2. Labels: point names first (they are tied to their vertex), then the rest in drawing order.
  const written = new Map<string, Pt[]>();
  for (const req of [...pointNames, ...labels]) {
    const before = written.get(req.text) ?? [];
    const symbol = req.text.length <= SYMBOL_LENGTH;
    const near = symbol ? 16 : REPEAT_DISTANCE;
    if ((!symbol && before.length >= 2) || before.some((p) => Math.hypot(p[0] - req.anchor[0], p[1] - req.anchor[1]) < near)) continue;
    written.set(req.text, [...before, req.anchor]);
    placer.place(sketch, req.part, req.text, req.px, req.candidates, req.role, req.bold);
  }
}

function unit(p: Pt, from: Pt): Pt {
  const dx = p[0] - from[0];
  const dy = p[1] - from[1];
  const len = Math.hypot(dx, dy) || 1;
  return [dx / len, dy / len];
}

/**
 * A smooth line through the points. Three points give the exact parabola
 * through them (a projectile's launch, apex and landing); more give a
 * Catmull-Rom spline; two give a straight line.
 */
function smooth(pts: Pt[]): Pt[] {
  if (pts.length === 2) return pts;
  const out: Pt[] = [];
  if (pts.length === 3) {
    const [a, m, b] = pts;
    const ctrl: Pt = [2 * m[0] - (a[0] + b[0]) / 2, 2 * m[1] - (a[1] + b[1]) / 2];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      out.push([(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * ctrl[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * ctrl[1] + t * t * b[1]]);
    }
    return out;
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const [p0, p1, p2, p3] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]];
    for (let j = i === 0 ? 0 : 1; j <= 12; j++) {
      const t = j / 12;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  return out;
}
