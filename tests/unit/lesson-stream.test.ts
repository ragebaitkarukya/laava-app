import { describe, it, expect, vi, afterEach } from 'vitest';
import { streamLesson, LESSON_MODELS, FIRST_EVENT_DEADLINE_MS, RATE_LIMIT_WAIT_MAX_MS, clearModelCooldowns } from '../../src/lib/lesson-stream.ts';
import type { SlipPadEvent } from '../../src/lib/drawing-engine/protocol.ts';

const LESSON = [
  '{"t":"scene.begin","title":"Box"}',
  '{"t":"group.begin","group":"g1","beat":1}',
  '{"t":"object.add","group":"g1","obj":{"type":"rect","id":"box","role":"primary","at":[100,100],"size":[80,40]}}',
  '{"t":"group.commit","group":"g1","ids":["box"]}',
  '{"t":"scene.end"}',
].join('\n') + '\n';

type Request = { model?: string; signal?: AbortSignal; onDelta: (d: string) => void };
type Script = (req: Request) => Promise<string>;

/** A fake transport: each model gets its own scripted behaviour. */
function transport(scripts: Record<string, Script>) {
  const calls: string[] = [];
  const complete = (req: Request) => {
    calls.push(req.model!);
    return scripts[req.model!](req);
  };
  return { complete: complete as never, calls };
}

const emits = (text: string): Script => async (req) => {
  req.onDelta(text);
  return text;
};
const hangsUntilAborted: Script = (req) =>
  new Promise((_, reject) => req.signal!.addEventListener('abort', () => reject(req.signal!.reason)));

async function run(scripts: Record<string, Script>, signal?: AbortSignal, intent?: 'must-draw') {
  const events: SlipPadEvent[] = [];
  const t = transport(scripts);
  const result = await streamLesson([{ role: 'user', content: 'draw a box' }], {
    signal,
    intent,
    onEvent: (e) => events.push(e),
    complete: t.complete,
  });
  return { result, events, calls: t.calls };
}

const [FIRST, SECOND] = LESSON_MODELS;

afterEach(() => {
  vi.useRealTimers();
  clearModelCooldowns();
});

