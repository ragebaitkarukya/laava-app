import { describe, it, expect } from 'vitest';
import {
  validateStageA,
  validateStageB,
  ValidationContext,
} from '../../src/lib/drawing-engine/pipeline-validator.ts';

describe('SlipPad 2D: Streaming Protocol Verification (Stage A & Stage B)', () => {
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

  it('Stage B: group.commit atomicity (group remains uncommitted until commit event)', () => {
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
