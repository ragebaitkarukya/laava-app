import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SceneBuilder } from '../../src/lib/scene3d/build';
import { parseSceneLine, SceneStream, type SceneLine } from '../../src/lib/scene3d/protocol';
import { asksFor3D, hideOffer, NO_TO_OFFER, takeOffer, YES_TO_OFFER } from '../../src/lib/scene3d/offer';
import { scene3dPrompt } from '../../src/lib/scene3d/prompt';
import { sceneMessages, streamScene } from '../../src/lib/scene3d/stream';
import { Scene3DController } from '../../src/lib/scene3d/controller';
import fan from '../../src/lib/scene3d/examples/fan.ndjson?raw';
import jet from '../../src/lib/scene3d/examples/jet.ndjson?raw';

describe('the 3D parts language', () => {
  it('reads every line of the worked examples', () => {
    for (const example of [fan, jet]) {
      const lines = example.trim().split('\n');
      for (const line of lines) expect(parseSceneLine(line).issue, line.slice(0, 80)).toBeNull();
    }
  });

  it('takes what models add (a fence, a trailing comma, a part without "t") and skips what it cannot read', () => {
    expect(parseSceneLine('```json').line).toBeNull();
    expect(parseSceneLine('{"t":"caption","text":"Hi"},').line).toEqual({ t: 'caption', text: 'Hi' });
    expect(parseSceneLine('{"id":"a","shape":"sphere","r":1}').line).toMatchObject({ t: 'part', shape: 'sphere' });
    expect(parseSceneLine('{"t":"part","id":"a","shape":"sphere","r":-1}').issue).not.toBeNull();
    expect(parseSceneLine('{"t":"part","id":"a","shape":"script","code":"alert(1)"}').issue).not.toBeNull();
  });

  it('hands each line over as soon as it is whole', () => {
    const got: SceneLine[] = [];
    const stream = new SceneStream((line) => got.push(line));
    stream.push('{"t":"scene","title":"Fan"}\n{"t":"cap');
    expect(got).toHaveLength(1);
    stream.push('tion","text":"Spins"}');
    stream.end();
    expect(got.map((l) => l.t)).toEqual(['scene', 'caption']);
  });
});

