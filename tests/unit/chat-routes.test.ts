import { describe, it, expect, vi, afterEach } from 'vitest';
import { FreeLLMAPIService } from '../../src/lib/freellmapi.ts';
import { CHAT_FIRST_TOKEN_DEADLINE_MS, CHAT_ROUTES, DRAWING_ROUTES, type ModelRoute } from '../../src/lib/model-routes.ts';

type Request = Parameters<FreeLLMAPIService['streamCompletion']>[0];
type Script = (req: Request) => Promise<string>;

const ROUTES: ModelRoute[] = [
  { model: 'fast', maxTokens: 500 },
  { model: 'backup', maxTokens: 800, reasoningEffort: 'none' },
];

const says = (text: string): Script => async (req) => {
  req.onDelta(text);
  return text;
};
const silentUntilAborted: Script = (req) =>
  new Promise((_, reject) => req.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));

async function chat(scripts: Record<string, Script>, signal?: AbortSignal) {
  const service = new FreeLLMAPIService('http://unused', 'unused');
  const calls: Request[] = [];
  service.streamCompletion = async (req) => {
    calls.push(req);
    return scripts[req.model!](req);
  };
  const out = { tokens: '', complete: null as string | null, error: null as string | null };
  const done = service.streamChat([{ role: 'user', content: 'hi there' }], {
    routes: ROUTES,
    maxTokens: 600,
    signal,
    callbacks: { onToken: (t) => (out.tokens += t), onComplete: (t) => (out.complete = t), onError: (e) => (out.error = e.message) },
  });
  return { done, out, calls };
}

afterEach(() => vi.useRealTimers());

describe('chat model fallback', () => {
  it('answers with the first model, within its token budget', async () => {
    const { done, out, calls } = await chat({ fast: says('Hello!'), backup: says('unused') });
    await done;
    expect(calls.map((c) => c.model)).toEqual(['fast']);
    expect(calls[0].maxTokens).toBe(500);
    expect(out).toEqual({ tokens: 'Hello!', complete: 'Hello!', error: null });
  });

  it('hands over when the first model fails before saying anything, passing the route settings', async () => {
    const { done, out, calls } = await chat({
      fast: async () => {
        throw new Error('AI Gateway HTTP 429');
      },
      backup: says('From the backup.'),
    });
    await done;
    expect(calls.map((c) => c.model)).toEqual(['fast', 'backup']);
    expect(calls[1]).toMatchObject({ maxTokens: 600, reasoningEffort: 'none' });
    expect(out).toEqual({ tokens: 'From the backup.', complete: 'From the backup.', error: null });
  });

  it('hands over when the first model is silent past the deadline', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { done, out, calls } = await chat({ fast: silentUntilAborted, backup: says('Late but here.') });
    await vi.advanceTimersByTimeAsync(CHAT_FIRST_TOKEN_DEADLINE_MS);
    await done;
    expect(calls.map((c) => c.model)).toEqual(['fast', 'backup']);
    expect(out.complete).toBe('Late but here.');
  });

  it('treats an empty completion as a failure', async () => {
    const { done, out, calls } = await chat({ fast: async () => '', backup: says('Real answer.') });
    await done;
    expect(calls).toHaveLength(2);
    expect(out.complete).toBe('Real answer.');
  });

  it('does not restart on another model once text has reached the user', async () => {
    const { done, out, calls } = await chat({
      fast: async (req) => {
        req.onDelta('Half an ans');
        throw new Error('stream interrupted');
      },
      backup: says('unused'),
    });
    await done;
    expect(calls.map((c) => c.model)).toEqual(['fast']);
    expect(out).toEqual({ tokens: 'Half an ans', complete: null, error: 'stream interrupted' });
  });

  it('reports the error when every model fails', async () => {
    const fails: Script = async () => {
      throw new Error('AI Gateway HTTP 502');
    };
    const { done, out, calls } = await chat({ fast: fails, backup: fails });
    await done;
    expect(calls).toHaveLength(2);
    expect(out.error).toMatch(/502/);
  });

  it('stays silent when the user stops the reply', async () => {
    const outer = new AbortController();
    const { done, out, calls } = await chat({ fast: silentUntilAborted, backup: says('unused') }, outer.signal);
    outer.abort();
    await done;
    expect(calls).toHaveLength(1);
    expect(out).toEqual({ tokens: '', complete: null, error: null });
  });
});

describe('model routes', () => {
  it('keeps chat and drawing on different first models, each with a general fallback last', () => {
    expect(CHAT_ROUTES[0].model).not.toBe(DRAWING_ROUTES[0].model);
    expect(CHAT_ROUTES[CHAT_ROUTES.length - 1].model).toBe('auto');
    expect(DRAWING_ROUTES[DRAWING_ROUTES.length - 1].model).toBe('auto');
  });

  it('turns reasoning off for the Gemini routes, which otherwise spend the budget thinking', () => {
    for (const route of [...CHAT_ROUTES, ...DRAWING_ROUTES]) {
      if (/^gemini-3\.[56]-flash$/.test(route.model)) expect(route.reasoningEffort, route.model).toBe('none');
    }
  });
});
