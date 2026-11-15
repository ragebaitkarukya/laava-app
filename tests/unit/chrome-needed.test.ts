// @vitest-environment jsdom
/**
 * Research needs the AskLaava extension in Chrome (owner, 2026-11-16): before researching without it, AskLaava says so
 * and shows how to add it; nothing is searched.
 */
import { describe, expect, it } from 'vitest';
import { AgentHub } from '../../src/lib/agents/agent-hub.ts';
import type { CompleteTurn, ModelTurn } from '../../src/lib/agents/agent-model.ts';
import { webTools } from '../../src/lib/agents/integrations/web.ts';
import { asksForResearch, CHROME_NEEDED } from '../../src/lib/chrome.ts';

const calls = (name: string, args: Record<string, unknown>): ModelTurn => ({
  message: { role: 'assistant', content: null, tool_calls: [{ id: 'c0', type: 'function', function: { name, arguments: JSON.stringify(args) } }] },
  text: '',
  calls: [{ id: 'c0', name, args }],
  model: 'fake',
  ms: 1,
});

describe('research needs Chrome', () => {
  it('knows a plain ask for research', () => {
    for (const yes of ['research edtech companies like Physics Wallah', 'look up the latest news on ISRO', 'find out who makes this', 'search the web for cheap flights']) expect(asksForResearch(yes)).toBe(true);
    for (const no of ['open spotify', 'summarize this file', 'what is 7 x 8', 'find my resume']) expect(asksForResearch(no)).toBe(false);
  });

  it('stops the research job before searching anything, says why, and marks the job for the steps', async () => {
    const fetched: string[] = [];
    const tools = webTools(
      async (url) => (fetched.push(url), ''),
      async () => '',
      null,
      async () => true
    );
    const complete: CompleteTurn = async () => calls('research', { question: 'edtech companies like Physics Wallah' });
    const hub = new AgentHub(complete, tools);
    hub.start('research edtech companies like Physics Wallah');
    await new Promise((r) => setTimeout(r, 20));
    const job = hub.getSnapshot()[0];
    expect(job.status).toBe('done');
    expect(job.result).toBe(CHROME_NEEDED);
    expect(job.needs).toBe('chrome');
    expect(fetched).toEqual([]);
  });
});