describe('streamLesson model fallback', () => {
  it('uses the first model when it draws', async () => {
    const { result, calls, events } = await run({ [FIRST]: emits(LESSON), [SECOND]: emits(LESSON) });
    expect(calls).toEqual([FIRST]);
    expect(result.drew).toBe(true);
    expect(result.attempts.map((a) => a.outcome)).toEqual(['drew']);
    expect(events.map((e) => e.t)).toEqual(['scene.begin', 'group.begin', 'object.add', 'group.commit', 'scene.end']);
  });

  it('falls back when the first model returns an empty completion', async () => {
    const { result, calls } = await run({ [FIRST]: emits(''), [SECOND]: emits(LESSON) });
    expect(calls).toEqual([FIRST, SECOND]);
    expect(result.attempts.map((a) => [a.model, a.outcome])).toEqual([[FIRST, 'empty'], [SECOND, 'drew']]);
  });

  it('falls back when the first model fails before any event', async () => {
    const fails: Script = async () => {
      throw new Error('AI Gateway HTTP 502');
    };
    const { result } = await run({ [FIRST]: fails, [SECOND]: emits(LESSON) });
    expect(result.attempts.map((a) => a.outcome)).toEqual(['failed', 'drew']);
    expect(result.attempts[0].error).toMatch(/502/);
  });

  it('abandons a model that produces no event before the deadline', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pending = run({ [FIRST]: hangsUntilAborted, [SECOND]: emits(LESSON) });
    await vi.advanceTimersByTimeAsync(FIRST_EVENT_DEADLINE_MS);
    const { result } = await pending;
    expect(result.attempts.map((a) => a.outcome)).toEqual(['no-first-event', 'drew']);
    expect(result.drew).toBe(true);
  });

  it('waits out a short rate limit and asks the same model again, rather than a weaker one', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let tries = 0;
    const limitedOnce: Script = async (req) => {
      if (tries++ === 0) throw new Error('AI Gateway HTTP 429: {"error":{"message":"All models exhausted: 1 route checked. Soonest reset ~5s."}}');
      return emits(LESSON)(req);
    };
    const pending = run({ [FIRST]: limitedOnce, [SECOND]: emits(LESSON) });
    await vi.advanceTimersByTimeAsync(5400);
    const { result, calls } = await pending;
    expect(calls).toEqual([FIRST, FIRST]);
    expect(result.attempts.map((a) => a.outcome)).toEqual(['rate-limited', 'drew']);
  });

  it('moves on at once when the rate limit is long, and waits for a model only once', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const long: Script = async () => {
      throw new Error(`AI Gateway HTTP 429: Soonest reset ~${RATE_LIMIT_WAIT_MAX_MS / 1000 + 20}s.`);
    };
    const first = await run({ [FIRST]: long, [SECOND]: emits(LESSON) });
    expect(first.calls).toEqual([FIRST, SECOND]);
    expect(first.result.attempts.map((a) => a.outcome)).toEqual(['failed', 'drew']);

    // A model known to be out for a long time is not asked again until then.
    const again = await run({ [FIRST]: long, [SECOND]: emits(LESSON) });
    expect(again.calls).toEqual([SECOND]);
    expect(again.result.attempts.map((a) => a.outcome)).toEqual(['rate-limited', 'drew']);
    clearModelCooldowns();

    const alwaysShort: Script = async () => {
      throw new Error('AI Gateway HTTP 429: Soonest reset ~2s.');
    };
    const pending = run({ [FIRST]: alwaysShort, [SECOND]: emits(LESSON) });
    await vi.advanceTimersByTimeAsync(2400);
    const second = await pending;
    expect(second.calls).toEqual([FIRST, FIRST, SECOND]);
    expect(second.result.attempts.map((a) => a.outcome)).toEqual(['rate-limited', 'failed', 'drew']);
  });

  it('treats NONE as a decision and does not ask another model', async () => {
    const { result, calls } = await run({ [FIRST]: emits('NONE'), [SECOND]: emits(LESSON) });
    expect(calls).toEqual([FIRST]);
    expect(result.drew).toBe(false);
    expect(result.issues).toEqual([]);
    expect(result.attempts.map((a) => a.outcome)).toEqual(['declined']);
  });

  it('never splices a second model onto a partially drawn lesson', async () => {
    const partial: Script = async (req) => {
      req.onDelta(LESSON.split('\n').slice(0, 2).join('\n') + '\n');
      throw new Error('stream interrupted');
    };
    const { result, calls } = await run({ [FIRST]: partial, [SECOND]: emits(LESSON) });
    expect(calls).toEqual([FIRST]);
    expect(result.attempts.map((a) => a.outcome)).toEqual(['partial']);
    expect(result.events).toBe(2);
  });

  it('stops immediately when the caller aborts', async () => {
    const outer = new AbortController();
    const pending = run({ [FIRST]: hangsUntilAborted, [SECOND]: emits(LESSON) }, outer.signal);
    outer.abort();
    await expect(pending).rejects.toBeDefined();
  });

  it('when the user asked for a drawing, NONE moves on to the next model', async () => {
    const { result, calls } = await run({ [FIRST]: emits('NONE'), [SECOND]: emits(LESSON) }, undefined, 'must-draw');
    expect(calls).toEqual([FIRST, SECOND]);
    expect(result.attempts.map((a) => a.outcome)).toEqual(['declined', 'drew']);
  });

  it('says a drawing is certain once, as soon as the first whole line is part of one, with its title', async () => {
    const committed: (string | null)[] = [];
    const lines = ['{"t":"title","text":"Box"}', '{"t":"card","kind":"steps","items":[{"id":"a","text":"One"}]}'];
    await streamLesson([{ role: 'user', content: 'show steps' }], {
      onEvent: () => {},
      onCommitted: (title) => committed.push(title),
      complete: (async (req: { onDelta: (d: string) => void }) => {
        for (const line of lines) req.onDelta(`${line}\n`);
        return lines.join('\n');
      }) as never,
    });
    expect(committed).toEqual(['Box']);
  });

  it('never says so when the model answers NONE', async () => {
    const committed: (string | null)[] = [];
    await streamLesson([{ role: 'user', content: 'hi' }], {
      onEvent: () => {},
      onCommitted: (title) => committed.push(title),
      complete: (async (req: { onDelta: (d: string) => void }) => {
        req.onDelta('NONE\n');
        return 'NONE';
      }) as never,
    });
    expect(committed).toEqual([]);
  });

  it('tells the model when the user explicitly asked for a drawing', async () => {
    let prompt = '';
    await streamLesson([{ role: 'user', content: 'Draw a box' }], {
      intent: 'must-draw',
      onEvent: () => {},
      complete: (async (req: { messages: { content: string }[]; onDelta: (d: string) => void }) => {
        prompt = req.messages[1].content;
        req.onDelta(LESSON);
        return LESSON;
      }) as never,
    });
    expect(prompt).toMatch(/explicitly asked for a drawing/);
  });

  it('for a question about the screen, gives the model what was on it (it never sees the screen itself)', async () => {
    let prompt = '';
    await streamLesson([{ role: 'user', content: 'how do I solve this' }], {
      seen: 'The question on screen: a ball thrown at 15 m/s from a 45 m cliff lands 45 m out.',
      onEvent: () => {},
      complete: (async (req: { messages: { content: string }[]; onDelta: (d: string) => void }) => {
        prompt = req.messages[1].content;
        req.onDelta(LESSON);
        return LESSON;
      }) as never,
    });
    expect(prompt).toContain('how do I solve this');
    expect(prompt).toMatch(/On their screen[\s\S]*15 m\/s from a 45 m cliff/);
  });
});

