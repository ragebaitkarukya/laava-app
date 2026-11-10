/**
 * Ray diagrams for one mirror or lens. The model gives the element, its
 * focal length and where the object stands; this layout solves the mirror /
 * thin-lens equation and draws the principal rays and the image, so the
 * diagram is right by construction: the rays really do meet at the image,
 * and its position, size and nature always agree with the numbers.
 *
 * Two principal rays are used, which exist for every case:
 *   mirror  1. parallel to the axis, reflected through (or as if from) the focus
 *           2. to the pole, reflected at an equal angle
 *   lens    1. parallel to the axis, refracted through (or as if from) the focus
 *           2. through the optical centre, undeviated
 * A virtual image is where the rays' backward extensions (dashed) meet.
 */

import type { z } from 'zod';
import type { OpticsSchema } from '../spec';
import type { Role } from '../../drawing-engine/protocol';
import { Sketch, INK, type Pt, type Seg, polyline } from '../sketch';
import { FONT } from '../text';
import { LabelPlacer, around, beside } from '../labels';

type Optics = z.infer<typeof OpticsSchema>;
type Element = Optics['element'];

const W = 470;
const H = 215;
/** An image further than this many times the scene's own size is treated as "at infinity" and not drawn. */
const FAR = 3.2;

const isMirror = (e: Element) => e.endsWith('mirror');
const converging = (e: Element) => e === 'concave-mirror' || e === 'convex-lens';

/**
 * Image distance and magnification (real-is-positive convention):
 * 1/u + 1/v = 1/f with f positive for a converging element, m = -v/u.
 * Returns null when the object sits at the focus (image at infinity).
 */
export function solveImage(element: Element, f: number, u: number): { v: number; m: number } | null {
  const F = converging(element) ? f : -f;
  const inv = 1 / F - 1 / u;
  if (Math.abs(inv) < 1e-9) return null;
  const v = 1 / inv;
  return { v, m: -v / u };
}

const NAMES: Record<Element, string> = {
  'concave-mirror': 'Concave mirror',
  'convex-mirror': 'Convex mirror',
  'convex-lens': 'Convex lens',
  'concave-lens': 'Concave lens',
};

const round = (n: number) => String(+n.toFixed(2)).replace('-', '−');

