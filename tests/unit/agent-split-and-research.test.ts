// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { AgentHub, splitTasks } from '../../src/lib/agents/agent-hub.ts';
import type { AgentMessage, CompleteTurn, ModelTurn } from '../../src/lib/agents/agent-model.ts';
import type { AgentTool } from '../../src/lib/agents/tools.ts';
import { bingAddress, parseBingResults, parseBraveResults, parseResults, readableText, realAddress, searchWeb, wakeEngines, webTools } from '../../src/lib/agents/integrations/web.ts';

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};
const calls = (...list: [name: string, args: Record<string, unknown>][]): ModelTurn => ({
  message: { role: 'assistant', content: null, tool_calls: list.map(([name, args], i) => ({ id: `c${i}`, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } })) },
  text: '',
  calls: list.map(([name, args], i) => ({ id: `c${i}`, name, args })),
  model: 'fake',
  ms: 1,
});
const says = (text: string): ModelTurn => ({ message: { role: 'assistant', content: text }, text, calls: [], model: 'fake', ms: 1 });

/** A model that answers each conversation by what was asked in it (jobs run at once, so a fixed script would interleave). */
function byRequest(script: (request: string, toolResults: number, toolNames: string[]) => ModelTurn) {
  const seen: AgentMessage[][] = [];
  const complete: CompleteTurn = async (messages, tools) => {
    seen.push(messages);
    const request = String([...messages].reverse().find((m) => m.role === 'user')?.content);
    return script(request, messages.filter((m) => m.role === 'tool').length, tools.map((t) => t.name));
  };
  return { complete, seen };
}
const tool = (name: string, run: AgentTool['run']): AgentTool => ({ name, app: 'Test', kind: 'app', description: name, parameters: { type: 'object', properties: {}, required: [] }, describe: () => name, run });

describe('several things asked in one message', () => {
  it('become one job each, all running at once, each with its own request', async () => {
    const offered: string[][] = [];
    const { complete } = byRequest((request, done, names) => {
      if (done === 0) offered.push(names);
      if (request.startsWith('play lofi and')) return calls(['split_into_jobs', { tasks: ['Play lofi on YouTube', 'Find an easy pasta recipe', 'Close Notepad'] }]);
      return done === 0 ? calls(['act', {}]) : says(`Done: ${request}.`);
    });
    const hub = new AgentHub(complete, [tool('act', async () => ({ summary: 'Did it', data: {} }))]);
    const check = await hub.tryStart('play lofi and find me an easy pasta recipe, and close notepad');
    expect(check).toEqual({ job: 1, jobs: [1, 2, 3] });
    // Running side by side: all three exist before any has finished.
    expect(hub.getSnapshot().map((j) => [j.request, j.status])).toEqual([
      ['Play lofi on YouTube', 'running'],
      ['Find an easy pasta recipe', 'running'],
      ['Close Notepad', 'running'],
    ]);
    await settle();
    expect(hub.getSnapshot().map((j) => j.result)).toEqual(['Done: Play lofi on YouTube.', 'Done: Find an easy pasta recipe.', 'Done: Close Notepad.']);
    // The split is offered only on the first look at a message, never to a job already under way.
    expect(offered[0]).toContain('split_into_jobs');
    expect(offered.slice(1).every((names) => !names.includes('split_into_jobs'))).toBe(true);
  });

  it('a single task is still one job, even if the model calls the split with one entry', async () => {
    const { complete } = byRequest((request, done) => (done === 0 && request === 'open calculator' ? calls(['split_into_jobs', { tasks: ['Open Calculator'] }]) : done === 0 ? calls(['act', {}]) : says('Opened.')));
    const hub = new AgentHub(complete, [tool('act', async () => ({ summary: 'Did it', data: {} }))]);
    expect(await hub.tryStart('open calculator')).toEqual({ job: 1, jobs: [1] });
    await settle();
    expect(hub.getSnapshot()).toHaveLength(1);
    expect(hub.getSnapshot()[0]).toMatchObject({ request: 'Open Calculator', status: 'done' });
  });

  it('keeps only real, separate requests, and not too many', () => {
    expect(splitTasks({ tasks: ['Play lofi', ' play lofi ', '', 'x', 7, 'Find a recipe'] })).toEqual(['Play lofi', 'play lofi', 'Find a recipe']);
    expect(splitTasks({ tasks: Array.from({ length: 10 }, (_, i) => `Task number ${i}`) })).toHaveLength(6);
    expect(splitTasks({})).toEqual([]);
  });
});

