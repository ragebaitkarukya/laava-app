/**
 * Layouts for cycles, sequences (actors exchanging messages), neural-network
 * layers, side-by-side comparisons, numbered steps and timelines. Every
 * position is computed from text metrics, so nothing overlaps.
 */

import type { z } from 'zod';
import type { CycleSchema, SequenceSchema, NetworkSchema, CompareSchema, StepsSchema, TimelineSchema } from '../spec';
import { Sketch, ROLE, type Pt, polyline } from '../sketch';
import { FONT, formatScience, textWidth, wrap, lineHeight } from '../text';
import { edgeId } from './flow';

const lh = lineHeight;

/** A rounded box with centred, wrapped text; returns its size. */
function textBox(sketch: Sketch, part: string, cx: number, cy: number, text: string, role: ReturnType<typeof roleOf>, maxText = 120) {
  const ls = wrap(formatScience(text), FONT.label, maxText, 3);
  const w = Math.max(64, Math.max(...ls.map((l) => textWidth(l, FONT.label))) + 26);
  const h = Math.max(36, ls.length * lh(FONT.label) + 18);
  sketch.add(part, { kind: 'rect', x: cx - w / 2, y: cy - h / 2, w, h, radius: Math.min(h / 2, 14), role, fill: true, hand: true });
  sketch.text(part, ls, cx, cy - (ls.length * lh(FONT.label)) / 2 + FONT.label * 0.95, { anchor: 'middle' });
  return { w, h };
}
const roleOf = (tone: keyof typeof ROLE) => ROLE[tone];

export function layoutCycle(card: z.infer<typeof CycleSchema>, sketch: Sketch): void {
  const sizes = card.nodes.map((n) => {
    const ls = wrap(formatScience(n.text), FONT.label, 110, 3);
    return { w: Math.max(64, Math.max(...ls.map((l) => textWidth(l, FONT.label))) + 26), h: Math.max(36, ls.length * lh(FONT.label) + 18) };
  });
  const n = card.nodes.length;
  const perimeter = sizes.reduce((sum, s) => sum + Math.max(s.w, s.h) + 56, 0);
  const R = Math.max(n <= 3 ? 90 : 110, perimeter / (2 * Math.PI));
  const angle = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
  card.nodes.forEach((node, i) => textBox(sketch, node.id, R * Math.cos(angle(i)), R * Math.sin(angle(i)), node.text, roleOf(node.tone), 110));

  card.nodes.forEach((node, i) => {
    const j = (i + 1) % n;
    const next = card.nodes[j];
    // Leave the arc where it enters each box: half the box's diagonal plus a gap, as an angle on the circle.
    const gap = (k: number) => (Math.hypot(sizes[k].w, sizes[k].h) / 2 + 8) / R;
    const a0 = angle(i) + gap(i);
    const a1 = angle(i) + (2 * Math.PI) / n - gap(j);
    if (a1 <= a0) return;
    const id = edgeId(node.id, next.id);
    sketch.part(id, [node.id, next.id]);
    sketch.add(id, {
      kind: 'path',
      segs: [
        { c: 'M', p: [R * Math.cos(a0), R * Math.sin(a0)] },
        { c: 'A', r: R, large: a1 - a0 > Math.PI, sweep: true, p: [R * Math.cos(a1), R * Math.sin(a1)] },
      ],
      role: 'context',
      width: 1.6,
      arrow: 'end',
      dash: 'solid',
      fill: false,
    });
  });

  if (card.center) {
    const ls = wrap(formatScience(card.center), FONT.heading, R * 1.1, 2);
    sketch.part('center', card.nodes.map((nd) => nd.id));
    sketch.text('center', ls, 0, -((ls.length - 1) * lh(FONT.heading)) / 2 + FONT.heading * 0.35, { px: FONT.heading, bold: true, anchor: 'middle' });
  }
}

