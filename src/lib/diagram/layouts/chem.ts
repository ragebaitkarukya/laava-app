/**
 * Chemistry: molecules from SMILES, on their own or in reaction schemes.
 *
 * smiles-drawer computes textbook 2D coordinates (it renders nothing here);
 * this module turns them into pen strokes in the card's style: the ring
 * first, aromatic rings with an inner circle, then each bond followed by its
 * atom label. Carbon is implicit (skeletal formula); other atoms are written
 * with their implicit hydrogens on the side away from the bond (OH / HO).
 */

import SmilesDrawer from 'smiles-drawer';
import type { z } from 'zod';
import type { ReactionSchema, MoleculeSchema } from '../spec';
import { Sketch, INK, type Pt, polyline } from '../sketch';
import { FONT, formatScience, textWidth, lineHeight } from '../text';

const SCALE = 1.15; // smiles-drawer bond length is 30; ~35 reads well next to 15px labels
const LABEL_GAP = 9; // bonds stop short of an atom label
const VALENCE: Record<string, number> = { N: 3, O: 2, S: 2, P: 3, F: 1, Cl: 1, Br: 1, I: 1, B: 3 };
const SUB = '₀₁₂₃₄₅₆₇₈₉';

interface Bond {
  a: number;
  b: number;
  order: number;
  ring: number | null;
}

export interface MoleculeGeometry {
  atoms: { p: Pt; label: string | null; leftH: boolean; el: string }[];
  bonds: Bond[];
  rings: { members: number[]; center: Pt; radius: number; aromatic: boolean }[];
  box: { minX: number; minY: number; maxX: number; maxY: number };
}

interface SdVertex {
  id: number;
  position: { x: number; y: number };
  neighbours: number[];
  value: { element: string; bracket: { hcount?: number; charge?: number } | null; isPartOfAromaticRing: boolean };
}
interface SdEdge {
  sourceId: number;
  targetId: number;
  bondType: string;
  isPartOfAromaticRing: boolean;
}

/** 2D structure for a SMILES string (bond length 30 x `scale`), or null if it does not parse. */
export function moleculeGeometry(smiles: string, scale = SCALE): MoleculeGeometry | null {
  let tree: unknown = null;
  // A skeletal formula does not show stereo hydrogens: [C@@H] and [C@H] are drawn as plain carbons.
  const skeletal = smiles.replace(/\[C@{1,2}H?\]/g, 'C');
  try {
    SmilesDrawer.parse(skeletal, (t: unknown) => (tree = t), () => (tree = null));
  } catch {
    return null;
  }
  if (!tree) return null;

  let pre: { initDraw: Function; processGraph: Function; graph: { vertices: SdVertex[]; edges: SdEdge[] }; rings: { members: number[] }[] };
  try {
    pre = new SmilesDrawer.SvgDrawer({}).preprocessor;
    pre.initDraw(tree, 'light', false, []);
    pre.processGraph();
  } catch {
    return null;
  }

  const { vertices, edges } = pre.graph;
  const order = (t: string) => (t === '=' ? 2 : t === '#' ? 3 : t === '$' ? 4 : 1);
  const ringOf = new Map<string, number>();
  pre.rings.forEach((r, ri) => {
    const m = r.members;
    for (let i = 0; i < m.length; i++) for (let j = i + 1; j < m.length; j++) ringOf.set(`${Math.min(m[i], m[j])}-${Math.max(m[i], m[j])}`, ri);
  });

  const bonds: Bond[] = edges.map((e) => ({
    a: e.sourceId,
    b: e.targetId,
    order: e.isPartOfAromaticRing ? 1 : order(e.bondType),
    ring: ringOf.get(`${Math.min(e.sourceId, e.targetId)}-${Math.max(e.sourceId, e.targetId)}`) ?? null,
  }));

  const atoms = vertices.map((v) => {
    const el = v.value.element;
    const p: Pt = [v.position.x * scale, v.position.y * scale];
    if (el === 'C') return { p, label: null, leftH: false, el };
    const used = bonds.filter((b) => b.a === v.id || b.b === v.id).reduce((s, b) => s + b.order, 0);
    const h = v.value.bracket?.hcount ?? (v.value.isPartOfAromaticRing ? 0 : Math.max(0, (VALENCE[el] ?? 0) - used));
    const charge = v.value.bracket?.charge ?? 0;
    const hs = h === 0 ? '' : h === 1 ? 'H' : `H${[...String(h)].map((d) => SUB[+d]).join('')}`;
    const chargeText = charge === 0 ? '' : `${Math.abs(charge) > 1 ? Math.abs(charge) : ''}${charge > 0 ? '⁺' : '⁻'}`;
    // Hydrogens go on the side away from the neighbours: H-O when the bond comes from the right.
    const nx = v.neighbours.reduce((s, n) => s + vertices[n].position.x - v.position.x, 0);
    const leftH = nx > 0.5;
    return { p, label: leftH ? `${hs}${el}${chargeText}` : `${el}${hs}${chargeText}`, leftH, el };
  });

  const rings = pre.rings.map((r) => {
    const pts = r.members.map((m) => atoms[m].p);
    const center: Pt = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
    const radius = pts.reduce((s, p) => s + Math.hypot(p[0] - center[0], p[1] - center[1]), 0) / pts.length;
    const aromatic = r.members.every((m) => vertices[m].value.isPartOfAromaticRing);
    return { members: r.members, center, radius, aromatic };
  });

  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const a of atoms) {
    const w = a.label ? textWidth(a.label, FONT.label) / 2 + 2 : 0;
    box.minX = Math.min(box.minX, a.p[0] - w);
    box.maxX = Math.max(box.maxX, a.p[0] + w);
    box.minY = Math.min(box.minY, a.p[1] - (a.label ? 10 : 0));
    box.maxY = Math.max(box.maxY, a.p[1] + (a.label ? 8 : 0));
  }
  return { atoms, bonds, rings, box };
}

