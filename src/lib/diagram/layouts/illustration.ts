/**
 * Labelled illustrations: a body (a cell, an organ, a device, the Earth...)
 * with recognisable parts drawn inside it, and callout labels in columns on
 * either side connected by leader lines, the way a textbook figure is drawn.
 *
 * Organic outlines are hand-drawn: a gently uneven loop that overshoots where
 * it closes, as a pen would. The wobble is seeded from the part's id, so the
 * same lesson always draws the same way. (Precise kinds such as plots and
 * geometry stay perfectly crisp.)
 */

import type { z } from 'zod';
import type { IllustrationSchema, Tone } from '../spec';
import type { Role } from '../../drawing-engine/protocol';
import { Sketch, ROLE, INK, type Pt, type Seg, polyline } from '../sketch';
import { FONT, formatScience, textWidth, wrap, lineHeight } from '../text';
import { seeded, handEllipse } from '../../drawing-engine/hand';

type Illustration = z.infer<typeof IllustrationSchema>;
type Glyph = Illustration['parts'][number]['glyph'];

const BODY = { oval: [400, 240], circle: [270, 270], rect: [400, 240], blob: [390, 250], none: [400, 240] } as const;

/** Default size (fraction of body width) and height/width ratio for each glyph. */
const GLYPH: Record<Glyph, { size: number; aspect: number; tone: Tone }> = {
  nucleus: { size: 0.26, aspect: 0.86, tone: 'alt' },
  mitochondrion: { size: 0.17, aspect: 0.5, tone: 'accent' },
  er: { size: 0.26, aspect: 0.55, tone: 'alt' },
  golgi: { size: 0.2, aspect: 0.5, tone: 'accent' },
  ribosomes: { size: 0.12, aspect: 0.7, tone: 'main' },
  vacuole: { size: 0.24, aspect: 0.7, tone: 'input' },
  chloroplast: { size: 0.18, aspect: 0.5, tone: 'output' },
  vesicle: { size: 0.07, aspect: 1, tone: 'warn' },
  oval: { size: 0.2, aspect: 0.6, tone: 'main' },
  circle: { size: 0.16, aspect: 1, tone: 'main' },
  blob: { size: 0.2, aspect: 0.75, tone: 'main' },
  rings: { size: 0.4, aspect: 1, tone: 'main' },
  stack: { size: 0.24, aspect: 0.7, tone: 'main' },
  wave: { size: 0.3, aspect: 0.3, tone: 'main' },
  coil: { size: 0.32, aspect: 0.35, tone: 'main' },
};

/** Plain shapes that, when large, are regions other parts sit in (shells, layers, cytoplasm). */
const REGION_GLYPHS = new Set<Glyph>(['oval', 'circle', 'blob', 'rings', 'vacuole']);
/** Width (fraction of the body) from which a plain shape counts as a region. */
const REGION_MIN = 0.2;
/** Tones for concentric layers, outermost first (the innermost of four is warm, like a core). */
const LAYER_TINT = 0.13;
const LAYER_TONES: Tone[] = ['main', 'alt', 'accent', 'warn', 'output', 'input'];

/** A hand-drawn closed loop around an ellipse (see drawing-engine/hand.ts). */
export function organicLoop(cx: number, cy: number, rx: number, ry: number, key: string): Seg[] {
  return polyline(handEllipse(cx, cy, rx, ry, key));
}

/** Filled organic shape: a hand-drawn outline whose tint fades in as it closes. */
function organicShape(sketch: Sketch, part: string, cx: number, cy: number, rx: number, ry: number, role: Role, key: string, fillOpacity: number, width = 1.8): void {
  // One stroke: the fill tint fades in as the hand-drawn outline closes (SVG fills an open loop as closed).
  sketch.add(part, { kind: 'path', segs: organicLoop(cx, cy, rx, ry, key), role, width, arrow: 'none', dash: 'solid', fill: true, fillOpacity });
}