describe('putting a model together (owner, 2026-11-14: "the bicycle frame didn\'t quite meet its wheels")', () => {
  const build = (...lines: string[]) => {
    const builder = new SceneBuilder();
    for (const raw of lines) {
      const { line, issue } = parseSceneLine(raw);
      if (issue) throw new Error(`${issue.why}: ${raw}`);
      builder.add(line!);
    }
    builder.root.updateMatrixWorld(true);
    return builder;
  };
  const ends = (mesh: THREE.Object3D) => new THREE.Box3().setFromObject(mesh);

  it('builds a two-point tube as a bar from one named point exactly to the other', () => {
    const b = build('{"t":"points","p":{"bb":[0,0.3,0],"head":[0.5,0.8,0]}}', '{"t":"part","id":"down_tube","shape":"tube","points":["bb","head"],"r":0.02}');
    const box = ends(b.objects.get('down_tube')!);
    expect(box.min.x).toBeCloseTo(-0.014, 2);
    expect(box.max.x).toBeCloseTo(0.514, 2);
    expect(box.min.y).toBeCloseTo(0.286, 2);
    expect(box.max.y).toBeCloseTo(0.814, 2);
  });

  it('puts a part in a group on the named point itself, not relative to the group', () => {
    const b = build('{"t":"points","p":{"axle":[1,0.5,0]}}', '{"t":"group","id":"wheel","at":[1,0.5,0],"rot":[0,0,30]}', '{"t":"part","id":"hub","shape":"sphere","r":0.05,"at":"axle","group":"wheel"}');
    expect(b.objects.get('hub')!.getWorldPosition(new THREE.Vector3()).toArray().map((v) => +v.toFixed(6))).toEqual([1, 0.5, 0]);
  });

  it('skips a line that names a point never given, and says which', () => {
    const b = build('{"t":"part","id":"stem","shape":"tube","points":["base","neck"],"r":0.01}');
    expect(b.objects.has('stem')).toBe(false);
    expect(b.unknownPoints).toEqual(['base', 'neck']);
  });

  it('finds parts that touch nothing, and a bar with an end in mid-air', () => {
    const b = build(
      '{"t":"points","p":{"axle":[0,0.3,0],"seat":[0.3,0.8,0],"nowhere":[2,2,0]}}',
      '{"t":"part","id":"wheel","shape":"torus","R":0.3,"r":0.02,"at":"axle"}',
      '{"t":"part","id":"hub","shape":"cylinder","r":0.02,"h":0.1,"axis":"z","at":"axle"}',
      '{"t":"part","id":"stay","shape":"tube","points":["axle","seat"],"r":0.01}',
      '{"t":"part","id":"strut","shape":"tube","points":["seat","nowhere"],"r":0.01}',
      '{"t":"part","id":"lamp","shape":"sphere","r":0.03,"at":[1,1,1]}'
    );
    expect(b.looseParts()).toEqual(['strut (second end)', 'lamp']);
  });

  it('names a ring on the ring, not in its hole (an asteroid belt\'s name landed on the Sun)', () => {
    const b = build('{"t":"part","id":"sun","shape":"sphere","r":1,"at":[0,1,0]}', '{"t":"part","id":"belt","shape":"torus","R":6,"r":0.2,"axis":"y","at":[0,1,0],"label":"Asteroid belt"}');
    const label = b.labels.find((l) => l.text === 'Asteroid belt')!;
    const at = label.offset.clone().applyMatrix4(label.object.matrixWorld);
    expect(at.distanceTo(new THREE.Vector3(0, 1, 0))).toBeCloseTo(6);
  });

  it('keeps a force arrow thin for the model, however long it is', () => {
    const b = build('{"t":"scene","title":"Bike","size":[1.8,1.1,0.6]}', '{"t":"arrow","from":[-0.5,0.05,0],"to":[0.7,0.05,0],"label":"Forward"}');
    const arrow = b.root.children[0];
    const box = new THREE.Box3().setFromObject(arrow).getSize(new THREE.Vector3());
    expect(box.x).toBeCloseTo(1.2, 2);
    expect(Math.max(box.y, box.z)).toBeLessThan(0.05);
  });

  it('holds a label still on what spins or beats, and carries it on what orbits', () => {
    const b = build(
      '{"t":"group","id":"wheel","at":[0,0.3,0]}',
      '{"t":"part","id":"tyre","shape":"torus","R":0.3,"r":0.02,"group":"wheel","label":"Wheel"}',
      '{"t":"motion","target":"wheel","kind":"spin","axis":"z","speed":1}',
      '{"t":"part","id":"heart","shape":"sphere","r":0.1,"at":[1,0.3,0]}',
      '{"t":"motion","target":"heart","kind":"pulse","amount":0.1,"period":1}',
      '{"t":"label","text":"Heart","on":"heart"}',
      '{"t":"part","id":"moon","shape":"sphere","r":0.05,"at":[3,0.3,0],"label":"Moon"}',
      '{"t":"motion","target":"moon","kind":"orbit","center":[2,0.3,0],"axis":"y","period":4}'
    );
    const where = () => b.labels.map((l) => l.offset.clone().applyMatrix4(l.object.matrixWorld));
    const before = where();
    b.tick(0.3);
    b.root.updateMatrixWorld(true);
    const after = where();
    expect(after[0].distanceTo(before[0])).toBeCloseTo(0);
    expect(after[1].distanceTo(before[1])).toBeCloseTo(0);
    expect(after[2].distanceTo(before[2])).toBeGreaterThan(0.3);
  });

  it('takes a part written again as the new one', () => {
    const b = build('{"t":"part","id":"a","shape":"sphere","r":0.1,"label":"Ball"}', '{"t":"part","id":"a","shape":"sphere","r":0.2,"label":"Ball"}');
    expect(b.root.children).toHaveLength(1);
    expect(b.labels).toHaveLength(1);
  });

  it('never loses a part to a surface it does not know, or a half-quoted key', () => {
    expect(parseSceneLine('{"t":"part","id":"saddle","shape":"box","size":[0.2,0.04,0.1],"mat":"leather"}').line).toMatchObject({ mat: 'fabric' });
    expect(parseSceneLine('{"t":"part","id":"x","shape":"box","size":[1,1,1],"mat":"unobtainium"}').line).toMatchObject({ mat: 'matte' });
    expect(parseSceneLine('{"t":"part","id":"pilot","shape":"capsule","r":0.2,len":0.4,"axis":"y"}').line).toMatchObject({ len: 0.4 });
  });

  it('moves pistons apart in time: a phase, or a distance the other way', () => {
    const b = build(
      '{"t":"part","id":"p1","shape":"cylinder","r":0.04,"h":0.05,"at":[0,0,0]}',
      '{"t":"part","id":"p2","shape":"cylinder","r":0.04,"h":0.05,"at":[0.1,0,0]}',
      '{"t":"motion","target":"p1","kind":"slide","axis":"y","distance":0.04,"period":1}',
      '{"t":"motion","target":"p2","kind":"slide","axis":"y","distance":0.04,"period":1,"phase":180}'
    );
    b.tick(0.25);
    expect(b.objects.get('p1')!.position.y).toBeCloseTo(0.04);
    expect(b.objects.get('p2')!.position.y).toBeCloseTo(-0.04);
    expect(parseSceneLine('{"t":"motion","target":"p","kind":"slide","distance":-0.04}').issue).toBeNull();
  });
});