/** Draws a molecule into `partId` with its box's top-left at (x, y): ring(s), then each bond and its atom label. */
export function drawMolecule(sketch: Sketch, partId: string, mol: MoleculeGeometry, x: number, y: number, role = INK): void {
  const dx = x - mol.box.minX;
  const dy = y - mol.box.minY;
  const at = (i: number): Pt => [mol.atoms[i].p[0] + dx, mol.atoms[i].p[1] + dy];
  const labelled = (i: number) => mol.atoms[i].label !== null;

  const end = (from: number, to: number): [Pt, Pt] => {
    let [a, b] = [at(from), at(to)];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const u: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    if (labelled(from)) a = [a[0] + u[0] * LABEL_GAP, a[1] + u[1] * LABEL_GAP];
    if (labelled(to)) b = [b[0] - u[0] * LABEL_GAP, b[1] - u[1] * LABEL_GAP];
    return [a, b];
  };

  const written = new Set<number>();
  const writeLabel = (i: number) => {
    const atom = mol.atoms[i];
    if (!atom.label || written.has(i)) return;
    written.add(i);
    const [px, py] = at(i);
    // Keep the element letter centred on the atom; hydrogens extend to one side.
    const elW = textWidth(atom.el, FONT.label);
    if (atom.label === atom.el) sketch.text(partId, [atom.label], px, py + 5, { anchor: 'middle', role });
    else if (atom.leftH) sketch.text(partId, [atom.label], px + elW / 2, py + 5, { anchor: 'end', role });
    else sketch.text(partId, [atom.label], px - elW / 2, py + 5, { anchor: 'start', role });
  };

  const parallel = (a: Pt, b: Pt, offset: number, shrink = 0): Pt[] => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const n: Pt = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
    const u: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    return [
      [a[0] + n[0] * offset + u[0] * shrink, a[1] + n[1] * offset + u[1] * shrink],
      [b[0] + n[0] * offset - u[0] * shrink, b[1] + n[1] * offset - u[1] * shrink],
    ];
  };

  const drawn = new Set<Bond>();
  const strokeBond = (bond: Bond) => {
    drawn.add(bond);
    const [a, b] = end(bond.a, bond.b);
    if (bond.ring !== null && bond.order === 2) {
      // Ring double bond: outer line plus a shorter inner line toward the ring centre.
      sketch.add(partId, { kind: 'path', segs: polyline([a, b]), role, width: 1.8, arrow: 'none', dash: 'solid', fill: false });
      const c = mol.rings[bond.ring].center;
      const cc: Pt = [c[0] + dx, c[1] + dy];
      const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const inner = parallel(a, b, 5, 5);
      const other = parallel(a, b, -5, 5);
      const toward = Math.hypot(inner[0][0] - cc[0], inner[0][1] - cc[1]) < Math.hypot(mid[0] - cc[0], mid[1] - cc[1]) ? inner : other;
      sketch.add(partId, { kind: 'path', segs: polyline(toward), role, width: 1.6, arrow: 'none', dash: 'solid', fill: false });
    } else if (bond.order >= 2) {
      const offsets = bond.order === 2 ? [-2.6, 2.6] : [-3.6, 0, 3.6];
      for (const o of offsets) sketch.add(partId, { kind: 'path', segs: polyline(parallel(a, b, o)), role, width: 1.6, arrow: 'none', dash: 'solid', fill: false });
    } else {
      sketch.add(partId, { kind: 'path', segs: polyline([a, b]), role, width: 1.8, arrow: 'none', dash: 'solid', fill: false });
    }
  };

  // 1. Rings: their single-bond outline as one stroke, then aromatic circles and ring double bonds.
  mol.rings.forEach((ring, ri) => {
    const outline = ring.members.map(at);
    const ringBonds = mol.bonds.filter((b) => b.ring === ri);
    if (ringBonds.every((b) => b.order === 1) && ring.members.every((m) => !labelled(m))) {
      sketch.add(partId, { kind: 'poly', pts: outline, closed: true, role, fill: false });
      ringBonds.forEach((b) => drawn.add(b));
    } else {
      ringBonds.forEach(strokeBond);
    }
    if (ring.aromatic) {
      sketch.add(partId, { kind: 'ellipse', cx: ring.center[0] + dx, cy: ring.center[1] + dy, rx: ring.radius * 0.6, ry: ring.radius * 0.6, role, fill: false, hand: true });
    }
    ring.members.forEach(writeLabel);
  });

  // 2. Remaining bonds outward from what is drawn (breadth first), each followed by its far atom's label.
  const reached = new Set<number>(mol.rings.flatMap((r) => r.members));
  if (reached.size === 0 && mol.atoms.length) reached.add(0);
  let progress = true;
  while (progress) {
    progress = false;
    for (const bond of mol.bonds) {
      if (drawn.has(bond)) continue;
      const fromA = reached.has(bond.a);
      const fromB = reached.has(bond.b);
      if (!fromA && !fromB) continue;
      strokeBond(bond);
      const far = fromA ? bond.b : bond.a;
      writeLabel(fromA ? bond.a : bond.b);
      writeLabel(far);
      reached.add(far);
      progress = true;
    }
  }
  mol.atoms.forEach((_, i) => writeLabel(i));
}

