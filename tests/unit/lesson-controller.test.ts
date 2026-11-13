import { describe, it, expect } from 'vitest';
import { LessonController } from '../../src/lib/lesson-controller.ts';
import type { LessonResult } from '../../src/lib/lesson-stream.ts';
import type { SlipPadEvent } from '../../src/lib/drawing-engine/protocol.ts';

const ev = (seq: number, body: object) => ({ v: 1, scene: 'lesson', seq, ...body }) as SlipPadEvent;
const SCENE = [
  ev(0, { t: 'scene.begin', title: 'Box', canvas: { w: 1000, h: 600 }, mode: 'card' }),
  ev(1, { t: 'group.begin', group: 'g1', beat: 1 }),
  ev(2, { t: 'group.commit', group: 'g1', ids: [] }),
];
const result = (outcome: 'drew' | 'declined' | 'empty'): LessonResult => ({
  drew: outcome === 'drew',
  events: outcome === 'drew' ? SCENE.length : 0,
  issues: [],
  attempts: [{ model: 'm', outcome, ms: 1 }],
  timings: { firstEventMs: null, firstCommitMs: null, totalMs: 1 },
});

/** A fake stream the test drives by hand. */
function fakeStream() {
  const runs: { onEvent: (e: SlipPadEvent) => void; onCommitted?: (title: string | null) => void; signal?: AbortSignal; finish: (r: LessonResult) => void; fail: (e: Error) => void }[] = [];
  const stream = ((_h: unknown, opts: { onEvent: (e: SlipPadEvent) => void; onCommitted?: (title: string | null) => void; signal?: AbortSignal }) =>
    new Promise<LessonResult>((finish, fail) => runs.push({ ...opts, finish, fail }))) as never;
  return { stream, runs };
}

