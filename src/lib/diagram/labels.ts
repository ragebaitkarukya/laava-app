/**
 * Label placement shared by the layouts that put free-standing text next to
 * drawn things (plots, geometry). A label is offered several positions in
 * order of preference and takes the first one that is clear of every label
 * and stroke already there; if none is clear it takes the one that overlaps
 * least, so two labels never land exactly on top of each other.
 */

import type { Role } from '../drawing-engine/protocol';
import type { Sketch, Pt } from './sketch';
import { textWidth } from './text';

export type Rect = [number, number, number, number];
export type Anchor = 'start' | 'middle' | 'end';
export interface Candidate {
  x: number;
  y: number;
  anchor: Anchor;
}

const overlapArea = (a: Rect, b: Rect) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

export class LabelPlacer {
  readonly taken: Rect[] = [];

  box(text: string, x: number, y: number, px: number, anchor: Anchor, bold = false): Rect {
    const w = textWidth(text, px, bold);
    const x0 = anchor === 'start' ? x : anchor === 'middle' ? x - w / 2 : x - w;
    return [x0 - 2, y - px * 0.85, x0 + w + 2, y + px * 0.3];
  }

  reserve(r: Rect): void {
    this.taken.push(r);
  }

  /** Keeps labels off a stroke: small boxes along the line from a to b. */
  reserveLine(a: Pt, b: Pt, pad = 3): void {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8));
    for (let i = 0; i <= n; i++) {
      const [x, y] = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
      this.taken.push([x - pad, y - pad, x + pad, y + pad]);
    }
  }

  /** The first clear candidate, or failing that the one that overlaps least. */
  pick(text: string, px: number, candidates: Candidate[], bold = false): Candidate {
    let best = candidates[0];
    let bestArea = Infinity;
    for (const c of candidates) {
      const b = this.box(text, c.x, c.y, px, c.anchor, bold);
      let area = 0;
      for (const t of this.taken) area += overlapArea(b, t);
      if (area === 0) return c;
      if (area < bestArea) [best, bestArea] = [c, area];
    }
    return best;
  }

  place(sketch: Sketch, part: string, text: string, px: number, candidates: Candidate[], role: Role = 'primary', bold = false): Candidate {
    const pick = this.pick(text, px, candidates, bold);
    this.taken.push(this.box(text, pick.x, pick.y, px, pick.anchor, bold));
    sketch.text(part, [text], pick.x, pick.y, { px, anchor: pick.anchor, role, bold });
    return pick;
  }
}

/**
 * A label position `dist` away from `p` in direction `u` (unit vector, y
 * down): anchored so the text grows away from the point, with the baseline
 * shifted so the text's edge (not its baseline) keeps the distance.
 */
export function beside(p: Pt, u: Pt, dist: number, px: number): Candidate {
  const anchor: Anchor = Math.abs(u[0]) < 0.35 ? 'middle' : u[0] > 0 ? 'start' : 'end';
  const dy = u[1] > 0.35 ? px * 0.8 : u[1] < -0.35 ? -px * 0.2 : px * 0.32;
  return { x: p[0] + u[0] * dist, y: p[1] + u[1] * dist + dy, anchor };
}

/** Positions around `p`, starting in direction `u` and fanning out to either side, nearest ring first. */
export function around(p: Pt, u: Pt, dist: number, px: number): Candidate[] {
  const out: Candidate[] = [];
  for (const d of [dist, dist + px, dist + px * 2.2]) {
    for (const deg of [0, 45, -45, 90, -90, 135, -135, 180]) {
      const a = (deg * Math.PI) / 180;
      out.push(beside(p, [u[0] * Math.cos(a) - u[1] * Math.sin(a), u[0] * Math.sin(a) + u[1] * Math.cos(a)], d, px));
    }
  }
  return out;
}
