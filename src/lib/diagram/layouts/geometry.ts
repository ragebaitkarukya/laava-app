/**
 * Coordinate geometry, vectors and force diagrams. The model gives points in
 * mathematical units (a 3-4-5 triangle is [0,0],[4,0],[0,3]); this layout
 * scales them uniformly with y pointing up, so proportions and angles are
 * exact. Point names sit outside the figure; side labels sit outside the
 * side they name. A `box` is a body (a block, a cart, a mass); arrows that
 * start at its centre start at its edge instead, as in a force diagram.
 */

import type { z } from 'zod';
import type { GeometrySchema } from '../spec';
import { Sketch, ROLE, type Pt, polyline } from '../sketch';
import { FONT, formatScience } from '../text';

type Geometry = z.infer<typeof GeometrySchema>;

const MAX_W = 420;
const MAX_H = 270;

export function layoutGeometry(card: Geometry, sketch: Sketch): void {
  const names = Object.keys(card.points);
  if (!names.length) return;
  const raw = names.map((n) => card.points[n]);
  // Circles extend beyond their centre; include them in the frame.
  const extents: Pt[] = [...raw];
  for (const s of card.shapes) {
    const c = card.points[s.pts[0]];
    if (s.type === 'circle' && c && s.r) extents.push([c[0] - s.r, c[1] - s.r], [c[0] + s.r, c[1] + s.r]);
    if (s.type === 'box' && c) {
      const [hw, hh] = [(s.w ?? s.r ?? 1) / 2, (s.h ?? s.r ?? 0.7) / 2];
      extents.push([c[0] - hw, c[1] - hh], [c[0] + hw, c[1] + hh]);
    }
  }
  const xs = extents.map((p) => p[0]);
  const ys = extents.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.min(MAX_W / (maxX - minX || 1), MAX_H / (maxY - minY || 1));
  const P = (p: Pt): Pt => [(p[0] - minX) * k, (maxY - p[1]) * k];
  const at = (name: string): Pt | undefined => (card.points[name] ? P(card.points[name]) : undefined);
  const centroid: Pt = [raw.reduce((s, p) => s + P(p)[0], 0) / raw.length, raw.reduce((s, p) => s + P(p)[1], 0) / raw.length];

  // Bodies, by their centre point: arrows leaving a centre start at the body's edge.
  const bodies = new Map<string, { hw: number; hh: number }>();
  for (const s of card.shapes) {
    if (s.type === 'box' && card.points[s.pts[0]]) bodies.set(s.pts[0], { hw: ((s.w ?? s.r ?? 1) / 2) * k, hh: ((s.h ?? s.r ?? 0.7) / 2) * k });
  }
  const leaveBody = (name: string, from: Pt, to: Pt): Pt => {
    const body = bodies.get(name);
    if (!body) return from;
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const t = Math.min(dx ? body.hw / Math.abs(dx) : Infinity, dy ? body.hh / Math.abs(dy) : Infinity);
    return t < 1 ? [from[0] + dx * t, from[1] + dy * t] : from;
  };

  const labelled = new Set<string>();
  const labelPoints = (partId: string, pts: string[]) => {
    for (const name of pts) {
      const p = at(name);
      if (!p || labelled.has(name)) continue;
      labelled.add(name);
      const dx = p[0] - centroid[0];
      const dy = p[1] - centroid[1];
      const len = Math.hypot(dx, dy) || 1;
      const [lx, ly] = [p[0] + (dx / len) * 16, p[1] + (dy / len) * 16];
      sketch.text(partId, [name], lx, ly + 5, { anchor: Math.abs(dx / len) < 0.3 ? 'middle' : dx > 0 ? 'start' : 'end', bold: true });
    }
  };

  for (const shape of card.shapes) {
    const pts = shape.pts.map(at);
    if (pts.some((p) => !p)) continue;
    const ps = pts as Pt[];
    const role = ROLE[shape.tone];
    sketch.part(shape.id);

    switch (shape.type) {
      case 'segment':
      case 'arrow': {
        if (ps.length < 2) break;
        const start = shape.type === 'arrow' ? leaveBody(shape.pts[0], ps[0], ps[1]) : ps[0];
        sketch.add(shape.id, { kind: 'path', segs: polyline([start, ps[1]]), role, width: shape.type === 'arrow' ? 2.4 : 2, arrow: shape.type === 'arrow' ? 'end' : 'none', dash: 'solid', fill: false });
        if (shape.text) {
          // A force or velocity is named at its tip; a side is named at its middle.
          if (shape.type === 'arrow') tipLabel(sketch, shape.id, start, ps[1], formatScience(shape.text));
          else sideLabel(sketch, shape.id, ps[0], ps[1], centroid, formatScience(shape.text));
        }
        break;
      }
      case 'box': {
        const body = bodies.get(shape.pts[0])!;
        sketch.add(shape.id, { kind: 'rect', x: ps[0][0] - body.hw, y: ps[0][1] - body.hh, w: body.hw * 2, h: body.hh * 2, radius: 6, role, fill: true });
        if (shape.text) sketch.text(shape.id, [formatScience(shape.text)], ps[0][0], ps[0][1] + 5, { anchor: 'middle' });
        break;
      }
      case 'polygon': {
        if (ps.length < 3) break;
        sketch.add(shape.id, { kind: 'poly', pts: ps, closed: true, role, fill: shape.fill ?? false });
        if (shape.text) {
          const c: Pt = [ps.reduce((s, p) => s + p[0], 0) / ps.length, ps.reduce((s, p) => s + p[1], 0) / ps.length];
          sketch.text(shape.id, [formatScience(shape.text)], c[0], c[1] + 5, { anchor: 'middle' });
        }
        break;
      }
      case 'circle': {
        if (!shape.r) break;
        sketch.add(shape.id, { kind: 'ellipse', cx: ps[0][0], cy: ps[0][1], rx: shape.r * k, ry: shape.r * k, role, fill: shape.fill ?? false });
        if (shape.text) sketch.text(shape.id, [formatScience(shape.text)], ps[0][0], ps[0][1] - shape.r * k - 8, { anchor: 'middle' });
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
        } else {
          const r = 24;
          const start: Pt = [v[0] + ua[0] * r, v[1] + ua[1] * r];
          const end: Pt = [v[0] + ub[0] * r, v[1] + ub[1] * r];
          const cross = ua[0] * ub[1] - ua[1] * ub[0];
          sketch.add(shape.id, { kind: 'path', segs: [{ c: 'M', p: start }, { c: 'A', r, large: false, sweep: cross > 0, p: end }], role, width: 1.4, arrow: 'none', dash: 'solid', fill: false });
          if (shape.text) {
            const bis = unit([ua[0] + ub[0] + v[0], ua[1] + ub[1] + v[1]], v);
            sketch.text(shape.id, [formatScience(shape.text)], v[0] + bis[0] * 40, v[1] + bis[1] * 40 + 5, { px: FONT.note, anchor: 'middle' });
          }
        }
        break;
      }
    }
    // Point names belong to figures (triangles, angles), not to forces, bodies or circles.
    if (shape.type === 'segment' || shape.type === 'polygon' || shape.type === 'angle' || shape.type === 'right') labelPoints(shape.id, shape.pts);
  }
}

