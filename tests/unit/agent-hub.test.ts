import { describe, it, expect, vi } from 'vitest';
import { AgentHub, MAX_TURNS } from '../../src/lib/agents/agent-hub.ts';
import type { AgentMessage, CompleteTurn, ModelTurn } from '../../src/lib/agents/agent-model.ts';
import type { AgentTool } from '../../src/lib/agents/tools.ts';

const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => {
  for (let i = 0; i < 10; i++) await tick();
};

const calls = (...list: [name: string, args: Record<string, unknown>][]): ModelTurn => {
  const tool_calls = list.map(([name, args], i) => ({ id: `c${i}`, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } }));
  return { message: { role: 'assistant', content: null, tool_calls }, text: '', calls: list.map(([name, args], i) => ({ id: `c${i}`, name, args })), model: 'fake', ms: 1 };
};
const says = (text: string): ModelTurn => ({ message: { role: 'assistant', content: text }, text, calls: [], model: 'fake', ms: 1 });

/** A model that plays back scripted turns and records what it was sent. */
function scripted(...turns: ModelTurn[]) {
  const seen: AgentMessage[][] = [];
  const complete: CompleteTurn = async (messages) => {
    seen.push(messages.map((m) => ({ ...m })));
    const turn = turns.shift();
    if (!turn) throw new Error('script ran out');
    return turn;
  };
  return { complete, seen };
}

const tool = (name: string, run: AgentTool['run']): AgentTool => ({
  name,
  app: name === 'open' ? 'Chrome' : 'YouTube',
  kind: name === 'open' ? 'web' : 'search',
  description: name,
  parameters: { type: 'object', properties: {}, required: [] },
  describe: () => `Doing ${name}`,
  run,
});
const find = tool('find', async () => ({ summary: 'Found the video', data: { url: 'https://example.com/v' } }));
const open = tool('open', async (args) => ({ summary: `Opened ${args.url}`, data: { opened: args.url }, showsElsewhere: true }));

