import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { PlaybackScheduler, EASINGS } from '../../src/lib/drawing-engine/playback-scheduler.ts';
import { SceneAssembler, straightPathPoints, type AssembledScene, type CommittedGroup } from '../../src/lib/drawing-engine/scene-assembler.ts';
import type { SlipPadEvent } from '../../src/lib/drawing-engine/protocol.ts';

type Item = { id: string; durationMs: number };
const linear = () => new PlaybackScheduler<Item>(EASINGS.linear, 0);

function fixtureEvents(file: string): SlipPadEvent[] {
  const text = fs.readFileSync(path.resolve(__dirname, '../phase1_fixtures', file), 'utf-8');
  return text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}

describe('PlaybackScheduler', () => {
  it('stalled producer: idles when drained, then starts the late item from zero at arrival', () => {
    const s = linear();
    s.enqueue([{ id: 'g1-a', durationMs: 200 }], 0);
    expect(s.tick(100).active).toMatchObject({ item: { id: 'g1-a' }, progress: 0.5 });

    const drained = s.tick(250);
    expect(drained.completed.map((i) => i.id)).toEqual(['g1-a']);
    expect(drained.active).toBeNull();
    expect(s.idle).toBe(true);

    // Producer stalls 450 ms, then the next group arrives.
    expect(s.tick(700).active).toBeNull();
    s.enqueue([{ id: 'g2-a', durationMs: 200 }], 700);
    expect(s.tick(700).active).toMatchObject({ item: { id: 'g2-a' }, progress: 0 });
    expect(s.tick(800).active).toMatchObject({ item: { id: 'g2-a' }, progress: 0.5 });
  });

  it('plays items back to back with the configured gap', () => {
    const s = new PlaybackScheduler<Item>(EASINGS.linear, 10);
    s.enqueue([{ id: 'a', durationMs: 100 }, { id: 'b', durationMs: 100 }], 0);
    expect(s.tick(100).completed.map((i) => i.id)).toEqual(['a']);
    expect(s.tick(105).active).toMatchObject({ item: { id: 'b' }, progress: 0 }); // inside the gap
    expect(s.tick(160).active).toMatchObject({ item: { id: 'b' }, progress: 0.5 });
  });

  it('a late frame never skips items: the next item starts at that frame', () => {
    const s = new PlaybackScheduler<Item>(EASINGS.linear, 10);
    s.enqueue([
      { id: 'a', durationMs: 100 },
      { id: 'b', durationMs: 100 },
      { id: 'c', durationMs: 100 },
    ], 0);
    // One 250 ms jank frame completes only 'a'; 'b' then gets its full 100 ms.
    const late = s.tick(250);
    expect(late.completed.map((i) => i.id)).toEqual(['a']);
    expect(late.active).toMatchObject({ item: { id: 'b' }, progress: 0 });
    expect(s.tick(300).active).toMatchObject({ item: { id: 'b' }, progress: 0.5 });
  });

  it('cancel mid-stroke drops the active and queued items', () => {
    const s = linear();
    s.enqueue([{ id: 'a', durationMs: 400 }, { id: 'b', durationMs: 400 }], 0);
    expect(s.tick(200).active?.item.id).toBe('a');
    s.cancel();
    expect(s.idle).toBe(true);
    expect(s.tick(300)).toEqual({ active: null, completed: [] });
    expect(s.tick(5000)).toEqual({ active: null, completed: [] });
  });

  it('pause and resume continue from exactly the paused progress', () => {
    const s = linear();
    s.enqueue([{ id: 'a', durationMs: 1000 }], 0);
    expect(s.tick(420).active?.progress).toBeCloseTo(0.42, 12);
    s.pause(420);
    expect(s.tick(2000).active?.progress).toBeCloseTo(0.42, 12);
    s.resume(3000);
    expect(s.tick(3000).active?.progress).toBeCloseTo(0.42, 12);
    expect(s.tick(3100).active?.progress).toBeCloseTo(0.52, 12);
  });

  it('applies ease-out quad by default', () => {
    const s = new PlaybackScheduler<Item>(undefined, 0);
    s.enqueue([{ id: 'a', durationMs: 100 }], 0);
    expect(s.tick(50).active?.progress).toBeCloseTo(0.75, 12);
  });
});