export function layoutSequence(card: z.infer<typeof SequenceSchema>, sketch: Sketch): void {
  const labels = card.messages.map((m) => formatScience(m.text));
  const widest = Math.max(...labels.map((l) => textWidth(l, FONT.note)), ...card.actors.map((a) => textWidth(a.text, FONT.label) + 26));
  const gap = Math.max(150, widest + 40);
  const x = new Map(card.actors.map((a, i) => [a.id, i * gap]));
  const top = 0;
  const firstY = 70;
  const step = 48;
  const bottom = firstY + (card.messages.length - 1) * step + 34;

  for (const actor of card.actors) {
    const ax = x.get(actor.id)!;
    textBox(sketch, actor.id, ax, top + 18, actor.text, 'primary', 140);
    sketch.add(actor.id, { kind: 'path', segs: polyline([[ax, top + 38], [ax, bottom]]), role: 'context', width: 1.2, arrow: 'none', dash: 'dashed', fill: false });
  }

  card.messages.forEach((m, j) => {
    if (!x.has(m.from) || !x.has(m.to)) return;
    const id = m.id ?? `m${j + 1}`;
    const y = firstY + j * step;
    const x0 = x.get(m.from)!;
    const x1 = x.get(m.to)!;
    sketch.part(id, [], [m.from, m.to]);
    if (m.from === m.to) {
      sketch.add(id, { kind: 'path', segs: polyline([[x0, y - 8], [x0 + 36, y - 8], [x0 + 36, y + 10], [x0 + 4, y + 10]]), role: 'primary', width: 1.6, arrow: 'end', dash: m.dashed ? 'dashed' : 'solid', fill: false });
      sketch.text(id, [labels[j]], x0 + 44, y + 5, { px: FONT.note, role: 'primary' });
      return;
    }
    const dir = Math.sign(x1 - x0);
    sketch.add(id, { kind: 'path', segs: polyline([[x0 + dir * 4, y], [x1 - dir * 4, y]]), role: 'primary', width: 1.6, arrow: 'end', dash: m.dashed ? 'dashed' : 'solid', fill: false });
    sketch.text(id, [labels[j]], (x0 + x1) / 2, y - 7, { px: FONT.note, anchor: 'middle' });
  });
}

export function layoutNetwork(card: z.infer<typeof NetworkSchema>, sketch: Sketch): void {
  const r = 12;
  const spacing = 34;
  const colGap = 130;
  const shown = card.layers.map((l) => Math.min(l.size, 6));
  const tallest = Math.max(...shown) * spacing;
  const ys = (count: number) => Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * spacing);

  card.layers.forEach((layer, li) => {
    const cx = li * colGap;
    const count = shown[li];
    const truncated = layer.size > 6;
    const positions = ys(count);
    positions.forEach((y, k) => {
      // A truncated layer shows 5 neurons and a dotted gap before the last one.
      if (truncated && k === 4) {
        sketch.text(layer.id, ['⋮'], cx, y + 6, { px: FONT.heading, anchor: 'middle', role: 'context' });
        return;
      }
      sketch.add(layer.id, { kind: 'ellipse', cx, cy: y, rx: r, ry: r, role: ROLE[layer.tone], fill: true });
    });
    sketch.text(layer.id, wrap(layer.text, FONT.label, 120, 2), cx, -tallest / 2 - 20, { anchor: 'middle', bold: true });
    if (truncated) sketch.text(layer.id, [`${layer.size} units`], cx, tallest / 2 + 22, { px: FONT.note, anchor: 'middle', role: 'context' });
  });

  for (let li = 0; li < card.layers.length - 1; li++) {
    const a = card.layers[li];
    const b = card.layers[li + 1];
    const id = edgeId(a.id, b.id);
    sketch.part(id, [a.id, b.id]);
    const ya = ys(shown[li]).filter((_, k) => !(a.size > 6 && k === 4));
    const yb = ys(shown[li + 1]).filter((_, k) => !(b.size > 6 && k === 4));
    // All connections between two layers are one path, drawn as one stroke.
    const segs = ya.flatMap((y0) => yb.flatMap((y1) => polyline([[li * colGap + r, y0], [(li + 1) * colGap - r, y1]])));
    sketch.add(id, { kind: 'path', segs, role: 'context', width: 0.8, arrow: 'none', dash: 'solid', fill: false });
  }
}

