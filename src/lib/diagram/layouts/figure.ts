/**
 * Ready-made anatomical figures. Some structures cannot be described well
 * enough by a model placing shapes (a neuron came out as ovals in a bubble);
 * for those the engine carries an accurate, hand-drawn figure, and the model
 * only chooses it, reveals its parts in teaching order and narrates. Each
 * part is its own piece with its own callout, so a lesson can build the
 * figure up step by step. Label text can be overridden per part.
 *
 * Subjects and their part ids:
 *   neuron  dendrites, soma, nucleus, axon, myelin, nodes, terminals
 *   heart   outline, vena_cava, right_atrium, right_ventricle, pulmonary_artery,
 *           pulmonary_veins, left_atrium, left_ventricle, aorta, valves, flow
 */

import type { z } from 'zod';
import type { FigureSchema } from '../spec';
import type { Role } from '../../drawing-engine/protocol';
import { Sketch, INK, type Pt, type Seg, type Shape, polyline } from '../sketch';
import { FONT, formatScience } from '../text';
import { seeded } from '../../drawing-engine/hand';
import { organicLoop } from './illustration';

type Figure = z.infer<typeof FigureSchema>;
type Anchor = 'start' | 'middle' | 'end';
type PathShape = Extract<Shape, { kind: 'path' }>;

const stroke = (segs: Seg[], role: Role, width = 1.8, extra: Partial<PathShape> = {}): PathShape => ({ kind: 'path', segs, role, width, arrow: 'none', dash: 'solid', fill: false, ...extra });
const curve = (from: Pt, ctrl: Pt, to: Pt): Seg[] => [{ c: 'M', p: from }, { c: 'Q', ctrl, p: to }];
/** A closed, tinted shape through the given quadratic pieces: [ctrl, point] pairs after the start. */
const blob = (start: Pt, pieces: [Pt, Pt][], role: Role, fillOpacity: number, width = 1.8): PathShape =>
  stroke([{ c: 'M', p: start }, ...pieces.map(([ctrl, p]) => ({ c: 'Q', ctrl, p }) as Seg), { c: 'Z' }], role, width, { fill: true, fillOpacity });
const loop = (cx: number, cy: number, rx: number, ry: number, key: string, role: Role, fillOpacity: number, width = 1.8): PathShape =>
  stroke(organicLoop(cx, cy, rx, ry, key), role, width, { fill: true, fillOpacity });

interface Callout {
  part: string;
  text: string;
  /** Text position (baseline) and anchor. */
  at: Pt;
  anchor: Anchor;
  /** Leader line: from beside the text to the thing named. */
  from: Pt;
  to: Pt;
}

function callouts(sketch: Sketch, list: Callout[], labels: Record<string, string>): void {
  for (const c of list) {
    sketch.text(c.part, [formatScience(labels[c.part] ?? c.text)], c.at[0], c.at[1], { anchor: c.anchor, role: INK });
    sketch.add(c.part, stroke(polyline([c.from, c.to]), INK, 1.1));
  }
}

export function layoutFigure(card: Figure, sketch: Sketch): void {
  if (card.subject === 'neuron') neuron(sketch, card.labels);
  else heart(sketch, card.labels);
}

// ---------------------------------------------------------------- neuron