const stroke = (segs: Seg[], role: Role, width = 1.6): Parameters<Sketch['add']>[1] => ({ kind: 'path', segs, role, width, arrow: 'none', dash: 'solid', fill: false });

/** Draws one glyph centred at (cx, cy), w wide; returns the half-extents used for labels and spacing. */
function drawGlyph(sketch: Sketch, part: string, glyph: Glyph, cx: number, cy: number, w: number, role: Role, tint?: number): { rx: number; ry: number } {
  const h = w * GLYPH[glyph].aspect;
  const rx = w / 2;
  const ry = h / 2;
  const key = `${part}:${glyph}`;
  switch (glyph) {
    case 'nucleus':
      organicShape(sketch, part, cx, cy, rx, ry, role, key, 0.42);
      organicShape(sketch, part, cx + rx * 0.08, cy - ry * 0.05, rx * 0.3, rx * 0.3, role, `${key}:n`, 0.7, 1.4);
      break;
    case 'mitochondrion': {
      organicShape(sketch, part, cx, cy, rx, ry, role, key, 0.45);
      const zig: Pt[] = Array.from({ length: 9 }, (_, i) => [cx - rx * 0.62 + (rx * 1.24 * i) / 8, cy + (i % 2 ? -ry * 0.38 : ry * 0.38)]);
      sketch.add(part, stroke(polyline(zig), role, 1.3));
      break;
    }
    case 'chloroplast': {
      organicShape(sketch, part, cx, cy, rx, ry, role, key, 0.4);
      for (const dx of [-0.42, 0, 0.42]) {
        for (const dy of [-0.25, 0, 0.25]) sketch.add(part, stroke(polyline([[cx + rx * dx - rx * 0.14, cy + ry * dy], [cx + rx * dx + rx * 0.14, cy + ry * dy]]), role, 2));
      }
      break;
    }
    case 'vacuole':
    case 'blob':
    case 'oval':
    case 'circle':
      organicShape(sketch, part, cx, cy, rx, ry, role, key, tint ?? (glyph === 'vacuole' ? 0.22 : 0.3));
      break;
    case 'vesicle':
      organicShape(sketch, part, cx, cy, rx, ry, role, key, 0.45, 1.4);
      break;
    case 'er': {
      // Nested curved membranes studded with ribosome dots on the outer one.
      for (let i = 0; i < 3; i++) {
        const y0 = cy - ry + i * (h / 3.2);
        sketch.add(part, stroke([{ c: 'M', p: [cx - rx, y0 + ry * 0.9] }, { c: 'Q', ctrl: [cx - rx * 0.2, y0 - ry * 0.6], p: [cx + rx, y0 + ry * 0.1] }], role, 1.8));
      }
      for (let t = 0.08; t < 1; t += 0.11) {
        const x = (1 - t) * (1 - t) * (cx - rx) + 2 * (1 - t) * t * (cx - rx * 0.2) + t * t * (cx + rx);
        const y = (1 - t) * (1 - t) * (cy - ry + ry * 0.9 - 4) + 2 * (1 - t) * t * (cy - ry - ry * 0.6 - 4) + t * t * (cy - ry + ry * 0.1 - 4);
        sketch.add(part, { kind: 'ellipse', cx: x, cy: y, rx: 1.8, ry: 1.8, role, fill: true });
      }
      break;
    }
    case 'golgi':
      // Stacked curved cisternae, longest in the middle.
      [0.75, 1, 0.9, 0.65].forEach((len, i) => {
        const y = cy - ry * 0.7 + i * (h / 4.2);
        sketch.add(part, stroke([{ c: 'M', p: [cx - rx * len, y - ry * 0.25] }, { c: 'Q', ctrl: [cx, y + ry * 0.45], p: [cx + rx * len, y - ry * 0.25] }], role, 3));
      });
      break;
    case 'ribosomes': {
      const rnd = seeded(key);
      for (let i = 0; i < 9; i++) sketch.add(part, { kind: 'ellipse', cx: cx + (rnd() - 0.5) * w * 0.9, cy: cy + (rnd() - 0.5) * h * 0.9, rx: 2.2, ry: 2.2, role, fill: true });
      break;
    }
    case 'rings':
      [1, 0.68, 0.36].forEach((k, i) => organicShape(sketch, part, cx, cy, rx * k, ry * k, role, `${key}:${i}`, 0.12 + i * 0.12, 1.6));
      break;
    case 'stack':
      [0, 1, 2].forEach((i) => sketch.add(part, { kind: 'rect', x: cx - rx + i * 5, y: cy - ry + i * (h / 3), w: w - i * 10, h: h / 3 - 4, radius: 6, role, fill: true, hand: true }));
      break;
    case 'wave': {
      const pts: Pt[] = Array.from({ length: 41 }, (_, i) => [cx - rx + (w * i) / 40, cy + Math.sin((i / 40) * Math.PI * 4) * ry]);
      sketch.add(part, stroke(polyline(pts), role, 2));
      break;
    }
    case 'coil': {
      // Two intertwined strands with rungs (a double helix).
      for (const phase of [0, Math.PI]) {
        const pts: Pt[] = Array.from({ length: 49 }, (_, i) => [cx - rx + (w * i) / 48, cy + Math.sin((i / 48) * Math.PI * 4 + phase) * ry]);
        sketch.add(part, stroke(polyline(pts), role, 2));
      }
      for (let i = 2; i < 48; i += 4) {
        const x = cx - rx + (w * i) / 48;
        const dy = Math.sin((i / 48) * Math.PI * 4) * ry;
        sketch.add(part, stroke(polyline([[x, cy + dy], [x, cy - dy]]), 'context', 1));
      }
      break;
    }
  }
  return { rx, ry };
}

