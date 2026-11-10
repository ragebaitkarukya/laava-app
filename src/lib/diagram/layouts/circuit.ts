/**
 * Circuit diagrams with standard symbols. The model lists the components in
 * order around one loop (a component may be a set of parallel branches); this
 * layout places them on a rectangle, draws each symbol, and joins them with
 * wires. The source sits on the left side; the rest run clockwise along the
 * top, right and bottom. Each component's part includes the wire leading to
 * it, so revealing components in order draws the loop the way current flows.
 */

import type { z } from 'zod';
import type { CircuitSchema } from '../spec';
import type { Role } from '../../drawing-engine/protocol';
import { Sketch, ROLE, INK, type Pt, type Shape, polyline } from '../sketch';

type PathShape = Extract<Shape, { kind: 'path' }>;
import { FONT, formatScience } from '../text';

type Circuit = z.infer<typeof CircuitSchema>;
type Entry = Circuit['loop'][number];
type Component = Extract<Entry, { type: string }>;
type Kind = Component['type'];

const W = 440;
const H = 210;
/** Distance between parallel branches. */
const BRANCH_GAP = 46;
/** How far a parallel block's rails sit from its centre, along the wire. */
const RAIL = 48;

/** Half the length a symbol occupies along its wire. */
const HALF: Record<Kind, number> = { battery: 5, cell: 5, resistor: 22, bulb: 13, switch: 15, capacitor: 5, ammeter: 13, voltmeter: 13, led: 9, wire: 0 };

const wire = (pts: Pt[], role: Role = INK, width = 1.8): PathShape => ({ kind: 'path', segs: polyline(pts), role, width, arrow: 'none', dash: 'solid', fill: false });

/** Draws one symbol centred at c along unit direction u (n is the unit normal). */
function symbol(sketch: Sketch, part: string, kind: Kind, c: Pt, u: Pt, n: Pt, role: Role): void {
  const at = (along: number, across = 0): Pt => [c[0] + u[0] * along + n[0] * across, c[1] + u[1] * along + n[1] * across];
  switch (kind) {
    case 'resistor': {
      // Zigzag: six peaks between the two leads.
      const pts: Pt[] = [at(-22)];
      for (let i = 0; i < 6; i++) pts.push(at(-22 + (44 * (i + 0.5)) / 6, i % 2 ? 7 : -7));
      pts.push(at(22));
      sketch.add(part, { ...wire(pts, role, 2), hand: false });
      break;
    }
    case 'battery':
    case 'cell':
      // Long thin plate is the positive terminal (ahead, where conventional current leaves); short thick plate the negative.
      sketch.add(part, wire([at(5, -15), at(5, 15)], role, 2));
      sketch.add(part, wire([at(-5, -8), at(-5, 8)], role, 4));
      break;
    case 'capacitor':
      sketch.add(part, wire([at(-5, -13), at(-5, 13)], role, 2.4));
      sketch.add(part, wire([at(5, -13), at(5, 13)], role, 2.4));
      break;
    case 'bulb':
      sketch.add(part, { kind: 'ellipse', cx: c[0], cy: c[1], rx: 13, ry: 13, role, fill: true, hand: true });
      sketch.add(part, wire([at(-9, -9), at(9, 9)], role, 1.6));
      sketch.add(part, wire([at(-9, 9), at(9, -9)], role, 1.6));
      break;
    case 'ammeter':
    case 'voltmeter':
      sketch.add(part, { kind: 'ellipse', cx: c[0], cy: c[1], rx: 13, ry: 13, role, fill: false, hand: true });
      sketch.text(part, [kind === 'ammeter' ? 'A' : 'V'], c[0], c[1] + 5.5, { anchor: 'middle', bold: true, role });
      break;
    case 'switch':
      sketch.add(part, { kind: 'ellipse', cx: at(-15)[0], cy: at(-15)[1], rx: 2.4, ry: 2.4, role, fill: true });
      sketch.add(part, { kind: 'ellipse', cx: at(15)[0], cy: at(15)[1], rx: 2.4, ry: 2.4, role, fill: true });
      sketch.add(part, wire([at(-15), at(11, -13)], role, 2));
      break;
    case 'led':
      sketch.add(part, { kind: 'poly', pts: [at(-9, -9), at(-9, 9), at(9)], closed: true, role, fill: true, hand: false });
      sketch.add(part, wire([at(9, -9), at(9, 9)], role, 2));
      break;
    case 'wire':
      break;
  }
}

interface Slot {
  entry: Entry;
  c: Pt;
  /** Direction of travel along the loop here, and the outward normal. */
  u: Pt;
  out: Pt;
}