const ask = (c: LessonController, q: string) => c.start([{ role: 'user', content: q }]);
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('LessonController', () => {
  it('goes running -> drawing (publishing per committed group) -> done', async () => {
    const { stream, runs } = fakeStream();
    const c = new LessonController(stream);
    const seen: string[] = [];
    c.subscribe(() => seen.push(`${c.getSnapshot().status}:${c.getSnapshot().cards[0]?.events.length ?? 0}`));

    ask(c, 'draw a box');
    expect(c.getSnapshot()).toMatchObject({ id: 1, status: 'running', question: 'draw a box', cards: [] });
    SCENE.forEach((e) => runs[0].onEvent(e));
    expect(c.getSnapshot()).toMatchObject({ status: 'drawing', title: 'Box' });
    expect(c.getSnapshot().cards[0].events).toHaveLength(3);
    runs[0].finish(result('drew'));
    await tick();
    expect(c.getSnapshot().status).toBe('done');
    expect(seen).toEqual(['running:0', 'running:0', 'drawing:3', 'done:3']);
  });

  it('says "sketching" the moment a drawing is certain, before its first stroke (with its title when known)', async () => {
    const { stream, runs } = fakeStream();
    const c = new LessonController(stream);
    ask(c, 'how does the heart pump blood?');
    expect(c.getSnapshot().status).toBe('running'); // still deciding: nothing is shown yet
    runs[0].onCommitted?.('Four chambers of the heart');
    expect(c.getSnapshot()).toMatchObject({ status: 'sketching', title: 'Four chambers of the heart', cards: [] });
    SCENE.forEach((e) => runs[0].onEvent(e));
    expect(c.getSnapshot().status).toBe('drawing');
    // Stopping while sketching is a stop like any other.
    ask(c, 'and the lungs?');
    runs[1].onCommitted?.(null);
    expect(c.getSnapshot().status).toBe('sketching');
    c.cancel();
    expect(c.getSnapshot().status).toBe('cancelled');
  });

  it('keeps the previous drawing when the next question is declined', async () => {
    const { stream, runs } = fakeStream();
    const c = new LessonController(stream);
    ask(c, 'draw a box');
    SCENE.forEach((e) => runs[0].onEvent(e));
    runs[0].finish(result('drew'));
    await tick();

    ask(c, 'what time zone is Tokyo in?');
    runs[1].finish(result('declined'));
    await tick();
    expect(c.getSnapshot()).toMatchObject({ id: 2, status: 'declined', error: null });
    expect(c.getSnapshot().cards[0].events).toHaveLength(3);
  });

  it('reports a safe failure message when no model produced a sketch', async () => {
    const { stream, runs } = fakeStream();
    const c = new LessonController(stream);
    ask(c, 'draw a box');
    runs[0].finish(result('empty'));
    await tick();
    expect(c.getSnapshot().status).toBe('failed');
    expect(c.getSnapshot().error).toMatch(/Couldn't draw/);

    ask(c, 'again');
    runs[1].fail(new Error('AI Gateway HTTP 502: {"secret":"internal"}'));
    await tick();
    expect(c.getSnapshot().status).toBe('failed');
    expect(c.getSnapshot().error).not.toMatch(/502|secret/);
  });

  it('ignores late events from a superseded lesson and aborts it', async () => {
    const { stream, runs } = fakeStream();
    const c = new LessonController(stream);
    ask(c, 'first');
    ask(c, 'second');
    expect(runs[0].signal?.aborted).toBe(true);
    SCENE.forEach((e) => runs[0].onEvent(e));
    runs[0].finish(result('drew'));
    await tick();
    expect(c.getSnapshot()).toMatchObject({ id: 2, status: 'running', cards: [] });
  });

  it('cancel stops the lesson but keeps what was drawn', () => {
    const { stream, runs } = fakeStream();
    const c = new LessonController(stream);
    ask(c, 'draw a box');
    SCENE.forEach((e) => runs[0].onEvent(e));
    c.cancel();
    expect(runs[0].signal?.aborted).toBe(true);
    expect(c.getSnapshot().status).toBe('cancelled');
    expect(c.getSnapshot().cards[0].events).toHaveLength(3);
  });

  it('a greeting starts no request and leaves a sketch in progress alone', () => {
    const { stream, runs } = fakeStream();
    const c = new LessonController(stream);
    ask(c, 'draw a box');
    ask(c, 'thanks!');
    expect(runs).toHaveLength(1);
    expect(runs[0].signal?.aborted).toBe(false);
    expect(c.getSnapshot()).toMatchObject({ id: 1, status: 'running' });
  });

  it('passes an explicit drawing request through as must-draw', () => {
    const calls: unknown[] = [];
    const c = new LessonController(((_h: unknown, opts: { intent?: string }) => {
      calls.push(opts.intent);
      return new Promise(() => {});
    }) as never);
    ask(c, 'Sketch the water cycle');
    ask(c, 'How does the water cycle work?');
    expect(calls).toEqual(['must-draw', 'model-decides']);
  });

  it('retry runs the last request again as a new lesson', async () => {
    const { stream, runs } = fakeStream();
    const c = new LessonController(stream);
    ask(c, 'draw a box');
    runs[0].finish(result('empty'));
    await tick();
    c.retry();
    expect(runs).toHaveLength(2);
    expect(c.getSnapshot()).toMatchObject({ id: 2, status: 'running', question: 'draw a box', error: null });
  });

  it('groups events into cards by scene, in arrival order', () => {
    const { stream, runs } = fakeStream();
    const c = new LessonController(stream);
    ask(c, 'compare two reactions');
    const second = SCENE.map((e) => ({ ...e, scene: 'card-2', ...(e.t === 'scene.begin' ? { title: 'Two' } : {}) })) as SlipPadEvent[];
    [...SCENE.map((e) => ({ ...e, scene: 'card-1' }) as SlipPadEvent), ...second].forEach((e) => runs[0].onEvent(e));
    const cards = c.getSnapshot().cards;
    expect(cards.map((k) => [k.scene, k.title, k.events.length])).toEqual([['card-1', 'Box', 3], ['card-2', 'Two', 3]]);
    expect(c.getSnapshot().title).toBe('Box');
  });
});
