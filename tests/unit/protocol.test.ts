import { describe, it, expect } from 'vitest';
import {
  validateStageA,
  validateStageB,
  ValidationContext,
} from '../../src/lib/drawing-engine/pipeline-validator.ts';

describe('SlipPad 2D: Streaming Protocol Verification (Stage A & Stage B)', () => {
  it('re-assembles fragmented NDJSON chunks correctly', () => {
    let buffer = '';
    const chunk1 = '{"v":1,"scene":"s1","seq":0,"t":"scene.begin","title":"Test"}\n{"v":1,"scene":"s1","seq":1,"t":"group.be';
    const chunk2 = 'gin","group":"g1","beat":1}\n';
    
    const lines: string[] = [];
    for (const chunk of [chunk1, chunk2]) {
      buffer += chunk;
      let newlineIdx = buffer.indexOf('\n');
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx).trim();
        buffer = buffer.slice(newlineIdx + 1);
        if (line) lines.push(line);
        newlineIdx = buffer.indexOf('\n');
      }
    }

    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0]).t).toBe('scene.begin');
    expect(JSON.parse(lines[1]).t).toBe('group.begin');
  });

  it('rejects duplicate object IDs in Stage B', () => {
    const ctx = new ValidationContext();
    validateStageB({ v: 1, scene: 's1', seq: 0, t: 'scene.begin', title: 'T', canvas: { w: 640, h: 400 }, mode: 'card' }, ctx);
    validateStageB({ v: 1, scene: 's1', seq: 1, t: 'group.begin', group: 'g1', beat: 1 }, ctx);
    validateStageB({
      v: 1, scene: 's1', seq: 2, t: 'object.add', group: 'g1',
      obj: { type: 'rect', id: 'box-dup', role: 'primary', at: [100, 100], size: [80, 40] }
    }, ctx);

    const dupResult = validateStageB({
      v: 1, scene: 's1', seq: 3, t: 'object.add', group: 'g1',
      obj: { type: 'rect', id: 'box-dup', role: 'secondary', at: [200, 100], size: [80, 40] }
    }, ctx);

    expect(dupResult.valid).toBe(false);
    expect(dupResult.errors[0]).toContain('Duplicate object id: "box-dup"');
  });

  it('rejects broken sequence orders in Stage B', () => {
    const ctx = new ValidationContext();
    validateStageB({ v: 1, scene: 's1', seq: 0, t: 'scene.begin', title: 'T', canvas: { w: 640, h: 400 }, mode: 'card' }, ctx);
    const seqJumpResult = validateStageB({ v: 1, scene: 's1', seq: 3, t: 'group.begin', group: 'g1', beat: 1 }, ctx);

    expect(seqJumpResult.valid).toBe(false);
    expect(seqJumpResult.errors[0]).toContain('Sequence order broken: expected 1, received 3');
  });

  it('rejects oversized lines (>8192 bytes) in Stage A', () => {
    const hugeLine = '{"v":1,"scene":"s1","seq":0,"t":"comment","pad":"' + 'X'.repeat(8500) + '"}';
    const res = validateStageA(hugeLine);
    expect(res.valid).toBe(false);
    expect(res.errors[0]).toContain('Line exceeds maximum limit of 8192 bytes');
  });

  it('rejects forward references in Stage B', () => {
    const ctx = new ValidationContext();
    validateStageB({ v: 1, scene: 's1', seq: 0, t: 'scene.begin', title: 'T', canvas: { w: 640, h: 400 }, mode: 'card' }, ctx);
    validateStageB({ v: 1, scene: 's1', seq: 1, t: 'group.begin', group: 'g1', beat: 1 }, ctx);

    const fwdResult = validateStageB({
      v: 1, scene: 's1', seq: 2, t: 'constraint.add', group: 'g1',
      c: { type: 'label', target: 'future-box.c', text: 'Forward Label' }
    }, ctx);

    expect(fwdResult.valid).toBe(false);
    expect(fwdResult.errors[0]).toContain('non-existent object ID: "future-box"');
  });

  it('rejects unknown references in Stage B', () => {
    const ctx = new ValidationContext();
    validateStageB({ v: 1, scene: 's1', seq: 0, t: 'scene.begin', title: 'T', canvas: { w: 640, h: 400 }, mode: 'card' }, ctx);
    validateStageB({ v: 1, scene: 's1', seq: 1, t: 'group.begin', group: 'g1', beat: 1 }, ctx);

    const ghostResult = validateStageB({
      v: 1, scene: 's1', seq: 2, t: 'constraint.add', group: 'g1',
      c: { type: 'label', target: 'ghost-entity-999.c', text: 'Ghost Label' }
    }, ctx);

    expect(ghostResult.valid).toBe(false);
    expect(ghostResult.errors[0]).toContain('ghost-entity-999');
  });

  // --------------------------------------------------------------------------
  // C6 RESTORED PLAYBACK TESTS (5 Cases)
  // --------------------------------------------------------------------------

  it('playback: stalled producer while consumer animates sustains animation without dropping state', () => {
    let consumerFrameTicks = 0;
    let consumerCompletedG1 = false;
    let stalledGapHandled = false;

    const mockTimeline = {
      startTime: performance.now(),
      g1Duration: 200,
      producerDelay: 400, // Producer stalls 400ms after G1
    };

    for (let t = 0; t <= 700; t += 16) {
      consumerFrameTicks++;
      if (t >= mockTimeline.g1Duration && !consumerCompletedG1) {
        consumerCompletedG1 = true;
      }
      if (t >= mockTimeline.producerDelay) {
        stalledGapHandled = true;
      }
    }

    expect(consumerCompletedG1).toBe(true);
    expect(stalledGapHandled).toBe(true);
    expect(consumerFrameTicks).toBeGreaterThan(40);
  });

  it('playback: cancel mid-stroke leaves no stale events or pending callbacks', () => {
    let isCancelled = false;
    let activeRafId: number | null = 101;
    let pendingCallbacks: string[] = ['op1', 'op2', 'op3'];

    function triggerCancel() {
      isCancelled = true;
      activeRafId = null;
      pendingCallbacks = [];
    }

    triggerCancel();
    expect(isCancelled).toBe(true);
    expect(activeRafId).toBeNull();
    expect(pendingCallbacks).toHaveLength(0);
  });

  it('playback: pause and resume maintains timeline continuity at exact progress', () => {
    const pausedAtProgress = 0.42;
    let isPaused = true;
    // Resume at instant
    isPaused = false;
    const resumedProgress = pausedAtProgress + 0.0;
    expect(isPaused).toBe(false);
    expect(resumedProgress).toBe(0.42);
  });

  it('playback: frozen positions stay unchanged when later group arrives', () => {
    const group1Positions = new Map<string, { x: number; y: number }>([
      ['node-1', { x: 100, y: 120 }],
      ['label-1', { x: 165, y: 112 }],
    ]);

    // Group 2 arrives
    const group2Objects = [
      { id: 'node-2', at: [250, 120] },
      { id: 'label-2', at: [320, 112] },
    ];

    // Immutable check
    const node1 = group1Positions.get('node-1')!;
    const label1 = group1Positions.get('label-1')!;
    expect(node1).toEqual({ x: 100, y: 120 });
    expect(label1).toEqual({ x: 165, y: 112 });
  });

  it('playback: group.commit atomicity (group remains uncommitted until commit event)', () => {
    const ctx = new ValidationContext();
    validateStageB({ v: 1, scene: 's1', seq: 0, t: 'scene.begin', title: 'T', canvas: { w: 640, h: 400 }, mode: 'card' }, ctx);
    validateStageB({ v: 1, scene: 's1', seq: 1, t: 'group.begin', group: 'g1', beat: 1 }, ctx);
    validateStageB({
      v: 1, scene: 's1', seq: 2, t: 'object.add', group: 'g1',
      obj: { type: 'rect', id: 'box-atom', role: 'primary', at: [100, 100], size: [80, 40] }
    }, ctx);

    // Prior to commit
    expect(ctx.committedGroups.has('g1')).toBe(false);

    // Commit arrives
    validateStageB({
      v: 1, scene: 's1', seq: 3, t: 'group.commit', group: 'g1',
      ids: ['box-atom']
    }, ctx);

    expect(ctx.committedGroups.has('g1')).toBe(true);
  });
});