function neuron(sketch: Sketch, labels: Record<string, string>): void {
  const [cx, cy] = [98, 112];
  const R = 32;

  // Dendrites: branching fibres around the cell body, away from the axon.
  sketch.part('dendrites');
  const rnd = seeded('neuron:dendrites');
  for (const deg of [62, 100, 138, 178, 218, 256, 296]) {
    const a = (deg * Math.PI) / 180 + (rnd() - 0.5) * 0.16;
    const len = 44 + rnd() * 20;
    const from: Pt = [cx + (R - 3) * Math.cos(a), cy - (R - 3) * Math.sin(a)];
    const to: Pt = [cx + (R + len) * Math.cos(a), cy - (R + len) * Math.sin(a)];
    const bend = (rnd() - 0.5) * 22;
    const ctrl: Pt = [(from[0] + to[0]) / 2 - Math.sin(a) * bend, (from[1] + to[1]) / 2 - Math.cos(a) * bend];
    sketch.add('dendrites', stroke(curve(from, ctrl, to), 'structure', 2.4));
    // Two twigs from part-way along.
    for (const side of [-1, 1]) {
      const t = 0.5 + rnd() * 0.2;
      const base: Pt = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
      const b = a + side * (0.55 + rnd() * 0.3);
      const l = 15 + rnd() * 10;
      sketch.add('dendrites', stroke(curve(base, [base[0] + Math.cos(b) * l * 0.5 + side * 2, base[1] - Math.sin(b) * l * 0.5], [base[0] + Math.cos(b) * l, base[1] - Math.sin(b) * l]), 'structure', 1.6));
    }
  }

  // Cell body with its nucleus.
  sketch.part('soma');
  sketch.add('soma', loop(cx, cy, R, R * 0.94, 'neuron:soma', 'structure', 0.3, 2));
  sketch.part('nucleus', [], ['soma']);
  sketch.add('nucleus', loop(cx - 2, cy + 1, 12, 11, 'neuron:nucleus', 'structure', 0.6, 1.6));

  // Axon: one long fibre from the cell body to the terminals.
  const axonEnd = 432;
  sketch.part('axon', [], ['soma']);
  sketch.add('axon', stroke(polyline([[cx + R - 2, cy], [axonEnd, cy]]), 'structure', 3));

  // Myelin: insulating segments wrapped around the axon, with gaps (nodes of Ranvier) between them.
  sketch.part('myelin', [], ['axon']);
  const segments = [152, 222, 292, 362];
  for (const x of segments) sketch.add('myelin', { kind: 'rect', x, y: cy - 11, w: 60, h: 22, radius: 11, role: 'emphasis', fill: true, hand: true });
  sketch.part('nodes', [], ['myelin']);
  for (const x of segments.slice(1)) sketch.add('nodes', { kind: 'ellipse', cx: x - 5, cy, rx: 2.6, ry: 2.6, role: 'error', fill: true });

  // Axon terminals: the fibre branches and ends in small bulbs.
  sketch.part('terminals', [], ['axon']);
  for (const [x, y] of [[480, cy - 46], [494, cy - 16], [494, cy + 16], [480, cy + 46]] as Pt[]) {
    sketch.add('terminals', stroke(curve([axonEnd, cy], [axonEnd + 24, (cy + y) / 2 + (y < cy ? 6 : -6)], [x, y]), 'structure', 2.2));
    sketch.add('terminals', { kind: 'ellipse', cx: x + 3, cy: y, rx: 5.5, ry: 5.5, role: 'structure', fill: true });
  }

  const [top, bottom] = [14, 222];
  callouts(sketch, [
    { part: 'dendrites', text: 'Dendrites', at: [0, top], anchor: 'start', from: [34, top + 6], to: [44, 52] },
    { part: 'nucleus', text: 'Nucleus', at: [118, top], anchor: 'start', from: [130, top + 6], to: [100, 104] },
    { part: 'myelin', text: 'Myelin sheath', at: [262, top], anchor: 'middle', from: [262, top + 6], to: [252, cy - 13] },
    { part: 'terminals', text: 'Axon terminals', at: [512, top], anchor: 'end', from: [470, top + 6], to: [482, cy - 53] },
    { part: 'soma', text: 'Cell body (soma)', at: [24, bottom], anchor: 'start', from: [70, bottom - 16], to: [86, cy + 30] },
    { part: 'axon', text: 'Axon', at: [186, bottom], anchor: 'middle', from: [186, bottom - 16], to: [141, cy + 3] },
    { part: 'nodes', text: 'Node of Ranvier', at: [352, bottom], anchor: 'middle', from: [352, bottom - 16], to: [357, cy + 5] },
  ], labels);
}

// ---------------------------------------------------------------- heart

