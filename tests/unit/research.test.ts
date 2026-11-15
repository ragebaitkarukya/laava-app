// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { research, rankSources, trustOf, normalise, cleanReport, readPage, type ResearchDeps } from '../../src/lib/research/research.ts';

const page = (title: string, body: string, links: [string, string][] = [], date?: string) =>
  `<html><head><title>${title}</title>${date ? `<meta property="article:published_time" content="${date}">` : ''}</head><body><nav>Menu Home</nav><article>${body
    .split('\n')
    .map((p) => `<p>${p}</p>`)
    .join('')}${links.map(([href, text]) => `<a href="${href}">${text}</a>`).join('')}</article><footer>© site</footer></body></html>`;
const long = (s: string) => `${s} ${'This paragraph explains the topic in plenty of careful detail for readers. '.repeat(6)}`;

describe('judging sources', () => {
  it('trusts official and primary sources most, references next, social and copy sites least', () => {
    expect(trustOf('https://www.nasa.gov/climate')).toBe(3);
    expect(trustOf('https://www.who.int/news')).toBe(3);
    expect(trustOf('https://web.mit.edu/x')).toBe(3);
    expect(trustOf('https://en.wikipedia.org/wiki/X')).toBe(2);
    expect(trustOf('https://docs.python.org/3/')).toBe(2);
    expect(trustOf('https://someblog.example/post')).toBe(1);
    expect(trustOf('https://www.pinterest.com/pin/1')).toBeLessThan(1);
    expect(trustOf('https://www.quora.com/q')).toBeLessThan(1);
  });

  it('ranks trustworthy, matching pages first, and spreads the reading over different sites', () => {
    const found = [
      { title: 'Best memes about sea level', url: 'https://www.pinterest.com/a', snippet: 'pins', rank: 0 },
      { title: 'Sea level rise explained', url: 'https://blog.example/a', snippet: 'sea level rise causes', rank: 1 },
      { title: 'Sea level rise explained part 2', url: 'https://blog.example/b', snippet: 'sea level rise causes', rank: 2 },
      { title: 'Global sea level', url: 'https://climate.nasa.gov/vital-signs/sea-level', snippet: 'sea level rise measured by satellites', rank: 3 },
      { title: 'Sea level rise', url: 'https://en.wikipedia.org/wiki/Sea_level_rise', snippet: 'sea level rise', rank: 4 },
    ];
    const order = rankSources(found, 'What causes sea level rise?').map((c) => c.url);
    expect(order[0]).toContain('nasa.gov');
    expect(order.slice(0, 3)).toContain('https://en.wikipedia.org/wiki/Sea_level_rise');
    // The second page of the same blog comes after a page of a site not yet read.
    expect(order.indexOf('https://blog.example/b')).toBeGreaterThan(order.indexOf('https://en.wikipedia.org/wiki/Sea_level_rise'));
    expect(order.at(-1)).toContain('pinterest');
  });

  it('treats one page under different addresses as one page', () => {
    expect(normalise('https://www.example.com/a/?utm_source=x#top')).toBe(normalise('https://example.com/a'));
  });

  it('reads a page: its text without menus, its date, and links worth following (not sign-in or share links)', () => {
    const read = readPage(page('Sea level', long('Seas rose 10 cm since 1993.'), [['/data/tide-gauges', 'Tide gauge records'], ['/login', 'Sign in to your account'], ['https://x.com/share?u=1', 'Share this']], '2026-03-02T10:00:00Z'), 'https://climate.example.org/sea');
    expect(read.text).toContain('Seas rose 10 cm since 1993.');
    expect(read.text).not.toContain('Menu Home');
    expect(read.date).toBe('2026-03-02');
    expect(read.links.map((l) => l.url)).toEqual(['https://climate.example.org/data/tide-gauges']);
  });

  it('keeps only citations to sources that exist, and no address the model wrote', () => {
    expect(cleanReport('Seas rose [1][7]. See [NASA](https://nasa.gov) or https://evil.example/x for more.', 2)).toBe('Seas rose [1]. See NASA or  for more.');
  });
});

/** A small web: two searches' results and the pages behind them. */
function fakeWeb() {
  const pages: Record<string, string> = {
    'https://climate.nasa.gov/sea': page('Sea level | NASA', long('Global sea level has risen about 10 centimetres since 1993, measured by satellites.\nMelting ice sheets and warming water are the two main causes.'), [['https://climate.nasa.gov/ice-sheets', 'Ice sheets and sea level']]),
    'https://en.wikipedia.org/wiki/Sea_level_rise': page('Sea level rise - Wikipedia', long('Between 1901 and 2018 the average sea level rose by 15 to 25 cm.\nThermal expansion and melting glaciers cause it.')),
    'https://blog.example/sea': page('My take', long('Sea level is a hot topic.')),
    'https://climate.nasa.gov/ice-sheets': page('Ice sheets | NASA', long('Greenland and Antarctica lose about 400 billion tonnes of ice a year.')),
    'https://www.pinterest.com/x': '',
  };
  const results: Record<string, { title: string; url: string; snippet: string }[]> = {
    default: [
      { title: 'Sea level | NASA', url: 'https://climate.nasa.gov/sea', snippet: 'Global sea level rise since 1993' },
      { title: 'Sea level rise', url: 'https://en.wikipedia.org/wiki/Sea_level_rise', snippet: 'sea level rise causes' },
      { title: 'My take on sea level', url: 'https://blog.example/sea', snippet: 'sea level opinions' },
      { title: 'Sea pins', url: 'https://www.pinterest.com/x', snippet: 'sea' },
    ],
  };
  const searched: string[] = [];
  const fetched: string[] = [];
  return {
    searched,
    fetched,
    search: async (q: string) => {
      searched.push(q);
      return results.default;
    },
    fetchPage: async (url: string) => {
      fetched.push(url);
      if (!(url in pages)) throw new Error('404');
      return pages[url];
    },
  };
}

