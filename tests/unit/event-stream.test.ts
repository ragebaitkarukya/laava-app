import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { SlipPadEventStream, type StreamIssue } from '../../src/lib/drawing-engine/event-stream.ts';
import type { SlipPadEvent } from '../../src/lib/drawing-engine/protocol.ts';

const FIXTURE_DIR = path.resolve(__dirname, '../phase1_fixtures');

function collect(chunks: string[], finish = true) {
  const events: SlipPadEvent[] = [];
  const issues: StreamIssue[] = [];
  const stream = new SlipPadEventStream({ onEvent: (e) => events.push(e), onIssue: (i) => issues.push(i) });
  for (const c of chunks) stream.push(c);
  if (finish) stream.end();
  return { events, issues };
}

/** Deterministic pseudo-random chunking so a failure is reproducible. */
function chunkify(text: string, seed: number, maxLen = 23): string[] {
  const chunks: string[] = [];
  let state = seed;
  for (let i = 0; i < text.length; ) {
    state = (state * 1103515245 + 12345) % 2 ** 31;
    const len = 1 + (state % maxLen);
    chunks.push(text.slice(i, i + len));
    i += len;
  }
  return chunks;
}

describe('SlipPad 2D: incremental NDJSON event stream', () => {
  for (const file of ['pythagorean_proof.ndjson', 'flowchart_loop.ndjson', 'numbered_list.ndjson']) {
    it(`yields identical events for ${file} whether whole or fragmented`, () => {
      const text = fs.readFileSync(path.join(FIXTURE_DIR, file), 'utf-8');
      const whole = collect([text]);
      expect(whole.issues).toEqual([]);
      expect(whole.events.length).toBe(text.split('\n').filter((l) => l.trim()).length);

      for (const seed of [1, 7, 42]) {
        expect(collect(chunkify(text, seed)).events).toEqual(whole.events);
      }
    });
  }

  it('emits an event as soon as its line completes, not at end of stream', () => {
    const events: SlipPadEvent[] = [];
    const stream = new SlipPadEventStream({ onEvent: (e) => events.push(e) });
    stream.push('{"v":1,"scene":"s1","seq":0,"t":"scene.begin","title":"T"}\n{"v":1,"scene":"s1","seq":1,"t":"group.be');
    expect(events.map((e) => e.t)).toEqual(['scene.begin']);
    stream.push('gin","group":"g1","beat":1}\n');
    expect(events.map((e) => e.t)).toEqual(['scene.begin', 'group.begin']);
  });

  it('applies protocol defaults to emitted events', () => {
    const { events } = collect(['{"v":1,"scene":"s1","seq":0,"t":"scene.begin","title":"T"}\n']);
    expect(events[0]).toMatchObject({ canvas: { w: 1000, h: 600 }, mode: 'card' });
  });

  it('flushes a final line that has no trailing newline only on end()', () => {
    const line = '{"v":1,"scene":"s1","seq":0,"t":"scene.begin","title":"T"}';
    expect(collect([line], false).events).toHaveLength(0);
    expect(collect([line], true).events).toHaveLength(1);
  });

  it('skips markdown fences and blank lines', () => {
    const { events, issues } = collect([
      '```json\n\n{"v":1,"scene":"s1","seq":0,"t":"scene.begin","title":"T"}\n```\n',
    ]);
    expect(events).toHaveLength(1);
    expect(issues).toEqual([]);
  });

  it('drops a schema-invalid line, reports it, and keeps accepting later events', () => {
    const { events, issues } = collect([
      '{"v":1,"scene":"s1","seq":0,"t":"scene.begin","title":"T"}\n',
      '{"v":1,"scene":"s1","seq":1,"t":"group.begin","group":"g1","beat":1}\n',
      '{"v":1,"scene":"s1","seq":2,"t":"object.add","group":"g1","obj":{"type":"hexagon","id":"x","role":"primary"}}\n',
      '{"v":1,"scene":"s1","seq":3,"t":"object.add","group":"g1","obj":{"type":"rect","id":"box","role":"primary","at":[100,100],"size":[80,40]}}\n',
      '{"v":1,"scene":"s1","seq":4,"t":"group.commit","group":"g1","ids":["box"]}\n',
    ]);
    expect(issues).toHaveLength(1);
    expect(issues[0].stage).toBe('A');
    expect(events.map((e) => e.t)).toEqual(['scene.begin', 'group.begin', 'object.add', 'group.commit']);
    expect(events.map((e) => e.seq)).toEqual([0, 1, 2, 3]);
  });

  it('stamps v, seq and scene so model lines need only the event body', () => {
    const { events, issues } = collect([
      '{"t":"scene.begin","title":"T"}\n',
      '{"t":"group.begin","group":"g1","beat":1}\n',
      '{"v":1,"scene":"x","req":9,"t":"group.commit","group":"g1","ids":[]}\n', // mistyped seq key
    ]);
    expect(issues).toEqual([]);
    expect(events.map((e) => [e.v, e.seq, e.scene])).toEqual([
      [1, 0, 'lesson'],
      [1, 1, 'lesson'],
      [1, 2, 'x'],
    ]);
  });

  it('drops an invalid-JSON line without breaking the sequence', () => {
    const { events, issues } = collect([
      '{"v":1,"scene":"s1","seq":0,"t":"scene.begin","title":"T"}\n',
      '{"v":1,"scene":"s1","seq":1,"t":"group.begin",,}\n',
      '{"v":1,"scene":"s1","seq":2,"t":"scene.end"}\n',
    ]);
    expect(issues.map((i) => i.stage)).toEqual(['A']);
    expect(events.map((e) => e.t)).toEqual(['scene.begin', 'scene.end']);
  });

  it('reports Stage B violations such as duplicate ids', () => {
    const { events, issues } = collect([
      '{"v":1,"scene":"s1","seq":0,"t":"scene.begin","title":"T"}\n',
      '{"v":1,"scene":"s1","seq":1,"t":"group.begin","group":"g1","beat":1}\n',
      '{"v":1,"scene":"s1","seq":2,"t":"object.add","group":"g1","obj":{"type":"rect","id":"box","role":"primary","at":[100,100],"size":[80,40]}}\n',
      '{"v":1,"scene":"s1","seq":3,"t":"object.add","group":"g1","obj":{"type":"rect","id":"box","role":"primary","at":[200,100],"size":[80,40]}}\n',
    ]);
    expect(issues).toHaveLength(1);
    expect(issues[0].stage).toBe('B');
    expect(issues[0].errors[0]).toMatch(/Duplicate object id/);
    expect(events).toHaveLength(3);
  });
});