export function layoutCircuit(card: Circuit, sketch: Sketch): void {
  const [source, ...rest] = card.loop;
  const tall = card.loop.some((e) => 'parallel' in e) ? H + 30 : H;

  // Slots clockwise from the top-left corner: top (left to right), right (down), bottom (right to left).
  const n = rest.length;
  // Parallel branches need a horizontal side (their labels sit above each branch), so with one the right side stays plain wire.
  const hasParallel = card.loop.some((e) => 'parallel' in e);
  const counts = n <= 3 ? [n, 0, 0] : hasParallel ? [Math.ceil(n / 2), 0, Math.floor(n / 2)] : n === 4 ? [2, 1, 1] : n === 5 ? [2, 1, 2] : [3, 1, n - 4];
  const slots: Slot[] = [{ entry: source, c: [0, tall / 2], u: [0, -1], out: [-1, 0] }];
  let k = 0;
  for (let i = 0; i < counts[0]; i++) slots.push({ entry: rest[k++], c: [(W * (i + 1)) / (counts[0] + 1), 0], u: [1, 0], out: [0, -1] });
  for (let i = 0; i < counts[1]; i++) slots.push({ entry: rest[k++], c: [W, (tall * (i + 1)) / (counts[1] + 1)], u: [0, 1], out: [1, 0] });
  for (let i = 0; i < counts[2]; i++) slots.push({ entry: rest[k++], c: [W - (W * (i + 1)) / (counts[2] + 1), tall], u: [-1, 0], out: [0, 1] });

  const half = (e: Entry) => ('parallel' in e ? RAIL : HALF[e.type]);
  const enter = (s: Slot): Pt => [s.c[0] - s.u[0] * half(s.entry), s.c[1] - s.u[1] * half(s.entry)];
  const leave = (s: Slot): Pt => [s.c[0] + s.u[0] * half(s.entry), s.c[1] + s.u[1] * half(s.entry)];
  /** Distance clockwise around the rectangle from the top-left corner to a point on it. */
  const P = 2 * (W + tall);
  const around = (p: Pt): number => (p[1] === 0 && p[0] < W ? p[0] : p[0] === W && p[1] < tall ? W + p[1] : p[1] === tall && p[0] > 0 ? W + tall + (W - p[0]) : 2 * W + tall + (tall - p[1]));
  const CORNERS: [number, Pt][] = [[0, [0, 0]], [W, [W, 0]], [W + tall, [W, tall]], [2 * W + tall, [0, tall]]];
  /** The wire from a to b clockwise along the rectangle, through every corner on the way. */
  const route = (a: Pt, b: Pt): Pt[] => {
    const [ta, tb] = [around(a), around(b)];
    const span = (tb - ta + P) % P;
    const corners = CORNERS.map(([t, p]) => ({ d: (t - ta + P) % P, p })).filter((c) => c.d > 0 && c.d < span).sort((x, y) => x.d - y.d);
    return [a, ...corners.map((c) => c.p), b];
  };

  const label = (part: string, text: string | undefined, s: Slot, c: Pt, away: number, role: Role = INK) => {
    if (!text) return;
    const p: Pt = [c[0] + s.out[0] * away, c[1] + s.out[1] * away];
    const anchor = s.out[0] < 0 ? 'end' : s.out[0] > 0 ? 'start' : 'middle';
    sketch.text(part, [formatScience(text)], p[0], p[1] + (s.out[1] > 0 ? FONT.label * 0.8 : s.out[1] < 0 ? -3 : 5), { anchor, role });
  };

  slots.forEach((slot, i) => {
    const { entry, c, u } = slot;
    const n: Pt = [-slot.out[0], -slot.out[1]]; // inward
    sketch.part(entry.id);
    // The wire leading here from the previous component (the source's lead closes the loop, drawn last).
    if (i > 0) sketch.add(entry.id, wire(route(leave(slots[i - 1]), enter(slot))));

    if ('parallel' in entry) {
      const count = entry.parallel.length;
      const offsets = entry.parallel.map((_, b) => (b - (count - 1) / 2) * BRANCH_GAP + BRANCH_GAP * 0.35);
      const at = (along: number, across: number): Pt => [c[0] + u[0] * along + n[0] * across, c[1] + u[1] * along + n[1] * across];
      // Rails joining the branches, then each branch: lead, symbol, lead.
      sketch.add(entry.id, wire([at(-RAIL, Math.min(0, offsets[0])), at(-RAIL, offsets[count - 1])]));
      sketch.add(entry.id, wire([at(RAIL, Math.min(0, offsets[0])), at(RAIL, offsets[count - 1])]));
      entry.parallel.forEach((branch, b) => {
        const role = branch.tone ? ROLE[branch.tone] : INK;
        const bc = at(0, offsets[b]);
        sketch.add(entry.id, wire([at(-RAIL, offsets[b]), at(-HALF[branch.type], offsets[b])]));
        symbol(sketch, entry.id, branch.type, bc, u, n, role);
        sketch.add(entry.id, wire([at(HALF[branch.type], offsets[b]), at(RAIL, offsets[b])]));
        label(entry.id, branch.text, slot, bc, 13);
      });
    } else {
      symbol(sketch, entry.id, entry.type, c, u, n, entry.tone ? ROLE[entry.tone] : INK);
      label(entry.id, entry.text, slot, c, entry.type === 'battery' || entry.type === 'cell' ? 22 : 18);
      if (entry.type === 'battery' || entry.type === 'cell') {
        // Polarity marks beside the plates, on the inner side.
        sketch.text(entry.id, ['+'], c[0] + n[0] * 22 + u[0] * 13, c[1] + n[1] * 22 + u[1] * 13 + 5, { px: FONT.note, anchor: 'middle', role: 'context' });
        sketch.text(entry.id, ['−'], c[0] + n[0] * 22 - u[0] * 13, c[1] + n[1] * 22 - u[1] * 13 + 5, { px: FONT.note, anchor: 'middle', role: 'context' });
      }
    }
  });

  // Close the loop back to the source once everything is drawn.
  sketch.part('loop', slots.map((s) => s.entry.id));
  sketch.add('loop', wire(route(leave(slots[slots.length - 1]), enter(slots[0]))));

  // Conventional current: a short arrow beside the first wire, leaving the positive terminal.
  if (card.current) {
    sketch.part('current', [], [slots[0].entry.id]);
    const y = -12;
    sketch.add('current', { kind: 'path', segs: polyline([[14, y], [44, y]]), role: 'emphasis', width: 2, arrow: 'end', dash: 'solid', fill: false });
    sketch.text('current', [formatScience(card.current)], 8, y - 8, { px: FONT.note, anchor: 'start', role: 'emphasis' });
  }
}