/** A model that answers each stage by what it is asked (recognised by its instructions). */
function fakeModel(log: string[]): ResearchDeps['ask'] {
  return async (messages) => {
    const system = messages[0].content;
    const user = messages[1].content;
    if (system.startsWith('You plan web research')) {
      log.push('plan');
      return '```json\n{"subQuestions":["How much has sea level risen?","What causes it?","How much ice is lost?"],"queries":["sea level rise since 1993","causes of sea level rise"],"recent":false}\n```';
    }
    if (system.startsWith('You take research notes')) {
      log.push('notes');
      if (user.includes('rose by 15 to 25 cm')) return '{"facts":[{"about":0,"fact":"Sea level rose 15–25 cm between 1901 and 2018.","quote":"Between 1901 and 2018 the average sea level rose by 15 to 25 cm"},{"about":1,"fact":"Thermal expansion and melting glaciers cause it.","quote":"Thermal expansion and melting glaciers cause it."}]}';
      if (user.includes('10 centimetres')) return '{"facts":[{"about":0,"fact":"Sea level rose about 10 cm since 1993.","quote":"Global sea level has risen about 10 centimetres since 1993, measured by satellites."},{"about":1,"fact":"Melting ice sheets and warming water are the main causes.","quote":"Melting ice sheets and warming water are the two main causes."}]}';
      if (user.includes('400 billion tonnes')) return '{"facts":[{"about":2,"fact":"Greenland and Antarctica lose about 400 billion tonnes of ice a year.","quote":"Greenland and Antarctica lose about 400 billion tonnes of ice a year."}]}';
      return '{"facts":[]}';
    }
    if (system.startsWith('You check research for gaps')) {
      log.push('gaps');
      return user.includes('400 billion') ? '{"open":[],"queries":[],"follow":[]}' : '{"open":[2],"queries":[],"follow":["ice sheets"]}';
    }
    log.push('answer');
    expect(user).toContain('[1]');
    expect(user).not.toContain('My take'); // a page with nothing for the question is not given to the writer
    return 'Sea level is rising, mostly from melting ice and warming water [1][2].\n\n## What the sources say\n- About 10 cm since 1993 [1]; 15–25 cm since 1901 [2].\n- Ice sheets lose about 400 billion tonnes a year [3].\n- Also see [9] and https://made-up.example/.\n\n## How sure this is\nThe causes are confirmed by two sources [1][2]; the ice figure rests on one [3].';
  };
}

describe('research', () => {
  it('plans, searches, reads the best sources, follows a link for what is missing, and answers with citations to the pages read', async () => {
    const web = fakeWeb();
    const log: string[] = [];
    const stages: string[] = [];
    const result = await research('Why is sea level rising, and by how much?', { search: web.search, fetchPage: web.fetchPage, ask: fakeModel(log), progress: (label) => stages.push(label), today: '2026-11-13' });

    expect(web.searched).toEqual(['sea level rise since 1993', 'causes of sea level rise']);
    // Trusted sources read first; the Pinterest page (no text) is not a source.
    expect(web.fetched.slice(0, 2)).toEqual(['https://climate.nasa.gov/sea', 'https://en.wikipedia.org/wiki/Sea_level_rise']);
    // The ice question was open after the first round: the link on NASA's page about ice sheets was followed.
    expect(web.fetched).toContain('https://climate.nasa.gov/ice-sheets');
    expect(log[0]).toBe('plan');
    expect(log.filter((s) => s === 'gaps')).toHaveLength(1);
    expect(log.at(-1)).toBe('answer');

    // Sources: only pages that gave notes, numbered as cited.
    expect(result.sources.map((s) => s.url)).toEqual(['https://climate.nasa.gov/sea', 'https://en.wikipedia.org/wiki/Sea_level_rise', 'https://climate.nasa.gov/ice-sheets']);
    expect(result.sources.map((s) => s.n)).toEqual([1, 2, 3]);
    // A citation to a source that does not exist, and an address the model wrote, are gone.
    expect(result.report).not.toContain('[9]');
    expect(result.report).not.toContain('made-up.example');
    expect(result.report.startsWith('Sea level is rising')).toBe(true);
    expect(stages).toContain('Reading climate.nasa.gov/sea');
    expect(stages.at(-1)).toBe('Writing the answer');
  });

  it('says so plainly when nothing could be read', async () => {
    const result = await research('Anything?', {
      search: async () => [],
      fetchPage: async () => '',
      ask: async () => '{"subQuestions":["Anything?"],"queries":["anything"]}',
      today: '2026-11-13',
    });
    expect(result.report).toMatch(/couldn't reach any pages/);
    expect(result.sources).toEqual([]);
  });

  it('stops when the job is stopped', async () => {
    const stop = new AbortController();
    const web = fakeWeb();
    const running = research('Why is sea level rising?', {
      search: async (q) => {
        stop.abort();
        return web.search(q);
      },
      fetchPage: web.fetchPage,
      ask: fakeModel([]),
      signal: stop.signal,
      today: '2026-11-13',
    });
    await expect(running).rejects.toThrow(/Stopped/);
  });
});
