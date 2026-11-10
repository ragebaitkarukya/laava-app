/**
 * Flowcharts, pipelines, processes, decision trees: nodes sized to their
 * text, ranked with dagre, edges as straight segments with arrowheads, edge
 * labels beside the edge (never on top of it).
 */

import dagre from 'dagre';
import type { z } from 'zod';
import type { FlowSchema } from '../spec';
import { Sketch, ROLE, type Pt, polyline } from '../sketch';
import { FONT, formatScience, textWidth, wrap, lineHeight } from '../text';

type Flow = z.infer<typeof FlowSchema>;

/** Wrap width for node text: narrower when ranks run left to right, so the chain stays compact. */
const MAX_NODE_TEXT = { LR: 112, TB: 150 } as const;
const PAD_X = 14;
const PAD_Y = 10;

export const edgeId = (from: string, to: string) => `${from}>${to}`;

export function layoutFlow(card: Flow, sketch: Sketch): void {
  const ids = new Set(card.nodes.map((n) => n.id));
  const edges = card.edges.filter((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to);
  const labelWidth = Math.max(0, ...edges.map((e) => (e.text ? textWidth(formatScience(e.text), FONT.note) : 0)));

  const g = new dagre.graphlib.Graph();
  g.setGraph({
    rankdir: card.dir,
    // Edge labels sit beside the edge, so leave room for them between ranks.
    ranksep: card.dir === 'LR' ? Math.max(44, labelWidth + 18) : Math.max(40, FONT.note * 2 + 14),
    nodesep: card.dir === 'TB' ? Math.max(28, labelWidth + 16) : 26,
    marginx: 0,
    marginy: 0,
  });
  g.setDefaultEdgeLabel(() => ({}));

  const lines = new Map<string, string[]>();
  for (const node of card.nodes) {
    const ls = wrap(formatScience(node.text), FONT.label, MAX_NODE_TEXT[card.dir], 3);
    lines.set(node.id, ls);
    const tw = Math.max(...ls.map((l) => textWidth(l, FONT.label)));
    const th = ls.length * lineHeight(FONT.label);
    let w = Math.max(72, tw + PAD_X * 2);
    let h = Math.max(38, th + PAD_Y * 2);
    if (node.shape === 'diamond') {
      w = w * 1.5;
      h = h * 1.6;
    } else if (node.shape === 'circle') {
      w = h = Math.max(w, h);
    }
    g.setNode(node.id, { width: w, height: h });
  }
  for (const e of edges) g.setEdge(e.from, e.to);
  dagre.layout(g);

  for (const node of card.nodes) {
    const { x, y, width: w, height: h } = g.node(node.id);
    const role = ROLE[node.tone];
    if (node.shape === 'diamond') {
      sketch.add(node.id, { kind: 'poly', pts: [[x, y - h / 2], [x + w / 2, y], [x, y + h / 2], [x - w / 2, y]], closed: true, role, fill: true });
    } else if (node.shape === 'circle') {
      sketch.add(node.id, { kind: 'ellipse', cx: x, cy: y, rx: w / 2, ry: h / 2, role, fill: true });
    } else {
      sketch.add(node.id, { kind: 'rect', x: x - w / 2, y: y - h / 2, w, h, radius: node.shape === 'round' ? h / 2 : 10, role, fill: true });
    }
    const ls = lines.get(node.id)!;
    const block = ls.length * lineHeight(FONT.label);
    sketch.text(node.id, ls, x, y - block / 2 + FONT.label * 0.95, { anchor: 'middle' });
  }

  // Labels must clear every node box (and each other).
  const obstacles: Rect[] = card.nodes.map((n) => {
    const { x, y, width: w, height: h } = g.node(n.id);
    return [x - w / 2 - 2, y - h / 2 - 2, x + w / 2 + 2, y + h / 2 + 2];
  });
  for (const e of edges) {
    const pts = straighten((g.edge(e.from, e.to).points as { x: number; y: number }[]).map((p) => [p.x, p.y] as Pt));
    const id = edgeId(e.from, e.to);
    sketch.part(id, [e.from, e.to]);
    sketch.add(id, { kind: 'path', segs: polyline(pts), role: 'context', width: 1.6, arrow: 'end', dash: e.dashed ? 'dashed' : 'solid', fill: false });
    if (e.text) placeEdgeLabel(sketch, id, pts, formatScience(e.text), obstacles);
  }
}

type Rect = [number, number, number, number];

/** Drops points that lie on the line between their neighbours (dagre splits straight edges into halves). */
function straighten(pts: Pt[]): Pt[] {
  return pts.filter((p, i) => {
    if (i === 0 || i === pts.length - 1) return true;
    const [a, b] = [pts[i - 1], pts[i + 1]];
    return Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) > 0.5 * Math.hypot(b[0] - a[0], b[1] - a[1]);
  });
}
const hits = (a: Rect, b: Rect) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/**
 * Puts a label beside its edge: above a horizontal run or right of a vertical
 * one, trying each segment, both sides and three positions along it until the
 * label clears every node and every label already placed.
 */
export function placeEdgeLabel(sketch: Sketch, partId: string, pts: Pt[], label: string, obstacles: Rect[] = []): void {
  const w = textWidth(label, FONT.note);
  const h = FONT.note;
  const segments = pts.slice(0, -1).map((a, i) => [a, pts[i + 1]] as const).sort(([a, b], [c, d]) => Math.hypot(d[0] - c[0], d[1] - c[1]) - Math.hypot(b[0] - a[0], b[1] - a[1]));
  const candidates: { x: number; y: number; anchor: 'start' | 'middle' | 'end' }[] = [];
  for (const [a, b] of segments) {
    const horizontal = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]);
    for (const t of [0.5, 0.35, 0.65, 0.2, 0.8]) {
      const x = a[0] + (b[0] - a[0]) * t;
      const y = a[1] + (b[1] - a[1]) * t;
      if (horizontal) candidates.push({ x, y: y - 7, anchor: 'middle' }, { x, y: y + h + 4, anchor: 'middle' });
      else candidates.push({ x: x + 8, y: y + h * 0.35, anchor: 'start' }, { x: x - 8, y: y + h * 0.35, anchor: 'end' });
    }
  }
  const boxOf = (c: (typeof candidates)[number]): Rect => {
    const x0 = c.anchor === 'start' ? c.x : c.anchor === 'middle' ? c.x - w / 2 : c.x - w;
    return [x0 - 3, c.y - h * 0.85, x0 + w + 3, c.y + h * 0.3];
  };
  const pick = candidates.find((c) => !obstacles.some((o) => hits(boxOf(c), o))) ?? candidates[0];
  obstacles.push(boxOf(pick));
  sketch.text(partId, [label], pick.x, pick.y, { px: FONT.note, anchor: pick.anchor, role: 'context' });
}