describe('when to build in 3D (owner, 2026-11-14: only when asked; otherwise offer)', () => {
  it.each(['show me a fighter jet in 3D', 'make a 3-D model of the heart', 'three dimensional view of DNA', 'can you 3d this'])('asked for: %s', (msg) => {
    expect(asksFor3D(msg)).toBe(true);
  });
  it.each(['how does a fighter jet fly?', 'it rained for 3 days', 'draw the heart'])('not asked for: %s', (msg) => {
    expect(asksFor3D(msg)).toBe(false);
  });

  it('takes the offer mark out of the reply, and never shows it while it streams', () => {
    expect(takeOffer('A jet flies because its wings make lift.\n[3D?]')).toEqual({ text: 'A jet flies because its wings make lift.', offer: true });
    expect(takeOffer('Just words.')).toEqual({ text: 'Just words.', offer: false });
    expect(hideOffer('Wings make lift.\n[3')).toBe('Wings make lift.');
    expect(hideOffer('Wings make lift.\n[3D?]')).toBe('Wings make lift.');
    expect(hideOffer('An array [1, 2]')).toBe('An array [1, 2]');
  });

  it('hears a short yes or no', () => {
    for (const yes of ['yes', 'Yeah sure', 'ok', 'do it', 'Yes, make it in 3D']) expect(YES_TO_OFFER.test(yes)).toBe(true);
    for (const no of ['no', 'nope', 'not now']) expect(NO_TO_OFFER.test(no)).toBe(true);
    expect(YES_TO_OFFER.test('what about the engine?')).toBe(false);
  });
});

describe('the 3D instructions', () => {
  it('teach with the worked example, except when the example is what is asked for', () => {
    expect(scene3dPrompt('a fighter jet')).toContain('How a desk fan works');
    expect(scene3dPrompt('show me a desk fan in 3D')).not.toContain('How a desk fan works');
  });

  it('carry what was seen on the screen', () => {
    const [, user] = sceneMessages([{ role: 'user', content: 'make this in 3D' }], 'An F-16 on a runway.');
    expect(user.content).toContain('An F-16 on a runway.');
  });
});