type Reaction = z.infer<typeof ReactionSchema>;

interface Species {
  id: string;
  name: string;
  mol: MoleculeGeometry | null;
  w: number;
  h: number;
  formula: string;
}

export function layoutReaction(card: Reaction, sketch: Sketch): void {
  const species = (list: Reaction['reactants']): Species[] =>
    list.map((s) => {
      const mol = s.smiles ? moleculeGeometry(s.smiles) : null;
      const formula = formatScience(s.name);
      if (mol) return { id: s.id, name: s.name, mol, w: mol.box.maxX - mol.box.minX, h: mol.box.maxY - mol.box.minY, formula };
      return { id: s.id, name: s.name, mol: null, w: textWidth(formula, FONT.heading, true), h: FONT.heading, formula };
    });
  const left = species(card.reactants);
  const right = species(card.products);
  const above = card.above ? formatScience(card.above) : '';
  const below = card.below ? formatScience(card.below) : '';
  const arrowLen = Math.max(110, textWidth(above, FONT.label) + 30, textWidth(below, FONT.note) + 30);
  const plusW = 30;
  const gap = 26;
  const tallest = Math.max(...[...left, ...right].map((s) => s.h));
  const nameY = tallest / 2 + 30;

  let x = 0;
  const place = (list: Species[]) => {
    list.forEach((s, i) => {
      if (i > 0) {
        sketch.part(`${s.id}-plus`, [list[i - 1].id]);
        sketch.text(`${s.id}-plus`, ['+'], x + plusW / 2, 6, { px: FONT.heading, anchor: 'middle' });
        x += plusW;
      }
      const nameW = textWidth(s.mol ? formatScience(s.name) : '', FONT.label);
      const slot = Math.max(s.w, nameW);
      if (s.mol) {
        drawMolecule(sketch, s.id, s.mol, x + (slot - s.w) / 2, -s.h / 2);
        sketch.text(s.id, [formatScience(s.name)], x + slot / 2, nameY, { anchor: 'middle' });
      } else {
        sketch.text(s.id, [s.formula], x + slot / 2, 7, { px: FONT.heading, bold: true, anchor: 'middle' });
      }
      x += slot;
    });
  };

  place(left);
  x += gap;
  sketch.part('arrow', [], card.reactants.map((r) => r.id));
  sketch.add('arrow', { kind: 'path', segs: polyline([[x, 0], [x + arrowLen, 0]]), role: 'context', width: 1.6, arrow: 'end', dash: 'solid', fill: false });
  if (above) sketch.text('arrow', [above], x + arrowLen / 2, -10, { anchor: 'middle' });
  if (below) sketch.text('arrow', [below], x + arrowLen / 2, 20, { px: FONT.note, anchor: 'middle', role: 'context' });
  x += arrowLen + gap;
  place(right);

  noteRows(sketch, card.notes, x / 2, nameY + lineHeight(FONT.label) + 18);
}

