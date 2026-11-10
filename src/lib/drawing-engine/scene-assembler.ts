/**
 * Laava SlipPad 2D: append-only scene assembler.
 *
 * Folds validated protocol events into committed groups. A group becomes
 * visible only on its group.commit, and once committed it is frozen: its
 * objects and its solved label placements never change when later groups
 * arrive. Each group's labels are solved at commit time against the label
 * boxes of every earlier group, so later labels route around earlier ones.
 */

import type { Point, SceneObject, SlipPadEvent } from './protocol.ts';
import type { PreferredSide, SceneAnchor, SceneLabel } from './types.ts';
import { SLIPPAD_CONFIG } from './config.ts';
import { solveLabelPlacementsWithResult, type ObstacleBox, type SolvedLabelPlacement } from './layout-solver.ts';

type LineObject = Extract<SceneObject, { type: 'line' }>;

/** A scene object whose line endpoints are resolved to canvas points. */
export type RenderObject = Exclude<SceneObject, LineObject> | (LineObject & { from: Point; to: Point });

export interface CommittedGroup {
  readonly id: string;
  readonly beat: number;
  readonly narration?: string;
  readonly objects: readonly RenderObject[];
  readonly labels: readonly SolvedLabelPlacement[];
}

export interface AssembledScene {
  readonly sceneId: string;
  readonly title: string;
  /** Drawing coordinate space, from scene.begin. */
  readonly canvas: { readonly w: number; readonly h: number };
  readonly groups: readonly CommittedGroup[];
  readonly chips: readonly string[];
  readonly notes: readonly string[];
  readonly ended: boolean;
}

export const EMPTY_SCENE: AssembledScene = Object.freeze({
  sceneId: '',
  title: '',
  canvas: { w: SLIPPAD_CONFIG.canvas.w, h: SLIPPAD_CONFIG.canvas.h },
  groups: [],
  chips: [],
  notes: [],
  ended: false,
});

interface PendingGroup {
  id: string;
  beat: number;
  objects: SceneObject[];
  labels: { target: string; text: string; side: PreferredSide; isMath: boolean }[];
}

const SIDE_FROM_COMPASS: Record<string, PreferredSide> = {
  n: 'top',
  s: 'bottom',
  e: 'right',
  w: 'left',
  auto: 'auto',
};

export class SceneAssembler {
  private scene: AssembledScene = EMPTY_SCENE;
  private pending: PendingGroup | null = null;
  private readonly anchors = new Map<string, SceneAnchor>();
  private readonly narrationByBeat = new Map<number, string>();
  private labelCount = 0;

  get snapshot(): AssembledScene {
    return this.scene;
  }

  /** Applies one event. Returns true when the visible scene changed. */
  ingest(event: SlipPadEvent): boolean {
    switch (event.t) {
      case 'scene.begin':
        this.scene = { ...this.scene, sceneId: event.scene, title: event.title, canvas: { w: event.canvas.w, h: event.canvas.h } };
        return true;

      case 'group.begin':
        this.pending = { id: event.group, beat: event.beat, objects: [], labels: [] };
        return false;

      case 'object.add':
        this.pendingFor(event.group)?.objects.push(event.obj);
        return false;

      case 'constraint.add':
        if (event.c.type === 'label') {
          this.pendingFor(event.group)?.labels.push({
            target: event.c.target,
            text: event.c.text,
            side: SIDE_FROM_COMPASS[event.c.side] ?? 'auto',
            isMath: event.c.isMath,
          });
        }
        return false;

      case 'narration.add':
        this.narrationByBeat.set(event.beat, event.text);
        return false;

      case 'group.commit': {
        const group = this.pendingFor(event.group);
        if (!group) return false;
        this.pending = null;
        this.commit(group);
        return true;
      }

      case 'chips.add':
        this.scene = { ...this.scene, chips: [...this.scene.chips, ...event.options] };
        return true;

      case 'scene.end':
        this.scene = { ...this.scene, ended: true };
        return true;

      case 'object.patch':
        // Committed groups are frozen; patches are not rendered yet.
        return false;
    }
  }

  private pendingFor(groupId: string): PendingGroup | null {
    return this.pending && this.pending.id === groupId ? this.pending : null;
  }