describe('SlipPad 2D: meaning-preserving repairs of model lines', () => {
  it('keeps a shape with an unknown role, recoloured as primary, and reports the repair', () => {
    const { events, issues } = collect([
      '{"t":"scene.begin","title":"T"}\n',
      '{"t":"group.begin","group":"g1","beat":1}\n',
      '{"t":"object.add","group":"g1","obj":{"type":"rect","id":"box","role":"highlight","at":[100,100],"size":[80,40]}}\n',
    ]);
    expect(events).toHaveLength(3);
    expect(events[2]).toMatchObject({ obj: { role: 'primary' } });
    expect(issues).toEqual([expect.objectContaining({ stage: 'repair', errors: ['role "highlight" -> "primary"'] })]);
  });

  it('lower-cases camelCase ids consistently so references still resolve', () => {
    const { events, issues } = collect([
      '{"t":"scene.begin","title":"T"}\n',
      '{"t":"group.begin","group":"g1","beat":1}\n',
      '{"t":"object.add","group":"g1","obj":{"type":"rect","id":"inputBox","role":"primary","at":[100,100],"size":[80,40]}}\n',
      '{"t":"object.add","group":"g1","obj":{"type":"line","id":"toOut","role":"context","from":"inputBox.e","to":[400,120]}}\n',
      '{"t":"group.commit","group":"g1","ids":["inputBox","toOut"]}\n',
      '{"t":"constraint.add","group":"g1","c":{"type":"label","target":"inputBox.n","text":"input"}}\n',
    ]);
    expect(issues.every((i) => i.stage === 'repair')).toBe(true);
    expect(events.map((e) => e.t)).toEqual(['scene.begin', 'group.begin', 'object.add', 'object.add', 'group.commit', 'constraint.add']);
    expect(events[3]).toMatchObject({ obj: { id: 'toout', from: 'inputbox.e' } });
    expect(events[4]).toMatchObject({ ids: ['inputbox', 'toout'] });
    expect(events[5]).toMatchObject({ c: { target: 'inputbox.n' } });
  });

  it('still drops lines whose problem would change the drawing', () => {
    const { events, issues } = collect([
      '{"t":"scene.begin","title":"T"}\n',
      '{"t":"group.begin","group":"g1","beat":1}\n',
      '{"t":"object.add","group":"g1","obj":{"type":"rect","id":"box","role":"primary","at":[100,100]}}\n', // no size
    ]);
    expect(events).toHaveLength(2);
    expect(issues.map((i) => i.stage)).toEqual(['A']);
  });
});