/**
 * Seen with real models on 2026-11-12: a provider ended two of three drawings
 * in the middle of a line, leaving a nephron with one part. What was drawn
 * stays, and the same model is asked for the rest.
 */
describe('a drawing that is cut off', () => {
  const part = (id: string) => `{"t":"part","id":"${id}","text":"${id}","shapes":[{"circle":[300,190,40]}]}`;
  const START = `{"t":"title","text":"Thing"}\n{"t":"plan","text":"p"}\n{"t":"card","kind":"drawing"}\n${part('one')}\n{"t":"part","id":"two","text":"tw`;
  const REST = `${part('two')}\n${part('three')}\n{"t":"chips","options":["a","b"]}\n`;
  const labels = (events: SlipPadEvent[]) => events.flatMap((e) => (e.t === 'object.add' && e.obj.type === 'text' ? [e.obj.text] : []));

  it('is asked to go on, and the missing parts are drawn after the ones already there', async () => {
    const asked: { role: string; content: string }[][] = [];
    const script: Script = async (req) => {
      asked.push((req as unknown as { messages: { role: string; content: string }[] }).messages);
      const text = asked.length === 1 ? START : REST;
      req.onDelta(text);
      return text;
    };
    const { result, events, calls } = await run({ [FIRST]: script });
    expect(calls).toEqual([FIRST, FIRST]);
    expect(result.drew).toBe(true);
    expect(labels(events)).toEqual(['Thing', 'one', 'two', 'three']);
    // The second request carries what was written (whole lines only) and says to go on without repeating.
    const [, second] = asked;
    expect(second.at(-2)).toMatchObject({ role: 'assistant' });
    expect(second.at(-2)!.content).toContain('"id":"one"');
    expect(second.at(-2)!.content).not.toContain('"id":"two"');
    expect(second.at(-1)!.content).toMatch(/cut off/);
    expect(events.filter((e) => e.t === 'scene.end')).toHaveLength(1);
  });

  it('is also asked to go on when the stream breaks with an error after something was drawn', async () => {
    let n = 0;
    const script: Script = async (req) => {
      if (n++ === 0) {
        req.onDelta(START);
        throw new Error('stream interrupted');
      }
      req.onDelta(REST);
      return REST;
    };
    const { events, calls } = await run({ [FIRST]: script });
    expect(calls).toEqual([FIRST, FIRST]);
    expect(labels(events)).toEqual(['Thing', 'one', 'two', 'three']);
  });

  it('gives up after two tries and keeps what was drawn', async () => {
    const { result, events, calls } = await run({ [FIRST]: emits(START) });
    expect(calls).toEqual([FIRST, FIRST, FIRST]);
    expect(result.drew).toBe(true);
    expect(labels(events)).toContain('one');
  });

  it('a complete drawing, and any other kind of card, is not asked again', async () => {
    expect((await run({ [FIRST]: emits(`{"t":"card","kind":"drawing"}\n${REST}`) })).calls).toEqual([FIRST]);
    expect((await run({ [FIRST]: emits(LESSON) })).calls).toEqual([FIRST]);
  });
});