/**
 * Notes under a scheme: side by side, centred on `cx`, each as wide as its
 * text; a row that would be wider than the card wraps onto the next line.
 */
function noteRows(sketch: Sketch, notes: { id: string; text: string; tone: string }[], cx: number, y: number): void {
  const GAP = 30;
  const MAX_ROW = 540;
  const rows: { id: string; text: string; w: number; tone: string }[][] = [[]];
  let rowW = 0;
  for (const note of notes) {
    const text = formatScience(note.text);
    const w = textWidth(text, FONT.label);
    if (rows[rows.length - 1].length && rowW + GAP + w > MAX_ROW) {
      rows.push([]);
      rowW = 0;
    }
    rowW += (rows[rows.length - 1].length ? GAP : 0) + w;
    rows[rows.length - 1].push({ id: note.id, text, w, tone: note.tone });
  }
  rows.forEach((row, r) => {
    const total = row.reduce((s, n) => s + n.w, 0) + GAP * (row.length - 1);
    let x = cx - total / 2;
    for (const note of row) {
      sketch.text(note.id, [note.text], x, y + r * lineHeight(FONT.label), { role: note.tone === 'muted' ? 'context' : 'primary' });
      x += note.w + GAP;
    }
  });
}

type Molecules = z.infer<typeof MoleculeSchema>;

/** Target box (px) for each structure, by how many share the card, and the range the bond scale may take to reach it. */
const MOLECULE_BOX = [
  { w: 330, h: 175, min: 1.2, max: 2.3 },
  { w: 220, h: 170, min: 1.1, max: 1.8 },
  { w: 160, h: 160, min: 1, max: 1.4 },
];

/**
 * One to three structures side by side, each with its name underneath (the
 * structure of glucose; cis and trans; an acid and its conjugate base).
 * A SMILES string that does not parse falls back to the name written large.
 */
export function layoutMolecules(card: Molecules, sketch: Sketch): void {
  const box = MOLECULE_BOX[card.molecules.length - 1];
  // One scale for all, so bond lengths match across the card: the largest that lets every structure fit its box.
  const natural = card.molecules.map((m) => (m.smiles ? moleculeGeometry(m.smiles, 1) : null)).filter((g) => g !== null);
  const fitScale = Math.min(...natural.map((g) => Math.min(box.w / Math.max(1, g.box.maxX - g.box.minX), box.h / Math.max(1, g.box.maxY - g.box.minY))));
  const scale = natural.length ? Math.max(box.min, Math.min(box.max, fitScale)) : SCALE;
  const items = card.molecules.map((m) => {
    const mol = m.smiles ? moleculeGeometry(m.smiles, scale) : null;
    const name = formatScience(m.name);
    const [w, h] = mol ? [mol.box.maxX - mol.box.minX, mol.box.maxY - mol.box.minY] : [textWidth(name, FONT.heading, true), FONT.heading];
    return { ...m, mol, name, w, h, slot: Math.max(w, textWidth(name, FONT.label, true), m.note ? textWidth(formatScience(m.note), FONT.note) : 0) };
  });
  const tallest = Math.max(...items.map((i) => i.h));
  const nameY = tallest / 2 + 32;
  let x = 0;
  for (const item of items) {
    sketch.part(item.id);
    const cx = x + item.slot / 2;
    if (item.mol) {
      drawMolecule(sketch, item.id, item.mol, cx - item.w / 2, -item.h / 2);
      sketch.text(item.id, [item.name], cx, nameY, { anchor: 'middle', bold: true });
    } else {
      sketch.text(item.id, [item.name], cx, 7, { px: FONT.heading, bold: true, anchor: 'middle' });
    }
    if (item.note) sketch.text(item.id, [formatScience(item.note)], cx, nameY + lineHeight(FONT.label), { px: FONT.note, anchor: 'middle', role: 'context' });
    x += item.slot + 56;
  }
  noteRows(sketch, card.notes, (x - 56) / 2, nameY + lineHeight(FONT.label) * (items.some((i) => i.note) ? 2 : 1) + 14);
}