function heart(sketch: Sketch, labels: Record<string, string>): void {
  const BLUE: Role = 'primary'; // oxygen-poor blood (the heart's right side, on the viewer's left)
  const RED: Role = 'error'; // oxygen-rich blood

  // Outline, the wall between the two sides, and the reminder about left and right.
  sketch.part('outline');
  sketch.add('outline', blob([150, 72], [[[118, 30], [78, 44]], [[30, 62], [36, 120]], [[44, 200], [162, 264]], [[270, 200], [268, 118]], [[270, 60], [222, 44]], [[182, 32], [150, 72]]], RED, 0.07, 2.2));
  sketch.add('outline', stroke(curve([150, 80], [146, 170], [160, 250]), RED, 1.6));
  sketch.text('outline', ["Front view: the heart's right side is on your left"], 150, 296, { anchor: 'middle', px: FONT.note, role: 'context' });

  // Right side: body -> vena cava -> right atrium -> right ventricle -> pulmonary artery -> lungs.
  sketch.part('vena_cava', [], ['outline']);
  sketch.add('vena_cava', stroke(polyline([[66, 4], [66, 94]]), BLUE, 12));
  sketch.part('right_atrium', [], ['outline']);
  sketch.add('right_atrium', loop(98, 112, 36, 26, 'heart:ra', BLUE, 0.36));
  sketch.part('right_ventricle', [], ['outline']);
  sketch.add('right_ventricle', blob([62, 150], [[[66, 205], [146, 240]], [[138, 190], [138, 150]], [[100, 142], [62, 150]]], BLUE, 0.3));
  sketch.part('pulmonary_artery', [], ['outline']);
  sketch.add('pulmonary_artery', stroke(curve([136, 86], [136, 34], [100, 30]), BLUE, 10));

  // Left side: lungs -> pulmonary veins -> left atrium -> left ventricle -> aorta -> body.
  sketch.part('pulmonary_veins', [], ['outline']);
  sketch.add('pulmonary_veins', stroke(polyline([[292, 100], [238, 106]]), RED, 6));
  sketch.add('pulmonary_veins', stroke(polyline([[292, 123], [238, 120]]), RED, 6));
  sketch.part('left_atrium', [], ['outline']);
  sketch.add('left_atrium', loop(204, 112, 34, 25, 'heart:la', RED, 0.36));
  sketch.part('left_ventricle', [], ['outline']);
  sketch.add('left_ventricle', blob([166, 150], [[[160, 195], [170, 244]], [[250, 205], [244, 150]], [[205, 142], [166, 150]]], RED, 0.3));
  sketch.part('aorta', [], ['outline']);
  sketch.add('aorta', stroke([{ c: 'M', p: [168, 86] }, { c: 'Q', ctrl: [166, 14], p: [204, 16] }, { c: 'Q', ctrl: [236, 18], p: [238, 60] }], RED, 11));

  // Valves between each atrium and its ventricle, and the direction the blood moves through them.
  sketch.part('valves', [], ['outline']);
  sketch.add('valves', stroke(polyline([[84, 141], [100, 151], [116, 141]]), INK, 1.8, { hand: false }));
  sketch.add('valves', stroke(polyline([[190, 141], [205, 151], [220, 141]]), INK, 1.8, { hand: false }));
  sketch.part('flow', ['right_atrium', 'right_ventricle', 'left_atrium', 'left_ventricle']);
  sketch.add('flow', stroke(polyline([[100, 120], [100, 182]]), INK, 1.5, { arrow: 'end' }));
  sketch.add('flow', stroke(polyline([[205, 120], [205, 182]]), INK, 1.5, { arrow: 'end' }));

  const [L, Rx] = [-16, 316];
  callouts(sketch, [
    { part: 'vena_cava', text: 'Vena cava', at: [L, 26], anchor: 'end', from: [L + 6, 21], to: [58, 21] },
    { part: 'right_atrium', text: 'Right atrium', at: [L, 112], anchor: 'end', from: [L + 6, 107], to: [64, 110] },
    { part: 'valves', text: 'Tricuspid valve', at: [L, 154], anchor: 'end', from: [L + 6, 149], to: [84, 144] },
    { part: 'right_ventricle', text: 'Right ventricle', at: [L, 202], anchor: 'end', from: [L + 6, 197], to: [78, 188] },
    { part: 'pulmonary_artery', text: 'Pulmonary artery', at: [118, -8], anchor: 'middle', from: [118, -2], to: [118, 30] },
    { part: 'aorta', text: 'Aorta', at: [Rx, 26], anchor: 'start', from: [Rx - 6, 21], to: [241, 38] },
    { part: 'left_atrium', text: 'Left atrium', at: [Rx, 76], anchor: 'start', from: [Rx - 6, 71], to: [226, 96] },
    { part: 'pulmonary_veins', text: 'Pulmonary veins', at: [Rx, 117], anchor: 'start', from: [Rx - 6, 112], to: [294, 112] },
    { part: 'left_ventricle', text: 'Left ventricle', at: [Rx, 202], anchor: 'start', from: [Rx - 6, 197], to: [234, 188] },
  ], labels);
  // The second valve shares the 'valves' part; it has its own callout on the right.
  sketch.text('valves', [formatScience(labels.mitral_valve ?? 'Mitral valve')], Rx, 158, { anchor: 'start', role: INK });
  sketch.add('valves', stroke(polyline([[Rx - 6, 153], [222, 144]]), INK, 1.1));
}