const SEARCH_PAGE = `<html><body>
  <div class="result results_links result--ad"><a class="result__a" href="https://duckduckgo.com/y.js?ad=1">Buy now</a></div>
  <div class="result results_links"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fclimate.nasa.gov%2Fevidence%2F&rut=x">Evidence - NASA</a><a class="result__snippet">How we know the climate is changing.</a></div>
  <div class="result results_links"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.ipcc.ch%2Freport%2Far6%2F">AR6 Report - IPCC</a><a class="result__snippet">The latest assessment.</a></div>
  <div class="result results_links"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fclimate.nasa.gov%2Fevidence%2F">Evidence again</a></div>
</body></html>`;
const ARTICLE = `<html><head><title>Evidence | Climate Change: Vital Signs of the Planet</title><script>var tracking = 1;</script></head><body>
  <nav><a>Home</a><a>About</a></nav>
  <article><h1>How do we know?</h1><p>${'Earth has warmed by about 1.1 °C since the late 1800s. '.repeat(8)}</p><p>Carbon dioxide is at its highest level in 800,000 years.</p></article>
  <footer>Copyright</footer>
</body></html>`;

describe('research on the web', () => {
  it('reads real results from the search page: the real addresses, no adverts, no repeats', () => {
    expect(realAddress('//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fa&rut=1')).toBe('https://example.org/a');
    expect(realAddress('https://duckduckgo.com/y.js?ad=1')).toBeNull();
    expect(realAddress('javascript:alert(1)')).toBeNull();
    expect(parseResults(SEARCH_PAGE)).toEqual([
      { title: 'Evidence - NASA', url: 'https://climate.nasa.gov/evidence/', snippet: 'How we know the climate is changing.' },
      { title: 'AR6 Report - IPCC', url: 'https://www.ipcc.ch/report/ar6/', snippet: 'The latest assessment.' },
    ]);
  });

  it('reads the web results on a Brave Search page, the way Brave writes them', () => {
    const html = `<html><body>
      <div class="snippet" data-type="web"><a href="https://wwf.org.au/causes"><div class="title" title="Causes | WWF">Causes of global warming | WWF</div></a><div class="generic-snippet"><div class="content">Human activities, mainly <strong>burning fossil fuels</strong>.</div></div></div>
      <div class="snippet" data-type="web"><a href="https://search.brave.com/goggles">Goggles</a></div>
      <div class="snippet" data-type="news"><a href="https://news.example.com/x"><div class="title">News</div></a></div>
      <div class="snippet" data-type="web"><a href="https://www.ipcc.ch/ar6/"><div class="title">AR6 - IPCC</div></a></div>
    </body></html>`;
    expect(parseBraveResults(html)).toEqual([
      { title: 'Causes of global warming | WWF', url: 'https://wwf.org.au/causes', snippet: 'Human activities, mainly burning fossil fuels.' },
      { title: 'AR6 - IPCC', url: 'https://www.ipcc.ch/ar6/', snippet: '' },
    ]);
  });

  it('reads the results on a Bing page, through its redirect links', () => {
    const real = 'https://www.vedantu.com/contact-us';
    const href = `https://www.bing.com/ck/a?!&&p=abc&u=a1${btoa(real).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}&ntb=1`;
    expect(bingAddress(href)).toBe(real);
    expect(bingAddress('https://www.bing.com/images/search?q=x')).toBeNull();
    const html = `<ol id="b_results"><li class="b_algo"><h2><a href="${href}">Contact Vedantu</a></h2><div class="b_caption"><p>Oct 26, 2026 · Reach us any time.</p></div></li><li class="b_ad"><h2><a href="https://ads.example">Ad</a></h2></li></ol>`;
    expect(parseBingResults(html)).toEqual([{ title: 'Contact Vedantu', url: real, snippet: 'Oct 26, 2026 · Reach us any time.' }]);
  });

  it('leaves an engine that refused alone for a while, and asks the next one first', async () => {
    wakeEngines();
    const asked: string[] = [];
    const bing = '<li class="b_algo"><h2><a href="https://example.org/a">A page</a></h2><p>About it.</p></li>';
    const fetchPage = async (url: string) => {
      asked.push(new URL(url).hostname);
      if (url.includes('brave')) throw new Error('HTTP 429');
      return bing;
    };
    expect(await searchWeb('page one', fetchPage)).toHaveLength(1);
    expect(await searchWeb('page two', fetchPage)).toHaveLength(1);
    expect(asked).toEqual(['search.brave.com', 'www.bing.com', 'www.bing.com']);
    wakeEngines();
  });

  it("keeps a page's words and leaves out its menus, scripts and footer", () => {
    const page = readableText(ARTICLE);
    expect(page.title).toBe('Evidence | Climate Change: Vital Signs of the Planet');
    expect(page.text).toContain('How do we know?');
    expect(page.text).toContain('highest level in 800,000 years');
    expect(page.text).not.toMatch(/Home|Copyright|tracking/);
  });

  it('searches, reads the pages, and keeps every page it read on the job as a source', async () => {
    const pages: Record<string, string> = { 'https://climate.nasa.gov/evidence/': ARTICLE, 'https://www.ipcc.ch/report/ar6/': ARTICLE.replace('Evidence |', 'AR6 |') };
    const fetched: string[] = [];
    const fetchPage = async (url: string) => {
      fetched.push(url);
      if (url.startsWith('https://search.brave.com/')) return '<html><body>a bot check</body></html>'; // nothing: Bing is asked next
      if (url.startsWith('https://www.bing.com/')) throw new Error('HTTP 429'); // refused: DuckDuckGo is asked next
      if (url.startsWith('https://html.duckduckgo.com/')) return SEARCH_PAGE;
      if (pages[url]) return pages[url];
      throw new Error('HTTP 404');
    };
    const { complete } = byRequest((_request, done) =>
      [
        calls(['web_search', { query: 'global warming evidence' }]),
        calls(['read_page', { url: 'https://climate.nasa.gov/evidence/' }], ['read_page', { url: 'https://www.ipcc.ch/report/ar6/' }]),
        says('Global warming in brief\n- Earth is about 1.1 °C warmer than in the late 1800s.\n- CO2 is at its highest in 800,000 years.'),
      ][done === 0 ? 0 : done === 1 ? 1 : 2]
    );
    wakeEngines();
    const hub = new AgentHub(complete, webTools(fetchPage));
    hub.start('search and give me a report on global warming');
    await settle();
    const job = hub.getSnapshot()[0];
    expect(job.status).toBe('done');
    expect(job.result).toContain('- Earth is about 1.1 °C warmer');
    expect(job.sources).toEqual([
      { title: 'Evidence | Climate Change: Vital Signs of the Planet', url: 'https://climate.nasa.gov/evidence/' },
      { title: 'AR6 | Climate Change: Vital Signs of the Planet', url: 'https://www.ipcc.ch/report/ar6/' },
    ]);
    expect(fetched.slice(0, 3)).toEqual(['https://search.brave.com/search?q=global%20warming%20evidence', 'https://www.bing.com/search?q=global%20warming%20evidence&setlang=en', 'https://html.duckduckgo.com/html/?q=global%20warming%20evidence']);
    wakeEngines();
    expect(job.steps.map((s) => s.label)).toEqual(['Found 2 results for “global warming evidence”', 'Read climate.nasa.gov', 'Read ipcc.ch']);
  });

  it('will not read something that is not a web page, and says when a page gives nothing to read', async () => {
    const readPage = webTools(async () => '<html><body><p>Hi</p></body></html>').find((t) => t.name === 'read_page')!;
    const ctx = { signal: new AbortController().signal } as never;
    await expect(readPage.run({ url: 'file:///C:/secret.txt' }, ctx)).rejects.toThrow(/not a web address/);
    await expect(readPage.run({ url: 'https://example.com/' }, ctx)).rejects.toThrow(/almost no text/);
  });
});