describe('SceneAssembler', () => {
  it('group.commit atomicity: a group is invisible until its commit arrives', () => {
    const a = new SceneAssembler();
    const events = fixtureEvents('pythagorean_proof.ndjson');
    const firstCommit = events.findIndex((e) => e.t === 'group.commit');
    for (const e of events.slice(0, firstCommit)) a.ingest(e);
    expect(a.snapshot.groups).toHaveLength(0);
    expect(a.ingest(events[firstCommit])).toBe(true);
    expect(a.snapshot.groups).toHaveLength(1);
  });

  it('frozen positions: committed groups and their labels are unchanged when later groups arrive', () => {
    const events = fixtureEvents('pythagorean_proof.ndjson');
    const a = new SceneAssembler();
    const history: CommittedGroup[][] = [];
    const snapshots: AssembledScene[] = [];

    for (const e of events) {
      if (a.ingest(e) && e.t === 'group.commit') {
        snapshots.push(a.snapshot);
        history.push(structuredClone(a.snapshot.groups) as CommittedGroup[]);
      }
    }
    expect(snapshots.length).toBeGreaterThan(2);
    const final = a.snapshot.groups;
    snapshots.forEach((snap, i) => {
      snap.groups.forEach((g, j) => {
        expect(final[j]).toBe(g); // same object: never rebuilt
        expect(structuredClone(final[j])).toEqual(history[i][j]); // never mutated
        expect(Object.isFrozen(g)).toBe(true);
      });
    });
  });

  it.each(['flowchart_loop.ndjson', 'pythagorean_proof.ndjson'])('%s: labels from different groups get distinct ids and never overlap', (file) => {
    const a = new SceneAssembler();
    for (const e of fixtureEvents(file)) a.ingest(e);
    expect(a.snapshot.groups.filter((g) => g.labels.length > 0).length).toBeGreaterThanOrEqual(2);
    const labels = a.snapshot.groups.flatMap((g) => g.labels);
    expect(new Set(labels.map((l) => l.id)).size).toBe(labels.length);
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const p = labels[i].bbox;
        const q = labels[j].bbox;
        const overlap = p.minX < q.maxX && q.minX < p.maxX && p.minY < q.maxY && q.minY < p.maxY;
        expect(overlap, `${labels[i].text} vs ${labels[j].text}`).toBe(false);
      }
    }
  });

  it('resolves line endpoint references to the referenced shape anchors', () => {
    const a = new SceneAssembler();
    const evs: SlipPadEvent[] = [
      { v: 1, scene: 's', seq: 0, t: 'scene.begin', title: 'T', canvas: { w: 1000, h: 600 }, mode: 'card' },
      { v: 1, scene: 's', seq: 1, t: 'group.begin', group: 'g1', beat: 1 },
      { v: 1, scene: 's', seq: 2, t: 'object.add', group: 'g1', obj: { type: 'rect', id: 'box', role: 'primary', at: [100, 100], size: [80, 40], radius: 0, fill: false, rough: false } },
      { v: 1, scene: 's', seq: 3, t: 'object.add', group: 'g1', obj: { type: 'ellipse', id: 'dot', role: 'output', center: [400, 120], rx: 10, ry: 10, fill: false, rough: false } },
      { v: 1, scene: 's', seq: 4, t: 'object.add', group: 'g1', obj: { type: 'line', id: 'edge', role: 'primary', from: 'box.e', to: 'dot.w', dash: 'solid', arrow: 'end', route: 'straight', width: 2 } },
      { v: 1, scene: 's', seq: 5, t: 'group.commit', group: 'g1', ids: ['box', 'dot', 'edge'] },
    ];
    evs.forEach((e) => a.ingest(e));
    const line = a.snapshot.groups[0].objects.find((o) => o.id === 'edge');
    expect(line).toMatchObject({ from: [180, 120], to: [390, 120] });
  });

  it('attaches each beat\'s narration to its group', () => {
    const a = new SceneAssembler();
    for (const e of fixtureEvents('pythagorean_proof.ndjson')) a.ingest(e);
    const narrated = a.snapshot.groups.filter((g) => g.narration);
    expect(narrated.length).toBeGreaterThan(0);
  });
});

describe('path anchors', () => {
  it('parses straight-segment paths and rejects curves', () => {
    expect(straightPathPoints('M 580 368 L 180 368 L 180 256')).toEqual([[580, 368], [180, 368], [180, 256]]);
    expect(straightPathPoints('M10 10 h 20 v 30 Z')).toEqual([[10, 10], [30, 10], [30, 40], [10, 10]]);
    expect(straightPathPoints('M 0 0 Q 10 10 20 0')).toBeNull();
  });

  it('places a label targeting a connector path on the path (flowchart fixture)', () => {
    const a = new SceneAssembler();
    for (const e of fixtureEvents('flowchart_loop.ndjson')) a.ingest(e);
    expect(a.snapshot.notes.filter((n) => n.includes('conn-loop-back'))).toEqual([]);
    const label = a.snapshot.groups.flatMap((g) => g.labels).find((l) => l.text === 'Write Back & Return');
    // Midpoint along M 580 368 L 180 368 L 180 256 (total 512): 256 from the start, on the bottom edge.
    expect(label?.anchorPoint ?? label?.anchorDot).toMatchObject({ x: 324, y: 368 });
  });
});