/** Label just beyond an arrow's tip, on the side it points to. */
function tipLabel(sketch: Sketch, partId: string, from: Pt, to: Pt, label: string): void {
  const u = unit(to, from);
  const anchor = Math.abs(u[0]) < 0.35 ? 'middle' : u[0] > 0 ? 'start' : 'end';
  const x = to[0] + u[0] * 10;
  const y = to[1] + u[1] * 10 + (u[1] > 0.35 ? 14 : u[1] < -0.35 ? -4 : 5);
  sketch.text(partId, [label], x, y, { anchor, bold: true });
}

function unit(p: Pt, from: Pt): Pt {
  const dx = p[0] - from[0];
  const dy = p[1] - from[1];
  const len = Math.hypot(dx, dy) || 1;
  return [dx / len, dy / len];
}

/** Label at the side's midpoint, pushed outward (away from the figure's centre). */
function sideLabel(sketch: Sketch, partId: string, a: Pt, b: Pt, centroid: Pt, label: string): void {
  const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let n: Pt = [-(b[1] - a[1]), b[0] - a[0]];
  const len = Math.hypot(n[0], n[1]) || 1;
  n = [n[0] / len, n[1] / len];
  if ((mid[0] - centroid[0]) * n[0] + (mid[1] - centroid[1]) * n[1] < 0) n = [-n[0], -n[1]];
  const anchor = Math.abs(n[0]) < 0.35 ? 'middle' : n[0] > 0 ? 'start' : 'end';
  sketch.text(partId, [label], mid[0] + n[0] * 12, mid[1] + n[1] * 12 + (n[1] > 0.35 ? 12 : n[1] < -0.35 ? -2 : 5), { anchor });
}