describe('a tool that writes the answer itself (research)', () => {
  it('ends the job with its report word for word, its sources exactly as numbered, and its stages on the trail', async () => {
    const researchTool = tool('research', async (_args, ctx) => {
      ctx.progress?.('Searching “sea level rise”', 'search');
      ctx.progress?.('Reading climate.nasa.gov', 'read');
      return { summary: 'Researched 2 sources', data: {}, sources: [{ title: 'NASA', url: 'https://climate.nasa.gov/sea' }, { title: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Sea_level_rise' }], final: 'Seas are rising [1][2].\n\n## What the sources say\n- About 10 cm since 1993 [1].' };
    });
    const { complete } = byRequest((_request, done) => (done === 0 ? calls(['research', { question: 'why are seas rising' }]) : says('A summary the model would have written instead.')));
    const hub = new AgentHub(complete, [researchTool]);
    hub.start('research why the seas are rising');
    await settle();
    const job = hub.getSnapshot()[0];
    expect(job.status).toBe('done');
    expect(job.result).toBe('Seas are rising [1][2].\n\n## What the sources say\n- About 10 cm since 1993 [1].');
    expect(job.sources.map((s) => s.url)).toEqual(['https://climate.nasa.gov/sea', 'https://en.wikipedia.org/wiki/Sea_level_rise']);
    expect(job.steps.map((s) => s.label)).toEqual(['Researched 2 sources', 'Searching “sea level rise”', 'Reading climate.nasa.gov']);
    expect(job.steps.every((s) => s.status === 'done')).toBe(true);
  });
});
