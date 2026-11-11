/**
 * What a layout produces: named parts (a node, an edge, a curve...) made of
 * simple shapes in local coordinates. Geometry stays structured (not path
 * strings) so the compiler can translate and scale the whole picture to fit
 * the card, then emit protocol objects.
 */

import type { Role, SceneObject } from '../drawing-engine/protocol';
import type { Tone } from './spec';
import { FONT, textWidth, lineHeight } from './text';

export const ROLE: Record<Tone, Role> = {
  main: 'primary',
  input: 'secondary',
  output: 'output',
  warn: 'error',
  muted: 'context',
  accent: 'emphasis',
  alt: 'structure',
};

/** Dark neutral strokes: chemical structures, marked points. */
export const INK: Role = 'ink';

export type Pt = [number, number];

/** Size of the card's drawing area below the title, in canvas units (see compile.ts). */
export const CONTENT_AREA = { w: 600, h: 304 } as const;

export type Seg =
  | { c: 'M' | 'L'; p: Pt }
  | { c: 'Q'; ctrl: Pt; p: Pt }
  | { c: 'C'; c1: Pt; c2: Pt; p: Pt }
  | { c: 'A'; r: number; large: boolean; sweep: boolean; p: Pt }
  | { c: 'Z' };

export type Shape =
  | { kind: 'rect'; x: number; y: number; w: number; h: number; radius: number; role: Role; fill: boolean; hand?: boolean }
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number; role: Role; fill: boolean; hand?: boolean }
  | { kind: 'poly'; pts: Pt[]; closed: boolean; role: Role; fill: boolean; hand?: boolean }
  | { kind: 'path'; segs: Seg[]; role: Role; width: number; arrow: 'none' | 'end' | 'both'; dash: 'solid' | 'dashed' | 'dotted'; fill: boolean; fillOpacity?: number; hand?: boolean }
  | { kind: 'text'; x: number; y: number; text: string; px: number; bold: boolean; anchor: 'start' | 'middle' | 'end'; role: Role };