  private commit(group: PendingGroup): void {
    const notes: string[] = [];

    // Anchors first, so lines and labels in this group may reference shapes added before them.
    for (const obj of group.objects) {
      for (const [key, pt] of anchorsOf(obj)) this.anchors.set(key, { id: key, ...pt });
    }

    const objects: RenderObject[] = [];
    for (const obj of group.objects) {
      const resolved = this.resolveLine(obj);
      if (resolved) objects.push(resolved);
      else notes.push(`Dropped "${obj.id}": line endpoint reference did not resolve`);
    }
    // Line anchors depend on resolved endpoints.
    for (const obj of objects) {
      if (obj.type === 'line') for (const [key, pt] of anchorsOf(obj)) this.anchors.set(key, { id: key, ...pt });
    }

    const labels = this.solveLabels(group, notes);

    const committed: CommittedGroup = Object.freeze({
      id: group.id,
      beat: group.beat,
      narration: this.narrationByBeat.get(group.beat),
      objects: Object.freeze(objects),
      labels: Object.freeze(labels),
    });

    this.scene = {
      ...this.scene,
      groups: [...this.scene.groups, committed],
      notes: notes.length ? [...this.scene.notes, ...notes] : this.scene.notes,
    };
  }

  private resolveLine(obj: SceneObject): RenderObject | null {
    if (obj.type !== 'line') return obj;
    const from = this.resolvePoint(obj.from);
    const to = this.resolvePoint(obj.to);
    return from && to ? { ...obj, from, to } : null;
  }

  private resolvePoint(ref: string | Point): Point | null {
    if (Array.isArray(ref)) return ref;
    const anchor = this.anchors.get(ref);
    return anchor ? [anchor.x, anchor.y] : null;
  }

  private solveLabels(group: PendingGroup, notes: string[]): SolvedLabelPlacement[] {
    if (group.labels.length === 0) return [];

    const sceneLabels: SceneLabel[] = group.labels.map((l) => ({
      id: `label-${this.labelCount++}`,
      targetAnchorId: l.target,
      text: l.text,
      preferredSide: l.side,
      isMath: l.isMath,
      fontSize: SLIPPAD_CONFIG.tokens.fontSizeLabel,
    }));

    const earlierLabels: ObstacleBox[] = this.scene.groups.flatMap((g) =>
      g.labels.map((p) => ({ id: p.id, type: 'label' as const, bbox: p.bbox }))
    );

    const result = solveLabelPlacementsWithResult(
      sceneLabels,
      this.anchors,
      { w: SLIPPAD_CONFIG.canvas.w, h: SLIPPAD_CONFIG.canvas.h },
      earlierLabels
    );
    notes.push(...result.honestNotes);
    return result.placements;
  }
}