export function layoutOptics(card: Optics, sketch: Sketch): void {
  const { element, f } = card;
  const mirror = isMirror(element);
  const u = card.object.distance;
  // The paraxial picture needs an object small beside the focal length; a taller one is drawn at this limit.
  const h = Math.min(card.object.height ?? f * 0.45, f * 0.8);
  const F = converging(element) ? f : -f;
  const solved = solveImage(element, f, u);
  const sceneSize = Math.max(u, 2 * f);
  const far = !solved || Math.abs(solved.v) > FAR * sceneSize;
  // Image position: a mirror's real image is in front (left, with the object); a lens's is beyond it (right).
  const image = solved && !far ? { x: mirror ? -solved.v : solved.v, y: solved.m * h, real: solved.v > 0, m: solved.m, v: solved.v } : null;

  // Frame, in the model's units: x right, y up, element at the origin.
  const half = Math.min(mirror ? 1.6 * f : 3 * f, Math.max(h, image ? Math.abs(image.y) : 0) * 1.3 + f * 0.15);
  let x0 = Math.min(-u, -2 * f, image ? image.x : 0);
  let x1 = Math.max(mirror ? 0.4 * f : 2 * f, image ? image.x : 0);
  const pad = (x1 - x0) * 0.07;
  [x0, x1] = [x0 - pad, x1 + pad];
  const yMax = half * 1.08;
  const k = Math.min(W / (x1 - x0), H / (2 * yMax));
  const P = (p: Pt): Pt => [(p[0] - x0) * k, (yMax - p[1]) * k];

  // A mirror's surface: part of a sphere of radius 2f; its edges lean toward the object when concave.
  const R = 2 * f;
  const sag = (y: number) => (mirror ? (converging(element) ? -1 : 1) * (R - Math.sqrt(Math.max(0, R * R - y * y))) : 0);

  const placer = new LabelPlacer();
  const labels: { part: string; text: string; at: Pt; dir: Pt; bold?: boolean }[] = [];
  const line = (part: string, a: Pt, b: Pt, role: Role, opts: { width?: number; arrow?: 'none' | 'end'; dashed?: boolean } = {}) => {
    const [pa, pb] = [P(a), P(b)];
    sketch.add(part, { kind: 'path', segs: polyline([pa, pb]), role, width: opts.width ?? 2, arrow: opts.arrow ?? 'none', dash: opts.dashed ? 'dashed' : 'solid', fill: false });
    placer.reserveLine(pa, pb);
  };
  /** A marked point on the axis, named right under its dot: placed now, before any ray, so the name stays at its point. */
  const dot = (part: string, at: Pt, text: string) => {
    const p = P(at);
    sketch.add(part, { kind: 'ellipse', cx: p[0], cy: p[1], rx: 2.6, ry: 2.6, role: INK, fill: true });
    placer.place(sketch, part, text, FONT.label, [beside(p, [0, 1], 7, FONT.label), beside(p, [0, -1], 7, FONT.label)], INK);
  };

  // 1. Axis, the element, and its marked points.
  sketch.part('axis');
  line('axis', [x0, 0], [x1, 0], 'context', { width: 1.4, dashed: true });
  if (mirror) {
    const pts: Pt[] = Array.from({ length: 25 }, (_, i) => {
      const y = -half + (2 * half * i) / 24;
      return P([sag(y), y]);
    });
    sketch.add('axis', { kind: 'path', segs: polyline(pts), role: 'primary', width: 3, arrow: 'none', dash: 'solid', fill: false, hand: false });
    pts.slice(1).forEach((p, i) => placer.reserveLine(pts[i], p));
    // Hatching on the back (non-reflecting) side.
    for (let i = 1; i < 24; i += 2) sketch.add('axis', { kind: 'path', segs: polyline([pts[i], [pts[i][0] + 7, pts[i][1] + 5]]), role: 'context', width: 1.2, arrow: 'none', dash: 'solid', fill: false, hand: false });
    dot('axis', [-F, 0], 'F');
    dot('axis', [-2 * F, 0], 'C');
  } else {
    const [top, bottom] = [P([0, half]), P([0, -half])];
    const Hpx = (bottom[1] - top[1]) / 2;
    let segs: Seg[];
    if (element === 'concave-lens') {
      const t = Math.max(7, Hpx * 0.16);
      const s = t * 0.7;
      const r = (Hpx * Hpx + s * s) / (2 * s);
      segs = [{ c: 'M', p: [top[0] - t, top[1]] }, { c: 'L', p: [top[0] + t, top[1]] }, { c: 'A', r, large: false, sweep: false, p: [top[0] + t, bottom[1]] }, { c: 'L', p: [top[0] - t, bottom[1]] }, { c: 'A', r, large: false, sweep: false, p: [top[0] - t, top[1]] }];
    } else {
      const s = Math.max(6, Hpx * 0.2);
      const r = (Hpx * Hpx + s * s) / (2 * s);
      segs = [{ c: 'M', p: top }, { c: 'A', r, large: false, sweep: true, p: bottom }, { c: 'A', r, large: false, sweep: true, p: top }];
    }
    sketch.add('axis', { kind: 'path', segs, role: 'primary', width: 2, arrow: 'none', dash: 'solid', fill: true, fillOpacity: 0.16 });
    placer.reserveLine(top, bottom, 6);
    for (const [x, name] of [[-f, 'F'], [f, 'F'], [-2 * f, '2F'], [2 * f, '2F']] as const) if (x > x0 && x < x1) dot('axis', [x, 0], name);
  }
  labels.push({ part: 'axis', text: NAMES[element], at: P([sag(half), half]), dir: [0, -1] });

  // 2. The object.
  sketch.part('object', [], ['axis']);
  line('object', [-u, 0], [-u, h], 'output', { width: 2.6, arrow: 'end' });
  labels.push({ part: 'object', text: 'Object', at: P([-u, h]), dir: [0, -1], bold: true });

  // 3. Two principal rays: in to the element, then out; a diverging pair is traced back (dashed) to the image.
  const tip: Pt = [-u, h];
  const travel = mirror ? -1 : 1; // rays leave a mirror to the left, a lens to the right
  const focus: Pt = mirror ? [-F, 0] : [F, 0];
  const rays: { id: string; role: Role; hit: Pt; dir: Pt }[] = [
    { id: 'ray1', role: 'emphasis', hit: [sag(h), h], dir: [focus[0] - 0, focus[1] - h] },
    { id: 'ray2', role: 'structure', hit: [0, 0], dir: mirror ? [-u, -h] : [u, -h] },
  ];
  for (const ray of rays) {
    // Aim the outgoing ray along the line through the image, so the two rays meet there exactly
    // (the directions above are the same lines; this removes the small offset of the curved surface).
    if (image) ray.dir = [image.x - ray.hit[0], image.y - ray.hit[1]];
    // Light travels away from the element on its outgoing side.
    if (Math.sign(ray.dir[0]) !== travel) ray.dir = [-ray.dir[0], -ray.dir[1]];
    sketch.part(ray.id, [], ['object']);
    line(ray.id, tip, ray.hit, ray.role);
    // Out to the edge of the frame (or, for a real image, a little past it).
    const toEdgeX = ((travel < 0 ? x0 : x1) - ray.hit[0]) / ray.dir[0];
    const toEdgeY = ray.dir[1] === 0 ? Infinity : ((ray.dir[1] > 0 ? yMax : -yMax) * 0.97 - ray.hit[1]) / ray.dir[1];
    let t = Math.min(toEdgeX, toEdgeY);
    if (image?.real) t = Math.min(t, ((image.x - ray.hit[0]) / ray.dir[0]) * 1.28);
    const end: Pt = [ray.hit[0] + ray.dir[0] * t, ray.hit[1] + ray.dir[1] * t];
    line(ray.id, ray.hit, end, ray.role, { arrow: 'end' });
    if (image && !image.real) line(ray.id, ray.hit, [image.x, image.y], ray.role, { width: 1.3, dashed: true });
  }

  // 4. The image, where the rays (or their extensions) meet, and what kind it is.
  sketch.part('image', [], ['ray1', 'ray2']);
  let caption: string;
  if (image) {
    line('image', [image.x, 0], [image.x, image.y], 'error', { width: 2.6, arrow: 'end', dashed: !image.real });
    labels.push({ part: 'image', text: 'Image', at: P([image.x, image.y]), dir: [0, image.y > 0 ? -1 : 1], bold: true });
    const size = Math.abs(Math.abs(image.m) - 1) < 0.03 ? 'same size' : Math.abs(image.m) > 1 ? 'magnified' : 'diminished';
    caption = `${image.real ? 'Real' : 'Virtual'}, ${image.m < 0 ? 'inverted' : 'upright'}, ${size}   (v = ${round(Math.abs(image.v))}, m = ${round(image.m)})`;
  } else {
    caption = solved ? 'The image forms very far away' : 'Object at the focus: the rays leave parallel, image at infinity';
  }

  // Labels last, each placed clear of the rays and of the labels before it.
  for (const l of labels) placer.place(sketch, l.part, l.text, FONT.label, [beside(l.at, l.dir, 9, FONT.label), ...around(l.at, l.dir, 9, FONT.label)], INK, l.bold);
  sketch.text('image', [caption], ((x1 - x0) * k) / 2, 2 * yMax * k + 30, { anchor: 'middle', px: FONT.note, role: 'context' });
}
