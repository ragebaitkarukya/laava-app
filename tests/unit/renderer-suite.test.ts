import { describe, it, expect } from 'vitest';
import { compileSceneGraph } from '../../src/lib/drawing-engine/compiler.ts';
import { solveLabelPlacementsWithResult } from '../../src/lib/drawing-engine/layout-solver.ts';
import {
  DrawingCommandStack,
  createAddEntityCommand,
  createUpdateEntityCommand,
} from '../../src/lib/drawing-engine/command-stack.ts';

describe('SlipPad 2D: Renderer Suite & Fault Tolerance', () => {
  it('handles unparseable functionPlot formulas cleanly without crashing', () => {
    const flawedScene = {
      viewBox: '0 0 640 400',
      theme: { paper: '#FDFBF7', inkPrimary: '#0F172A', inkSecondary: '#2563EB', inkAccent: '#DC2626', inkPurple: '#7C3AED', gridColor: '#E2DEC9', dotGrid: true },
      panels: [{
        id: 'p1',
        rect: { x: 40, y: 40, w: 560, h: 320 },
        entities: [{
          id: 'bad-plot-1',
          panelId: 'p1',
          geometry: {
            generator: 'functionPlot' as const,
            params: {
              expr: 'sin(x +++ /// invalid syntax ***',
              xDomain: [0, 4],
              yDomain: [-1, 1],
              viewport: { x: 100, y: 100, w: 200, h: 140 }
            }
          },
          style: { stroke: '#2563EB', strokeWidth: 2 }
        }],
        labels: []
      }]
    };

    const compiled = compileSceneGraph(flawedScene as any);
    expect(compiled.structuredErrors.some(e => e.entityId === 'bad-plot-1')).toBe(true);
    expect(compiled.honestNotes.some(n => n.includes('bad-plot-1'))).toBe(true);
    expect(compiled.svgMarkup).toContain('could not draw: bad-plot-1');
  });

  it('rejects unresolved anchors with structured errors and zero silent fallback to (320, 200)', () => {
    const orphanLabels = [{
      id: 'lbl-orphan-1',
      targetAnchorId: 'non-existent-shape.c',
      text: 'Orphan Label',
      preferredSide: 'auto' as const,
      fontSize: 14,
      isMath: false
    }];
    const emptyAnchors = new Map<string, any>();

    const layoutRes = solveLabelPlacementsWithResult(orphanLabels as any, emptyAnchors);
    expect(layoutRes.unresolvedErrors.some(e => e.labelId === 'lbl-orphan-1')).toBe(true);
    expect(layoutRes.honestNotes.some(n => n.includes('lbl-orphan-1'))).toBe(true);
    // Must NEVER place at forbidden default (320, 200)
    expect(layoutRes.placements.some(p => p.x === 320 && p.y === 200)).toBe(false);
  });

  it('verifies invertible command stack (undo/redo against scene graph)', () => {
    const stack = new DrawingCommandStack();
    let baseScene = {
      viewBox: '0 0 640 400',
      theme: { paper: '#FDFBF7', inkPrimary: '#0F172A', inkSecondary: '#2563EB', inkAccent: '#DC2626', inkPurple: '#7C3AED', gridColor: '#E2DEC9', dotGrid: true },
      panels: [{
        id: 'p1',
        rect: { x: 0, y: 0, w: 640, h: 400 },
        entities: [],
        labels: []
      }]
    };

    const testEntity = {
      id: 'box-cmd',
      panelId: 'p1',
      geometry: { generator: 'shapeBox' as const, params: { x: 100, y: 100, w: 80, h: 40 } },
      style: { stroke: '#2563EB' }
    };

    // 1. Add Entity
    baseScene = stack.execute(createAddEntityCommand('p1', testEntity as any), baseScene as any) as any;
    expect(baseScene.panels[0].entities).toHaveLength(1);
    expect(stack.canUndo()).toBe(true);

    // 2. Undo Add
    baseScene = stack.undo(baseScene as any)! as any;
    expect(baseScene.panels[0].entities).toHaveLength(0);
    expect(stack.canRedo()).toBe(true);

    // 3. Redo Add
    baseScene = stack.redo(baseScene as any)! as any;
    expect(baseScene.panels[0].entities).toHaveLength(1);

    // 4. Update / Patch
    baseScene = stack.execute(createUpdateEntityCommand('p1', 'box-cmd', { style: { stroke: '#DC2626' } }), baseScene as any) as any;
    expect(baseScene.panels[0].entities[0].style.stroke).toBe('#DC2626');
  });
});
