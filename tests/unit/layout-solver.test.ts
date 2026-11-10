import { describe, it, expect } from 'vitest';
import {
  solveLabelPlacementsWithResult,
  type ObstacleBox,
} from '../../src/lib/drawing-engine/layout-solver.ts';
import type { SceneLabel, SceneAnchor } from '../../src/lib/drawing-engine/types.ts';

describe('SlipPad 2D: Layout Solver & Collision Placer', () => {
  it('places flowchart_loop connector labels with 0 overlaps (no dropped labels)', () => {
    const anchors = new Map<string, SceneAnchor>([
      ['conn-hit.mid', { x: 660, y: 228, normal: { dx: 0, dy: -1 } }],
      ['conn-miss.c', { x: 660, y: 303, normal: { dx: 1, dy: 0 } }],
      ['conn-loop-back.c', { x: 380, y: 368, normal: { dx: 0, dy: -1 } }],
    ]);

    const labels: SceneLabel[] = [
      { id: 'lbl-hit', targetAnchorId: 'conn-hit.mid', text: 'Cache Hit?', preferredSide: 'top', fontSize: 13 },
      { id: 'lbl-miss', targetAnchorId: 'conn-miss.c', text: 'Miss', preferredSide: 'right', fontSize: 13 },
      { id: 'lbl-writeback', targetAnchorId: 'conn-loop-back.c', text: 'Write Back & Return', preferredSide: 'top', fontSize: 13 },
    ];

    const obstacles: ObstacleBox[] = [
      { id: 'heading', type: 'heading', bbox: { minX: 0, minY: 0, maxX: 1000, maxY: 44, w: 1000, h: 44 } },
      { id: 'node-check', type: 'shape', bbox: { minX: 560, minY: 120, maxX: 760, maxY: 200, w: 200, h: 80 } },
    ];

    const res = solveLabelPlacementsWithResult(labels, anchors, { w: 1000, h: 600 }, obstacles);
    expect(res.placements).toHaveLength(3);
    expect(res.unresolvedErrors).toHaveLength(0);
    expect(res.overlapCountsByType['text-vs-text']).toBe(0);
    expect(res.overlapCountsByType['text-vs-shape']).toBe(0);
    expect(res.overlapCountsByType['leader-vs-text']).toBe(0);
    expect(res.overlapCountsByType['leader-vs-leader']).toBe(0);
    expect(res.overlapCountsByType['leader-vs-stroke']).toBe(0);
  });

  it('triggers NUMBERED KEY fallback on 20 and 30 dense clusters with ZERO overlaps', () => {
    // 20 labels clustered within 25px of (320, 200)
    const anchors20 = new Map<string, SceneAnchor>();
    const labels20: SceneLabel[] = [];
    const obstacles20: ObstacleBox[] = [
      { id: 'hub-20', type: 'shape', bbox: { minX: 295, minY: 175, maxX: 345, maxY: 225, w: 50, h: 50 } },
    ];
    for (let i = 0; i < 20; i++) {
      const angle = (i * 2 * Math.PI) / 20;
      const ax = 320 + 25 * Math.cos(angle);
      const ay = 200 + 25 * Math.sin(angle);
      anchors20.set(`hub20-${i}`, { x: ax, y: ay, normal: { dx: Math.cos(angle), dy: Math.sin(angle) } });
      labels20.push({ id: `p20-${i}`, targetAnchorId: `hub20-${i}`, text: `Point #${i + 1}`, preferredSide: 'auto', fontSize: 11 });
    }

    const res20 = solveLabelPlacementsWithResult(labels20, anchors20, { w: 640, h: 400 }, obstacles20);
    expect(res20.placements).toHaveLength(20);
    expect(res20.placements.every(p => p.keyNumber !== undefined && p.keyBadge !== undefined)).toBe(true);
    expect(res20.overlapCountsByType['leader-vs-leader']).toBe(0);
    expect(res20.overlapCountsByType['leader-vs-stroke']).toBe(0);
    expect(res20.overlapCountsByType['leader-vs-text']).toBe(0);
    expect(res20.overlapCountsByType['text-vs-text']).toBe(0);
    expect(res20.overlapCountsByType['text-vs-shape']).toBe(0);

    // 30 labels clustered within 30px of (320, 200)
    const anchors30 = new Map<string, SceneAnchor>();
    const labels30: SceneLabel[] = [];
    const obstacles30: ObstacleBox[] = [
      { id: 'hub-30', type: 'shape', bbox: { minX: 290, minY: 170, maxX: 350, maxY: 230, w: 60, h: 60 } },
    ];

    for (let i = 0; i < 30; i++) {
      const angle = (i * 2 * Math.PI) / 30;
      const ax = 320 + 30 * Math.cos(angle);
      const ay = 200 + 30 * Math.sin(angle);
      anchors30.set(`hub30-${i}`, { x: ax, y: ay, normal: { dx: Math.cos(angle), dy: Math.sin(angle) } });
      labels30.push({ id: `dense-${i}`, targetAnchorId: `hub30-${i}`, text: `N${i + 1}`, preferredSide: 'auto', fontSize: 12 });
    }

    const res30 = solveLabelPlacementsWithResult(labels30, anchors30, { w: 640, h: 400 }, obstacles30);
    expect(res30.placements).toHaveLength(30);
    expect(res30.placements.every(p => p.keyNumber !== undefined && p.keyBadge !== undefined)).toBe(true);
    // Strict C5 condition: all overlaps and leader crossings must be 0
    expect(res30.overlapCountsByType['text-vs-text']).toBe(0);
    expect(res30.overlapCountsByType['text-vs-shape']).toBe(0);
    expect(res30.overlapCountsByType['text-vs-heading']).toBe(0);
    expect(res30.overlapCountsByType['leader-vs-leader']).toBe(0);
    expect(res30.overlapCountsByType['leader-vs-stroke']).toBe(0);
    expect(res30.overlapCountsByType['leader-vs-text']).toBe(0);
  });

  it('places boundary labels strictly inside card margins', () => {
    const anchorsEdge = new Map<string, SceneAnchor>([
      ['edge-left', { x: 25, y: 150, normal: { dx: 1, dy: 0 } }],
      ['edge-right', { x: 615, y: 150, normal: { dx: -1, dy: 0 } }],
      ['edge-bottom', { x: 320, y: 385, normal: { dx: 0, dy: -1 } }],
    ]);
    const labelsEdge: SceneLabel[] = [
      { id: 'lbl-edge-l', targetAnchorId: 'edge-left', text: 'Left Margin Item', preferredSide: 'right', fontSize: 13 },
      { id: 'lbl-edge-r', targetAnchorId: 'edge-right', text: 'Right Margin Item', preferredSide: 'left', fontSize: 13 },
      { id: 'lbl-edge-b', targetAnchorId: 'edge-bottom', text: 'Bottom Margin Item', preferredSide: 'top', fontSize: 13 },
    ];
    const resEdge = solveLabelPlacementsWithResult(labelsEdge, anchorsEdge, { w: 640, h: 400 });
    expect(resEdge.placements).toHaveLength(3);
    for (const pl of resEdge.placements) {
      expect(pl.bbox.minX).toBeGreaterThanOrEqual(15);
      expect(pl.bbox.maxX).toBeLessThanOrEqual(625);
      expect(pl.bbox.minY).toBeGreaterThanOrEqual(15);
      expect(pl.bbox.maxY).toBeLessThanOrEqual(390);
    }
  });
});
