import { describe, expect, it } from 'vitest';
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