/** A model that writes the given answer, a line at a time. */
const writes = (answer: string, error?: Error) => async (request: { onDelta: (d: string) => void }) => {
  for (const line of answer.split(/(?<=\n)/)) request.onDelta(line);
  if (error) throw error;
  return answer;
};

describe('building a scene', () => {
  const scene = '{"t":"scene","title":"Ball"}\n{"t":"part","id":"ball","shape":"sphere","r":0.1}\n{"t":"done"}\n';

  it('passes over a model that fails before building, and keeps the first that builds', async () => {
    const asked: string[] = [];
    const lines: SceneLine[] = [];
    const result = await streamScene([{ role: 'user', content: 'a ball in 3D' }], {
      onLine: (l) => lines.push(l),
      complete: (async (request: { model: string; onDelta: (d: string) => void }) => {
        asked.push(request.model);
        if (asked.length === 1) throw new Error('429');
        return writes(scene)(request);
      }) as never,
    });
    expect(result.built).toBe(true);
    expect(asked).toHaveLength(2);
    expect(result.model).toBe(asked[1]);
    expect(lines.map((l) => l.t)).toEqual(['scene', 'part', 'done']);
  });

  it('asks the same model for the rest of a scene cut off part-way, never a second model', async () => {
    const asked: { model: string; continuing: boolean }[] = [];
    const lines: SceneLine[] = [];
    const result = await streamScene([{ role: 'user', content: 'a ball in 3D' }], {
      onLine: (l) => lines.push(l),
      complete: (async (request: { model: string; messages: unknown[]; onDelta: (d: string) => void }) => {
        asked.push({ model: request.model, continuing: request.messages.length > 2 });
        if (asked.length === 1) return writes('{"t":"scene","title":"Ball"}\n{"t":"part","id":"ball","shape":"sphere","r":0.1}\n{"t":"part","id":"sta', new Error('stream ended'))(request);
        return writes('{"t":"part","id":"stand","shape":"cylinder","r":0.02,"h":0.1}\n{"t":"done"}\n')(request);
      }) as never,
    });
    expect(result.built).toBe(true);
    expect(asked.map((a) => a.continuing)).toEqual([false, true]);
    expect(new Set(asked.map((a) => a.model)).size).toBe(1);
    expect(lines.filter((l) => l.t === 'part').map((l) => (l as { id: string }).id)).toEqual(['ball', 'stand']);
  });

  it('is counted like a sketch: one agent task, with what was asked', async () => {
    const seen: { sketch?: boolean; turn?: string }[] = [];
    await streamScene([{ role: 'user', content: 'a ball in 3D' }], {
      turn: 'turn-123456789',
      onLine: () => {},
      complete: (async (request: { sketch?: boolean; turn?: string; onDelta: (d: string) => void }) => {
        seen.push({ sketch: request.sketch, turn: request.turn });
        return writes(scene)(request);
      }) as never,
    });
    expect(seen).toEqual([{ sketch: true, turn: 'turn-123456789' }]);
  });
});

describe('the 3D controller', () => {
  it('builds, and a new build stops the one before', async () => {
    let release: () => void = () => {};
    const controller = new Scene3DController((async (_history: unknown, options: { onLine: (l: SceneLine) => void; signal?: AbortSignal }) => {
      options.onLine({ t: 'scene', title: 'First' });
      await new Promise<void>((resolve) => (release = resolve));
      return { built: true, model: 'm', issues: [], attempts: [] };
    }) as never);
    controller.start([{ role: 'user', content: 'a ball in 3D' }]);
    expect(controller.getSnapshot()).toMatchObject({ status: 'building', title: 'First' });
    controller.cancel();
    expect(controller.getSnapshot().status).toBe('cancelled');
    release();
  });
});