/** Named anchor points (center, compass, vertices, edge midpoints) a label or line may target. */
function anchorsOf(obj: SceneObject | RenderObject): [string, Omit<SceneAnchor, 'id'>][] {
  const out: [string, Omit<SceneAnchor, 'id'>][] = [];
  const add = (key: string, x: number, y: number, normal?: { dx: number; dy: number }) =>
    out.push([key, normal ? { x, y, normal } : { x, y }]);

  switch (obj.type) {
    case 'text':
    case 'check':
    case 'badge':
    case 'marker':
      add(obj.id, obj.at[0], obj.at[1]);
      add(`${obj.id}.c`, obj.at[0], obj.at[1]);
      break;

    case 'rect': {
      const [x, y] = obj.at;
      const [w, h] = obj.size;
      add(obj.id, x + w / 2, y + h / 2);
      add(`${obj.id}.c`, x + w / 2, y + h / 2);
      add(`${obj.id}.n`, x + w / 2, y, { dx: 0, dy: -1 });
      add(`${obj.id}.s`, x + w / 2, y + h, { dx: 0, dy: 1 });
      add(`${obj.id}.e`, x + w, y + h / 2, { dx: 1, dy: 0 });
      add(`${obj.id}.w`, x, y + h / 2, { dx: -1, dy: 0 });
      break;
    }

    case 'ellipse': {
      const [cx, cy] = obj.center;
      add(obj.id, cx, cy);
      add(`${obj.id}.c`, cx, cy);
      add(`${obj.id}.n`, cx, cy - obj.ry, { dx: 0, dy: -1 });
      add(`${obj.id}.s`, cx, cy + obj.ry, { dx: 0, dy: 1 });
      add(`${obj.id}.e`, cx + obj.rx, cy, { dx: 1, dy: 0 });
      add(`${obj.id}.w`, cx - obj.rx, cy, { dx: -1, dy: 0 });
      break;
    }

    case 'blob':
      add(obj.id, obj.center[0], obj.center[1]);
      add(`${obj.id}.c`, obj.center[0], obj.center[1]);
      break;

    case 'polyline':
    case 'polygon':
    case 'curve':
    case 'tube': {
      const pts = obj.points;
      const n = pts.length;
      let cx = 0;
      let cy = 0;
      pts.forEach((pt, i) => {
        cx += pt[0];
        cy += pt[1];
        add(`${obj.id}.v${i}`, pt[0], pt[1]);
        const next = pts[(i + 1) % n];
        const dx = next[0] - pt[0];
        const dy = next[1] - pt[1];
        const len = Math.hypot(dx, dy) || 1;
        add(`${obj.id}.e${i}`, (pt[0] + next[0]) / 2, (pt[1] + next[1]) / 2, { dx: -dy / len, dy: dx / len });
      });
      add(obj.id, pts[0][0], pts[0][1]);
      add(`${obj.id}.c`, cx / n, cy / n);
      break;
    }

    case 'line': {
      if (!Array.isArray(obj.from) || !Array.isArray(obj.to)) break;
      const [x1, y1] = obj.from;
      const [x2, y2] = obj.to;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const normal = { dx: -dy / len, dy: dx / len };
      add(obj.id, (x1 + x2) / 2, (y1 + y2) / 2, normal);
      add(`${obj.id}.mid`, (x1 + x2) / 2, (y1 + y2) / 2, normal);
      add(`${obj.id}.c`, (x1 + x2) / 2, (y1 + y2) / 2, normal);
      break;
    }

    case 'path': {
      // Straight-segment paths (connectors) get vertices plus a midpoint measured
      // along the path, so a label lands on the path rather than off its bend.
      const pts = straightPathPoints(obj.d);
      if (!pts) break;
      pts.forEach(([x, y], i) => add(`${obj.id}.v${i}`, x, y));
      const mid = pointAtHalfLength(pts);
      add(obj.id, mid.x, mid.y, mid.normal);
      add(`${obj.id}.mid`, mid.x, mid.y, mid.normal);
      add(`${obj.id}.c`, mid.x, mid.y, mid.normal);
      break;
    }
  }
  return out;
}

/** Absolute points of a path made only of M/L/H/V/Z commands; null if it has curves or arcs. */
export function straightPathPoints(d: string): Point[] | null {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [];
  const pts: Point[] = [];
  let x = 0;
  let y = 0;
  let cmd = '';
  for (let i = 0; i < tokens.length; ) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
    const num = () => Number(tokens[i++]);
    switch (cmd) {
      case 'M': case 'L': x = num(); y = num(); break;
      case 'm': case 'l': x += num(); y += num(); break;
      case 'H': x = num(); break;
      case 'h': x += num(); break;
      case 'V': y = num(); break;
      case 'v': y += num(); break;
      case 'Z': case 'z': if (pts.length) [x, y] = pts[0]; break;
      default: return null;
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    pts.push([x, y]);
  }
  return pts.length >= 2 ? pts : null;
}

function pointAtHalfLength(pts: Point[]): { x: number; y: number; normal: { dx: number; dy: number } } {
  const lengths = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  let remaining = lengths.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < lengths.length; i++) {
    if (remaining <= lengths[i] && lengths[i] > 0) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[i + 1];
      const t = remaining / lengths[i];
      const dx = (x2 - x1) / lengths[i];
      const dy = (y2 - y1) / lengths[i];
      return { x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t, normal: { dx: -dy, dy: dx } };
    }
    remaining -= lengths[i];
  }
  const [x, y] = pts[pts.length - 1];
  return { x, y, normal: { dx: 0, dy: -1 } };
}