export interface Part {
  id: string;
  shapes: Shape[];
  /** Shown automatically once all of these parts are shown (e.g. an edge after both its nodes). */
  after: string[];
  /** Drawn first whenever this part is shown (e.g. a curve needs its axes). */
  needs: string[];
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export class Sketch {
  readonly parts: Part[] = [];
  private readonly byId = new Map<string, Part>();

  part(id: string, after: string[] = [], needs: string[] = []): Part {
    let p = this.byId.get(id);
    if (!p) {
      p = { id, shapes: [], after, needs };
      this.byId.set(id, p);
      this.parts.push(p);
    }
    return p;
  }

  has(id: string): boolean {
    return this.byId.has(id);
  }

  add(partId: string, shape: Shape): void {
    this.part(partId).shapes.push(shape);
  }

  /** Lines of text, the first baseline at y; returns the block height. */
  text(partId: string, lines: string[], x: number, y: number, opts: { px?: number; bold?: boolean; anchor?: 'start' | 'middle' | 'end'; role?: Role } = {}): number {
    const px = opts.px ?? FONT.label;
    lines.forEach((line, i) =>
      this.add(partId, { kind: 'text', x, y: y + i * lineHeight(px), text: line, px, bold: opts.bold ?? false, anchor: opts.anchor ?? 'start', role: opts.role ?? 'primary' })
    );
    return lines.length * lineHeight(px);
  }

  bounds(): Box {
    const box: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    const grow = (x: number, y: number) => {
      box.minX = Math.min(box.minX, x);
      box.minY = Math.min(box.minY, y);
      box.maxX = Math.max(box.maxX, x);
      box.maxY = Math.max(box.maxY, y);
    };
    for (const part of this.parts) for (const s of part.shapes) for (const [x0, y0, x1, y1] of shapeBoxes(s)) grow(x0, y0), grow(x1, y1);
    return box;
  }
}

/** Approximate boxes covered by a shape (text uses font metrics). Used for fitting and for overlap tests. */
export function shapeBoxes(s: Shape): [number, number, number, number][] {
  switch (s.kind) {
    case 'rect':
      return [[s.x, s.y, s.x + s.w, s.y + s.h]];
    case 'ellipse':
      return [[s.cx - s.rx, s.cy - s.ry, s.cx + s.rx, s.cy + s.ry]];
    case 'poly': {
      const xs = s.pts.map((p) => p[0]);
      const ys = s.pts.map((p) => p[1]);
      return [[Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]];
    }
    case 'path': {
      const pts = s.segs.flatMap((g) => (g.c === 'Z' ? [] : g.c === 'Q' ? [g.ctrl, g.p] : g.c === 'C' ? [g.c1, g.c2, g.p] : [g.p]));
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      return [[Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]];
    }
    case 'text': {
      const w = textWidth(s.text, s.px, s.bold);
      const x0 = s.anchor === 'start' ? s.x : s.anchor === 'middle' ? s.x - w / 2 : s.x - w;
      return [[x0, s.y - s.px * 0.8, x0 + w, s.y + s.px * 0.25]];
    }
  }
}

const r1 = (n: number) => Math.round(n * 10) / 10;
/** A path with more straight pieces than this is a sampled curve, not a hand-ruled line. */
const MAX_HAND_SEGS = 8;

/** Emits protocol objects for a shape after mapping local coordinates through `map` (scale k for sizes). */
export function toSceneObject(s: Shape, id: string, map: (p: Pt) => Pt, k: number): SceneObject {
  switch (s.kind) {
    case 'rect': {
      const [x, y] = map([s.x, s.y]);
      return { type: 'rect', id, role: s.role, at: [r1(x), r1(y)], size: [r1(s.w * k), r1(s.h * k)], radius: r1(s.radius * k), fill: s.fill, rough: !!s.hand };
    }
    case 'ellipse': {
      const [cx, cy] = map([s.cx, s.cy]);
      return { type: 'ellipse', id, role: s.role, center: [r1(cx), r1(cy)], rx: r1(s.rx * k), ry: r1(s.ry * k), fill: s.fill, rough: !!s.hand };
    }
    case 'poly':
      return { type: s.closed ? 'polygon' : 'polyline', id, role: s.role, points: s.pts.map((p) => map(p).map(r1) as Pt), fill: s.fill, rough: s.hand ?? true };
    case 'path': {
      const d = s.segs
        .map((g) => {
          if (g.c === 'Z') return 'Z';
          const [x, y] = map(g.p).map(r1);
          if (g.c === 'Q') {
            const [cx, cy] = map(g.ctrl).map(r1);
            return `Q ${cx} ${cy} ${x} ${y}`;
          }
          if (g.c === 'C') {
            const [ax, ay] = map(g.c1).map(r1);
            const [bx, by] = map(g.c2).map(r1);
            return `C ${ax} ${ay} ${bx} ${by} ${x} ${y}`;
          }
          if (g.c === 'A') return `A ${r1(g.r * k)} ${r1(g.r * k)} 0 ${g.large ? 1 : 0} ${g.sweep ? 1 : 0} ${x} ${y}`;
          return `${g.c} ${x} ${y}`;
        })
        .join(' ');
      // A few straight strokes are a drawn line (a side, an arrow, a bond, an axis): traced by hand.
      // Many short ones are a sampled curve (a plotted function, an outline), which is left exactly as computed.
      const straight = s.segs.length <= MAX_HAND_SEGS && !s.fill && s.segs.every((g) => g.c === 'M' || g.c === 'L');
      return { type: 'path', id, role: s.role, d, fill: s.fill, ...(s.fillOpacity !== undefined ? { fillOpacity: s.fillOpacity } : {}), width: s.width, arrow: s.arrow, dash: s.dash, rough: s.hand ?? straight };
    }
    case 'text': {
      const [x, y] = map([s.x, s.y]);
      return {
        type: 'text',
        id,
        role: s.role,
        at: [r1(x), r1(y)],
        text: s.text,
        size: 'label',
        anchor: s.anchor,
        write: true,
        px: Math.max(8, r1(s.px * k)),
        bold: s.bold || undefined,
      };
    }
  }
}

/** Convenience for straight polyline paths. */
export const polyline = (pts: Pt[]): Seg[] => pts.map((p, i) => ({ c: i === 0 ? 'M' : 'L', p }) as Seg);