describe('new 3D shapes (owner, 2026-11-14: "introduce new formulas ... picture perfect, accurate models")', () => {
  const build = (raw: string) => {
    const b = new SceneBuilder();
    for (const line of raw.trim().split('\n')) {
      const parsed = parseSceneLine(line);
      if (parsed.issue) throw new Error(parsed.issue.why);
      b.add(parsed.line!);
    }
    b.root.updateMatrixWorld(true);
    return b;
  };

  it('builds every shape of the test sheet', () => {
    const b = build(readFileSync('tests/fixtures/scenes/shapes-sheet.ndjson', 'utf8'));
    expect([...b.objects.keys()]).toEqual(['aorta', 'dna', 'cochlea', 'gut', 'stomach', 'knot']);
  });

  it('tapers a tube as asked, and runs a coil from its start to its end', () => {
    const b = build('{"t":"part","id":"horn","shape":"tube","points":[[0,0,0],[1,0,0]],"r":[0.2,0.02]}\n{"t":"part","id":"spring","shape":"coil","at":[0,0,0],"to":[0,1,0],"R":0.1,"turns":5,"r":0.01}');
    const horn = new THREE.Box3().setFromObject(b.objects.get('horn')!);
    expect(horn.max.y).toBeCloseTo(0.2, 1);
    const spring = new THREE.Box3().setFromObject(b.objects.get('spring')!);
    expect(spring.max.y - spring.min.y).toBeCloseTo(1.02, 1);
    expect(spring.max.x).toBeCloseTo(0.11, 2);
  });

  it('leaves out a curve whose formula is not maths', () => {
    const b = build('{"t":"part","id":"bad","shape":"curve","x":"process.exit()","y":"t","z":"0","r":0.01}');
    expect(b.objects.has('bad')).toBe(false);
  });
});

describe('3D labels never on one another (owner, 2026-11-15: "the labelling of the 3D model is cluttered")', () => {
  it('spreads labels that want the same place, even where rounding puts one a hair short of clear', async () => {
    const { spreadLabels } = await import('../../src/components/scene3d/Scene3DView');
    // The eye turned round, as measured: five labels wanted the spot under "Retina".
    const at: [number, number, number][] = [[378.3, 82.1, 54], [378.9, 88.2, 54], [340.8, 94.6, 59], [337.0, 104.8, 38], [329.8, 127.5, 47], [343.5, 112.4, 44], [508.5, 250.3, 83], [293.9, 137.1, 98]];
    const wanted = at.map(([x, y, w]) => ({ x, y, vis: true, chip: { w, h: 26 } }));
    spreadLabels(wanted, 718, 402, 10);
    for (let a = 0; a < wanted.length; a++)
      for (let b = a + 1; b < wanted.length; b++) {
        const [p, q] = [wanted[a], wanted[b]];
        const apart = Math.abs(p.x - q.x) >= (p.chip.w + q.chip.w) / 2 || Math.abs(p.y - q.y) >= 26;
        expect(apart, `${a} and ${b}`).toBe(true);
      }
  });
});

describe('a request for a 3D model is never an agent job', () => {
  it('keeps "show me X in 3D" for the 3D builder, and app or file requests for agents', async () => {
    const { builds3D } = await import('../../src/lib/scene3d/offer');
    for (const m of ['Show me a car engine in 3D', 'make a 3D model of the heart', 'a three-dimensional solar system please']) expect(builds3D(m), m).toBe(true);
    for (const m of ['open my 3D file in Blender', 'download a 3d model website', 'how does a car engine work?']) expect(builds3D(m), m).toBe(false);
  });
});

describe('3D lines the models get slightly wrong', () => {
  // Live, 2026-11-16: all five lobes of a model of the lungs were written with "scale" and no "r", and dropped.
  it('reads a sphere sized by "scale" alone as a unit sphere stretched to those radii', async () => {
    const { parseSceneLine } = await import('../../src/lib/scene3d/protocol');
    const { line } = parseSceneLine('{"t":"part","id":"r_lung","shape":"sphere","at":[0.07,0.28,-0.02],"scale":[0.06,0.07,0.06],"mat":"tissue"}');
    expect(line).toMatchObject({ shape: 'sphere', r: 1, scale: [0.06, 0.07, 0.06] });
  });
});
