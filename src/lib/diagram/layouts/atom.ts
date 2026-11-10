/**
 * Bohr model of an atom. The model gives the counts (protons, neutrons, the
 * electrons in each shell); this layout draws them exactly: a nucleus, one
 * ring per shell, and each shell's electrons spaced evenly on its ring, so
 * the picture always agrees with the numbers.
 */

import type { z } from 'zod';
import type { AtomSchema } from '../spec';
import { Sketch, INK, type Pt, polyline } from '../sketch';
import { FONT, textWidth } from '../text';

type Atom = z.infer<typeof AtomSchema>;

const NUCLEUS_R = 24;
const FIRST_SHELL_R = 50;
const OUTER_R = 138;
const SHELL_NAMES = ['K', 'L', 'M', 'N', 'O', 'P', 'Q'];
const LABEL_X = OUTER_R + 44;
const ROW = 28;

export function layoutAtom(card: Atom, sketch: Sketch): void {
  const n = card.shells.length;
  const gap = n > 1 ? Math.min(32, (OUTER_R - FIRST_SHELL_R) / (n - 1)) : 0;
  const radius = (i: number) => FIRST_SHELL_R + i * gap;
  const outer = radius(n - 1);

  // Nucleus, with its symbol; the particle counts are called out on the left.
  sketch.part('nucleus');
  sketch.add('nucleus', { kind: 'ellipse', cx: 0, cy: 0, rx: NUCLEUS_R, ry: NUCLEUS_R, role: 'error', fill: true, hand: true });
  sketch.text('nucleus', [card.symbol], 0, 6, { anchor: 'middle', bold: true, px: card.symbol.length > 2 ? FONT.note : FONT.heading });
  const counts = `${card.protons} p⁺${card.neutrons !== undefined ? `, ${card.neutrons} n⁰` : ''}`;
  const leftX = -(outer + 44);
  sketch.add('nucleus', { kind: 'path', segs: polyline([[leftX + 6, 0], [-NUCLEUS_R - 3, 0]]), role: INK, width: 1.1, arrow: 'none', dash: 'solid', fill: false });
  sketch.text('nucleus', ['Nucleus'], leftX, -3, { anchor: 'end', role: INK });
  sketch.text('nucleus', [counts], leftX, 15, { anchor: 'end', px: FONT.note, role: 'context' });

  // Label rows on the right, nearest the middle first, so each leader meets its own ring.
  const rows = card.shells.map((_, i) => (i === 0 ? 0 : Math.ceil(i / 2) * (i % 2 ? -1 : 1) * ROW));

  card.shells.forEach((count, i) => {
    const id = `shell${i + 1}`;
    const r = radius(i);
    sketch.part(id, [], ['nucleus']);
    sketch.add(id, { kind: 'ellipse', cx: 0, cy: 0, rx: r, ry: r, role: 'context', fill: false, hand: true });
    // Electrons evenly spaced, each shell turned a little so they do not line up in spokes.
    const turn = -Math.PI / 2 + i * 0.5;
    for (let e = 0; e < count; e++) {
      const a = turn + (e / count) * Math.PI * 2;
      sketch.add(id, { kind: 'ellipse', cx: r * Math.cos(a), cy: r * Math.sin(a), rx: 4.6, ry: 4.6, role: 'primary', fill: true });
    }
    const y = Math.max(-r * 0.92, Math.min(r * 0.92, rows[i]));
    const onRing: Pt = [Math.sqrt(r * r - y * y), y];
    const text = `${SHELL_NAMES[i] ?? `n = ${i + 1}`} shell: ${count} e⁻`;
    sketch.add(id, { kind: 'path', segs: polyline([[LABEL_X - 6 - (outer - OUTER_R), rows[i]], onRing]), role: INK, width: 1.1, arrow: 'none', dash: 'solid', fill: false });
    sketch.text(id, [text], LABEL_X - (outer - OUTER_R), rows[i] + 5, { anchor: 'start', role: INK });
  });

  if (card.name) {
    const total = card.shells.reduce((s, c) => s + c, 0);
    const caption = `${card.name}: ${total} electron${total === 1 ? '' : 's'}`;
    sketch.part('caption');
    sketch.text('caption', [caption], -textWidth(caption, FONT.label) / 2, outer + 30, { role: 'context' });
  }
}