describe('AgentHub', () => {
  it('runs a two-step errand to its result and logs each step', async () => {
    const { complete, seen } = scripted(calls(['find', {}]), calls(['open', { url: 'https://example.com/v' }]), says('Playing the video in Chrome.'));
    const hub = new AgentHub(complete, [find, open]);
    const statuses: string[] = [];
    hub.subscribe(() => statuses.push(hub.getSnapshot()[0].status));
    const events: string[] = [];
    hub.on('shownElsewhere', (job) => events.push(`shown elsewhere after ${job.steps.length} steps`));
    hub.on('finished', (job) => events.push(`finished ${job.status}`));

    expect(await hub.tryStart('play the latest video')).toEqual({ job: 1, jobs: [1] });
    expect(hub.getJob(1)).toMatchObject({ status: 'running', request: 'play the latest video' });
    await settle();

    const job = hub.getJob(1)!;
    expect(job).toMatchObject({ status: 'done', result: 'Playing the video in Chrome.' });
    expect(job.steps.map((s) => [s.label, s.status])).toEqual([
      ['Found the video', 'done'],
      ['Opened https://example.com/v', 'done'],
    ]);
    expect(job.apps).toEqual(['YouTube', 'Chrome']);
    expect(job.durationMs).toBeTypeOf('number');
    expect(statuses.at(-1)).toBe('done');
    // The host hears once when a result went on screen elsewhere, and once when the job ended.
    expect(events).toEqual(['shown elsewhere after 2 steps', 'finished done']);
    // The second request carried the first tool's result back to the model.
    expect(seen[1].at(-1)).toEqual({ role: 'tool', tool_call_id: 'c0', content: '{"result":{"url":"https://example.com/v"}}' });
  });

  it('starts no job for a message the model does not treat as a task', async () => {
    const hub = new AgentHub(scripted(says('NOT_A_TASK')).complete, [find]);
    expect(await hub.tryStart('how do I open a jar?')).toEqual({ job: null, because: 'conversation' });
    expect(hub.getSnapshot()).toEqual([]);
  });

  it('starts no job, does not throw, and says the model could not be asked when the service is down', async () => {
    const hub = new AgentHub(async () => {
      throw new Error('HTTP 429');
    }, [find]);
    expect(await hub.tryStart('open youtube')).toEqual({ job: null, because: 'unavailable' });
    expect(hub.getSnapshot()).toEqual([]);
  });

  it('gives the model earlier conversation so a follow-up can be resolved', async () => {
    const { complete, seen } = scripted(says('NOT_A_TASK'));
    await new AgentHub(complete, [find]).tryStart('play his newest one', { history: [{ role: 'user', content: 'who is wemmbu?' }, { role: 'assistant', content: 'A Minecraft YouTuber.' }] });
    expect(seen[0].slice(1).map((m) => m.content)).toEqual(['who is wemmbu?', 'A Minecraft YouTuber.', 'play his newest one']);
  });

  it('tells the model when a tool fails, and reports failure if it then gives up', async () => {
    const broken = tool('find', async () => {
      throw new Error('No YouTube channel found for "zzzz".');
    });
    const { complete, seen } = scripted(calls(['find', {}]), says("I couldn't find that channel on YouTube."));
    const hub = new AgentHub(complete, [broken]);
    await hub.tryStart('play the latest video by zzzz');
    await settle();

    expect(hub.getJob(1)).toMatchObject({ status: 'failed', result: "I couldn't find that channel on YouTube." });
    expect(hub.getJob(1)!.steps[0]).toMatchObject({ label: 'Doing find', status: 'failed', detail: 'No YouTube channel found for "zzzz".' });
    expect(seen[1].at(-1)).toMatchObject({ role: 'tool', content: '{"error":"No YouTube channel found for \\"zzzz\\"."}' });
  });

  it('counts a job as done when the agent recovers from a failed step', async () => {
    let attempts = 0;
    const flaky = tool('find', async () => {
      if (attempts++ === 0) throw new Error('HTTP 500 from www.youtube.com');
      return { summary: 'Found the video', data: {} };
    });
    const hub = new AgentHub(scripted(calls(['find', {}]), calls(['find', {}]), says('Found it.')).complete, [flaky]);
    await hub.tryStart('find the video');
    await settle();
    expect(hub.getJob(1)).toMatchObject({ status: 'done', result: 'Found it.' });
    expect(hub.getJob(1)!.steps.map((s) => s.status)).toEqual(['failed', 'done']);
  });

  it('stop aborts the tool in flight and nothing runs after it', async () => {
    let aborted = false;
    let openRan = false;
    const slow = tool(
      'find',
      (_args, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            aborted = true;
            reject(new Error('aborted'));
          });
        })
    );
    const opens = tool('open', async () => {
      openRan = true;
      return { summary: 'Opened', data: {} };
    });
    const hub = new AgentHub(scripted(calls(['find', {}], ['open', {}]), says('done')).complete, [slow, opens]);
    await hub.tryStart('play it');
    await settle();
    expect(hub.getJob(1)!.steps[0]).toMatchObject({ status: 'running' });

    hub.stop(1);
    await settle();
    expect(aborted).toBe(true);
    expect(openRan).toBe(false);
    expect(hub.getJob(1)).toMatchObject({ status: 'stopped', result: 'Stopped before it finished.' });
    expect(hub.getJob(1)!.steps).toEqual([expect.objectContaining({ status: 'failed', detail: 'Stopped' })]);
  });

  it('treats a request as conversation when the model takes too long to say whether it is a task', async () => {
    vi.useFakeTimers();
    try {
      const hub = new AgentHub((_m, _t, signal) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('timed out')))), [find]);
      const pending = hub.tryStart('open youtube');
      await vi.advanceTimersByTimeAsync(5000);
      expect(await pending).toEqual({ job: null, because: 'unavailable' });
      expect(hub.getSnapshot()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the chat can cancel while the request is still being checked, but not once the job runs', async () => {
    let release!: (turn: ModelTurn) => void;
    const chat = new AbortController();
    const hub = new AgentHub(
      (_m, _t, signal) =>
        new Promise((resolve, reject) => {
          release = resolve;
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
      [find]
    );
    const pending = hub.tryStart('open youtube', { signal: chat.signal });
    chat.abort();
    expect((await pending).job).toBeNull();
    void release;

    const hub2 = new AgentHub(scripted(calls(['find', {}]), says('Done.')).complete, [find]);
    const chat2 = new AbortController();
    await hub2.tryStart('open youtube', { signal: chat2.signal });
    chat2.abort(); // the chat's stop button no longer reaches the job
    await settle();
    expect(hub2.getJob(1)).toMatchObject({ status: 'done' });
  });

  it('runs several jobs at once, each with its own log, and retry starts a new one', async () => {
    const hub = new AgentHub(scripted(calls(['find', {}]), calls(['open', { url: 'u' }]), says('First done.'), says('Second done.'), calls(['find', {}]), says('Again.')).complete, [find, open]);
    await hub.tryStart('first');
    await hub.tryStart('second');
    await settle();
    expect(hub.getSnapshot().map((j) => [j.id, j.status])).toEqual([
      [1, 'done'],
      [2, 'done'],
    ]);
    const before = hub.getJob(1);
    expect(hub.retry(2)).toBe(3);
    await settle();
    expect(hub.getJob(3)).toMatchObject({ request: 'second', status: 'done', result: 'Again.' });
    expect(hub.getJob(1)).toBe(before); // an untouched job keeps its identity, so its card does not re-render
  });

  it('gives up after a fixed number of rounds', async () => {
    const forever: CompleteTurn = async () => calls(['find', {}]);
    const hub = new AgentHub(forever, [find]);
    await hub.tryStart('loop');
    for (let i = 0; i < 20; i++) await settle();
    expect(hub.getJob(1)).toMatchObject({ status: 'failed', result: `Stopped after ${MAX_TURNS} rounds without finishing.` });
    expect(hub.getJob(1)!.steps).toHaveLength(MAX_TURNS);
  });
});