interface Placed {
  id: string;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  text?: string;
}

export function layoutIllustration(card: Illustration, sketch: Sketch): void {
  const shape = card.body.shape;
  const [BW, BH] = BODY[shape];
  const [bx, by] = [BW / 2, BH / 2]; // body centre; body spans [0, BW] x [0, BH]

  // 1. The body.
  sketch.part('body');
  const bodyRole = ROLE[card.body.tone];
  if (shape === 'rect') {
    sketch.add('body', { kind: 'rect', x: 0, y: 0, w: BW, h: BH, radius: 18, role: bodyRole, fill: true, hand: true });
  } else if (shape !== 'none') {
    const squash = shape === 'blob' ? 0.96 : 1;
    organicShape(sketch, 'body', bx, by, BW / 2, (BH / 2) * squash, bodyRole, `body:${shape}`, 0.16, 2);
    if (card.body.double) sketch.add('body', stroke(organicLoop(bx, by, BW / 2 - 6, (BH / 2) * squash - 6, 'body:inner'), bodyRole, 1.4));
  }

  // 2. Parts, placed from the model's relative positions, kept inside the body and apart from each other.
  const inside = (p: Placed) => {
    if (shape === 'oval' || shape === 'circle' || shape === 'blob') {
      const ex = (BW / 2 - p.rx - 10) / (BW / 2);
      const ey = (BH / 2 - p.ry - 10) / (BH / 2);
      const dx = (p.cx - bx) / ((BW / 2) * Math.max(0.05, ex));
      const dy = (p.cy - by) / ((BH / 2) * Math.max(0.05, ey));
      const d = Math.hypot(dx, dy);
      if (d > 1) {
        p.cx = bx + (p.cx - bx) / d;
        p.cy = by + (p.cy - by) / d;
      }
    } else {
      // A part bigger than the box is centred on that axis (with no outline drawn, the fit scales it).
      p.cx = 2 * p.rx + 16 > BW ? bx : Math.min(BW - p.rx - 8, Math.max(p.rx + 8, p.cx));
      p.cy = 2 * p.ry + 16 > BH ? by : Math.min(BH - p.ry - 8, Math.max(p.ry + 8, p.cy));
    }
  };
  const placed: Placed[] = card.parts.map((part) => {
    const g = GLYPH[part.glyph];
    const w = Math.min(0.9, part.size ?? g.size) * BW;
    const p: Placed = { id: part.id, cx: part.at[0] * BW, cy: part.at[1] * BH, rx: w / 2, ry: (w * g.aspect) / 2, text: part.text };
    inside(p);
    return p;
  });

  // How each pair relates, decided once from where the model put them. Large plain
  // shapes are regions (shells, layers, cytoplasm): a part placed inside one stays
  // inside it, and a small part on or in one (an electron on its shell) is left
  // where it is. Every other overlapping pair is pushed apart.
  const isRegion = (i: number) => REGION_GLYPHS.has(card.parts[i].glyph) && placed[i].rx * 2 >= REGION_MIN * BW;
  type Relation = 'concentric' | 'nested' | 'free' | 'apart';
  const relation = (i: number, j: number): Relation => {
    const [a, b] = placed[i].rx >= placed[j].rx ? [placed[i], placed[j]] : [placed[j], placed[i]];
    if (!isRegion(placed.indexOf(a))) return 'apart';
    const d = Math.hypot((b.cx - a.cx) / a.rx, (b.cy - a.cy) / a.ry);
    if (b.rx < 0.3 * a.rx && d <= 1.2) return 'free';
    if (d < 0.15) return 'concentric';
    if (d <= 1 && b.rx <= 0.8 * a.rx && b.ry <= 0.8 * a.ry) return 'nested';
    return 'apart';
  };
  const rel = placed.map((_, i) => placed.map((_, j): Relation => (i < j ? relation(i, j) : 'apart')));
  /** Moves the smaller of a nested pair back fully inside the larger (onto its centre if concentric). */
  const keepInside = (a: Placed, b: Placed, concentric: boolean) => {
    const [outer, inner] = a.rx >= b.rx ? [a, b] : [b, a];
    if (concentric) {
      if (inner.cx === outer.cx && inner.cy === outer.cy) return false;
      [inner.cx, inner.cy] = [outer.cx, outer.cy];
      return true;
    }
    const lx = Math.max(0.5, outer.rx - inner.rx - 4);
    const ly = Math.max(0.5, outer.ry - inner.ry - 4);
    const d = Math.hypot((inner.cx - outer.cx) / lx, (inner.cy - outer.cy) / ly);
    if (d <= 1) return false;
    inner.cx = outer.cx + (inner.cx - outer.cx) / d;
    inner.cy = outer.cy + (inner.cy - outer.cy) / d;
    return true;
  };

  // Relaxation passes: keep nested parts inside their regions, push the rest apart, stay inside the body.
  for (let pass = 0; pass < 60; pass++) {
    let moved = false;
    for (let i = 0; i < placed.length; i++)
      for (let j = i + 1; j < placed.length; j++) {
        const [a, b] = [placed[i], placed[j]];
        if (rel[i][j] === 'free') continue;
        if (rel[i][j] === 'nested' || rel[i][j] === 'concentric') {
          if (keepInside(a, b, rel[i][j] === 'concentric')) moved = true;
          continue;
        }
        const dx = (b.cx - a.cx) / (a.rx + b.rx + 6);
        const dy = (b.cy - a.cy) / (a.ry + b.ry + 6);
        const d = Math.hypot(dx, dy);
        if (d >= 1) continue;
        const push = (1 - d) / 2 + 0.01;
        const [ux, uy] = d > 1e-6 ? [dx / d, dy / d] : [1, 0];
        a.cx -= ux * push * (a.rx + b.rx + 6) * 0.5;
        a.cy -= uy * push * (a.ry + b.ry + 6) * 0.5;
        b.cx += ux * push * (a.rx + b.rx + 6) * 0.5;
        b.cy += uy * push * (a.ry + b.ry + 6) * 0.5;
        inside(a);
        inside(b);
        moved = true;
      }
    if (!moved) break;
  }
  // Concentric layers: each is one outline (a "rings" part among other layers is just its own ring),
  // and layers the model left untoned get a tone per depth, so each layer reads apart.
  const layerDepth = (i: number): number | undefined => {
    const ring = placed.map((_, j) => (i < j ? rel[i][j] : rel[j][i]) === 'concentric');
    if (!ring.some(Boolean)) return undefined;
    return placed.filter((p, j) => ring[j] && p.rx > placed[i].rx).length;
  };
  card.parts.forEach((part, i) => {
    sketch.part(part.id, [], ['body']);
    const depth = layerDepth(i);
    const tone = part.tone ?? (depth === undefined ? undefined : LAYER_TONES[depth % LAYER_TONES.length]) ?? GLYPH[part.glyph].tone;
    const glyph = depth !== undefined && part.glyph === 'rings' ? 'circle' : part.glyph;
    // Layers sit on top of one another, so each is tinted lightly; stacked tints would otherwise go opaque.
    drawGlyph(sketch, part.id, glyph, placed[i].cx, placed[i].cy, placed[i].rx * 2, ROLE[tone], depth !== undefined ? LAYER_TINT : undefined);
  });

  // 3. Callouts: label columns left and right of the body, leaders to each part.
  const callouts: { part: string; text: string; target: Pt; side: 'left' | 'right'; toward: Placed | null }[] = [];
  for (const p of placed) if (p.text) callouts.push({ part: p.id, text: p.text, target: [p.cx, p.cy], side: p.cx < bx ? 'left' : 'right', toward: p });
  if (card.body.text && shape !== 'none') {
    const lefts = callouts.filter((c) => c.side === 'left').length;
    const side = lefts <= callouts.length - lefts ? 'left' : 'right';
    const a = side === 'left' ? Math.PI * 1.22 : Math.PI * 1.78; // upper-left / upper-right of the outline
    callouts.push({ part: 'body', text: card.body.text, target: [bx + (BW / 2) * Math.cos(a), by + (BH / 2) * Math.sin(a)], side, toward: null });
  }

  const GAP = 26;
  for (const side of ['left', 'right'] as const) {
    const list = callouts.filter((c) => c.side === side).sort((a, b) => a.target[1] - b.target[1]);
    const lines = list.map((c) => wrap(formatScience(c.text), FONT.label, 130, 2));
    const heights = lines.map((l) => l.length * lineHeight(FONT.label));
    // Ideal y is level with the target; then enforce spacing, top-down then bottom-up within the body's height (+margin).
    const ys = list.map((c) => c.target[1]);
    const top = -24;
    const bottom = BH + 24;
    for (let i = 0; i < ys.length; i++) ys[i] = Math.max(ys[i], i === 0 ? top + heights[0] / 2 : ys[i - 1] + (heights[i - 1] + heights[i]) / 2 + 8);
    for (let i = ys.length - 1; i >= 0; i--) ys[i] = Math.min(ys[i], i === ys.length - 1 ? bottom - heights[i] / 2 : ys[i + 1] - (heights[i + 1] + heights[i]) / 2 - 8);

    list.forEach((c, i) => {
      const x = side === 'left' ? -GAP : BW + GAP;
      const textTop = ys[i] - heights[i] / 2;
      sketch.text(c.part, lines[i], x, textTop + FONT.label * 0.95, { anchor: side === 'left' ? 'end' : 'start', role: INK });
      // Leader: from beside the label to the edge of the part (or the outline point for the body).
      const start: Pt = [x + (side === 'left' ? 6 : -6), ys[i]];
      let end = c.target;
      if (c.toward) {
        const dx = start[0] - c.toward.cx;
        const dy = start[1] - c.toward.cy;
        const k = 1 / Math.hypot(dx / c.toward.rx, dy / c.toward.ry);
        end = [c.toward.cx + dx * k * 0.92, c.toward.cy + dy * k * 0.92];
      }
      sketch.add(c.part, { kind: 'path', segs: polyline([start, end]), role: INK, width: 1.1, arrow: 'none', dash: 'solid', fill: false });
    });
  }
}

/** Text widths for tests and fitting (labels can be long). */
export const labelWidth = (text: string) => textWidth(formatScience(text), FONT.label);