export function layoutCompare(card: z.infer<typeof CompareSchema>, sketch: Sketch): void {
  const colW = card.columns.length >= 4 ? 160 : 196;
  const gap = 22;
  const inner = colW - 28;
  const blocks = card.columns.map((col) => ({
    title: wrap(formatScience(col.title), FONT.heading, inner, 2),
    items: col.items.map((it) => wrap(formatScience(it), FONT.label - 1, inner - 14, 3)),
  }));
  const heightOf = (b: (typeof blocks)[number]) =>
    18 + b.title.length * lh(FONT.heading) + 10 + b.items.reduce((sum, ls) => sum + ls.length * lh(FONT.label - 1) + 8, 0) + 8;
  const h = Math.max(...blocks.map(heightOf));

  card.columns.forEach((col, i) => {
    const x = i * (colW + gap);
    const b = blocks[i];
    sketch.add(col.id, { kind: 'rect', x, y: 0, w: colW, h, radius: 14, role: ROLE[col.tone], fill: true, hand: true });
    let y = 18 + FONT.heading * 0.8;
    y += sketch.text(col.id, b.title, x + colW / 2, y, { px: FONT.heading, bold: true, anchor: 'middle' });
    y += 10;
    for (const ls of b.items) {
      sketch.text(col.id, ['•'], x + 14, y, { px: FONT.label - 1, role: 'context' });
      y += sketch.text(col.id, ls, x + 28, y, { px: FONT.label - 1 }) + 8;
    }
  });
}

export function layoutSteps(card: z.infer<typeof StepsSchema>, sketch: Sketch): void {
  const textW = 430;
  let y = 0;
  card.items.forEach((item, i) => {
    const ls = wrap(formatScience(item.text), FONT.label, textW, 2);
    const note = item.note ? wrap(formatScience(item.note), FONT.note, textW, 2) : [];
    const blockH = ls.length * lh(FONT.label) + note.length * lh(FONT.note);
    const cy = y + Math.max(13, lh(FONT.label) / 2);
    sketch.add(item.id, { kind: 'ellipse', cx: 13, cy, rx: 13, ry: 13, role: 'primary', fill: true, hand: true });
    sketch.text(item.id, [String(i + 1)], 13, cy + 5, { px: FONT.label - 1, bold: true, anchor: 'middle' });
    let ty = y + FONT.label * 0.95 + Math.max(0, 13 - lh(FONT.label) / 2);
    ty += sketch.text(item.id, ls, 38, ty);
    if (note.length) sketch.text(item.id, note, 38, ty - lh(FONT.label) + lh(FONT.note) + 2, { px: FONT.note, role: 'context' });
    y += Math.max(30, blockH + 4) + 16;
  });
}

export function layoutTimeline(card: z.infer<typeof TimelineSchema>, sketch: Sketch): void {
  const n = card.events.length;
  const spacing = Math.max(120, ...card.events.map((e) => Math.min(150, textWidth(formatScience(e.text), FONT.note) / 2 + 30)));
  const length = (n - 1) * spacing;
  sketch.add('line', { kind: 'path', segs: polyline([[-20, 0], [length + 20, 0]]), role: 'context', width: 2, arrow: 'end', dash: 'solid', fill: false });
  card.events.forEach((ev, i) => {
    const x = i * spacing;
    const above = i % 2 === 0;
    sketch.part(ev.id, [], ['line']);
    sketch.add(ev.id, { kind: 'ellipse', cx: x, cy: 0, rx: 5, ry: 5, role: 'primary', fill: true });
    const textLines = wrap(formatScience(ev.text), FONT.note, spacing * 1.7 - 10, 2);
    if (above) {
      const top = -14 - textLines.length * lh(FONT.note) - lh(FONT.label);
      sketch.text(ev.id, [formatScience(ev.when)], x, top + FONT.label, { bold: true, anchor: 'middle' });
      sketch.text(ev.id, textLines, x, top + FONT.label + lh(FONT.note), { px: FONT.note, anchor: 'middle', role: 'context' });
    } else {
      sketch.text(ev.id, [formatScience(ev.when)], x, 18 + FONT.label, { bold: true, anchor: 'middle' });
      sketch.text(ev.id, textLines, x, 18 + FONT.label + lh(FONT.note), { px: FONT.note, anchor: 'middle', role: 'context' });
    }
  });
}

export type { Pt };
