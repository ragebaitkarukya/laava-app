// @vitest-environment jsdom
/**
 * Research through the user's own Chrome: what the AskLaava extension reads off Google's and Bing's pages and
 * off any page (extension/chrome/extract.js), which addresses it may open, and that AskLaava uses Chrome first
 * and goes back to its own reader whenever Chrome is not connected or fails.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { chromeBrowser, type WebBrowser } from '../../src/lib/chrome.ts';
import { chromeFirst, searchWeb, wakeEngines, webTools } from '../../src/lib/agents/integrations/web.ts';

type Results = { results: { title: string; url: string; snippet: string }[]; blocked: boolean };
const extension = new Function(`${readFileSync(resolve(__dirname, '../../extension/chrome/extract.js'), 'utf8')}\nreturn { asklaavaMayRead, asklaavaGoogleResults, asklaavaBingResults, asklaavaPageSnapshot };`)() as {
  asklaavaMayRead: (url: string) => boolean;
  asklaavaGoogleResults: (max: number, doc: Document) => Results;
  asklaavaBingResults: (max: number, doc: Document) => Results;
  asklaavaPageSnapshot: (settleMs: number, maxChars: number, doc: Document) => Promise<{ html: string; url: string; status: number }>;
};
const page = (html: string, url = 'https://www.google.com/search?q=global+warming&hl=en') => new JSDOM(html, { url }).window.document;

const GOOGLE = `<html><body>
  <div id="tads"><div><a href="https://ads.example.com/"><h3>Buy carbon credits</h3></a></div></div>
  <div id="search"><div id="rso">
    <div class="MjjYud"><div class="g"><div><a href="https://climate.nasa.gov/evidence/" data-ved="1"><br><h3 class="LC20lb">Evidence - NASA Science</h3><div><cite>https://climate.nasa.gov › evidence</cite></div></a></div>
      <div class="VwiC3b"><span>How do we know <em>climate</em> change is real?</span></div></div></div>
    <div class="MjjYud"><div data-text-ad="1"><a href="https://shop.example.com/"><h3>Sponsored</h3></a></div></div>
    <div class="MjjYud"><div class="g"><a href="/url?q=https://www.ipcc.ch/report/ar6/&amp;sa=U"><h3>AR6 Synthesis Report</h3><cite>ipcc.ch</cite></a><div><span>The latest   assessment from the IPCC.</span></div></div></div>
    <div class="MjjYud"><a href="https://www.google.com/search?q=related"><h3>People also search for</h3></a></div>
    <div class="MjjYud"><div class="g"><a href="https://climate.nasa.gov/evidence/"><h3>Evidence, again</h3></a></div></div>
    <div class="MjjYud"><div class="g"><a href="https://en.wikipedia.org/wiki/Global_warming"><h3>Global warming - Wikipedia</h3></a><div class="VwiC3b">Present-day climate change includes both global warming and its wider effects.</div></div></div>
  </div></div>
</body></html>`;

describe('what the extension reads off a results page', () => {
  it("takes Google's organic results: real addresses, snippets, no adverts, no Google pages, no repeats", () => {
    const { results, blocked } = extension.asklaavaGoogleResults(8, page(GOOGLE));
    expect(blocked).toBe(false);
    expect(results).toEqual([
      { title: 'Evidence - NASA Science', url: 'https://climate.nasa.gov/evidence/', snippet: 'How do we know climate change is real?' },
      { title: 'AR6 Synthesis Report', url: 'https://www.ipcc.ch/report/ar6/', snippet: 'The latest assessment from the IPCC.' },
      { title: 'Global warming - Wikipedia', url: 'https://en.wikipedia.org/wiki/Global_warming', snippet: 'Present-day climate change includes both global warming and its wider effects.' },
    ]);
    expect(extension.asklaavaGoogleResults(1, page(GOOGLE)).results).toHaveLength(1);
  });

  it("says when Google showed its consent page or its traffic check instead of results (so Bing is asked)", () => {
    expect(extension.asklaavaGoogleResults(8, page('<form action="https://consent.google.com/save"><button>Accept all</button></form>', 'https://consent.google.com/ml?continue=x')).blocked).toBe(true);
    expect(extension.asklaavaGoogleResults(8, page('<form id="captcha-form"></form>', 'https://www.google.com/sorry/index?continue=x')).blocked).toBe(true);
  });

  it("takes Bing's results through its redirect links", () => {
    const real = 'https://www.vedantu.com/contact-us';
    const href = `https://www.bing.com/ck/a?!&&p=abc&u=a1${btoa(real).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}&ntb=1`;
    const html = `<ol id="b_results"><li class="b_algo"><h2><a href="${href}">Contact Vedantu</a></h2><div class="b_caption"><p>Reach us   any time.</p></div></li><li class="b_algo"><h2><a href="https://www.bing.com/images/search?q=x">Images</a></h2></li></ol>`;
    expect(extension.asklaavaBingResults(8, page(html, 'https://www.bing.com/search?q=vedantu')).results).toEqual([{ title: 'Contact Vedantu', url: real, snippet: 'Reach us any time.' }]);
  });
});

describe('what the extension hands back from a page', () => {
  it('the HTML without scripts and styles, its dates kept, every link a full address, and no more than asked', async () => {
    const doc = page(
      `<html><head><title>A story</title><script>var tracking = 1</script><script type="application/ld+json">{"datePublished":"2026-11-01"}</script><style>p { color: red }</style></head>
       <body><article><p>Hello there.</p><a href="story-2">The next story</a><svg><circle r="1"/></svg></article></body></html>`,
      'https://example.org/news/story-1'
    );
    const snap = await extension.asklaavaPageSnapshot(0, 1_000_000, doc);
    expect(snap.url).toBe('https://example.org/news/story-1');
    expect(snap.html.startsWith('<!doctype html>')).toBe(true);
    expect(snap.html).toContain('href="https://example.org/news/story-2"');
    expect(snap.html).toContain('"datePublished":"2026-11-01"');
    expect(snap.html).toContain('Hello there.');
    expect(snap.html).not.toMatch(/tracking|<style|<svg/);
    expect((await extension.asklaavaPageSnapshot(0, 40, doc)).html).toHaveLength(40);
    // The page itself is left as it was.
    expect(doc.querySelector('script')?.textContent).toContain('tracking');
  });

  it('opens only web pages, never this PC, its network or files (as the shell does)', () => {
    for (const ok of ['https://climate.nasa.gov/evidence/', 'http://example.com/a?b=1', 'https://8.8.8.8/']) expect(extension.asklaavaMayRead(ok), ok).toBe(true);
    for (const refused of ['file:///C:/Users/x/secret.txt', 'ftp://example.com/', 'chrome://settings', 'javascript:alert(1)', 'http://localhost:31415/v1', 'http://127.0.0.1:47815/', 'http://2130706433/', 'http://192.168.1.1/', 'http://10.0.0.5/', 'http://172.20.0.1/', 'http://169.254.1.1/', 'http://printer.local/', 'http://app.localhost/', 'http://[::1]/', 'not a url']) {
      expect(extension.asklaavaMayRead(refused), refused).toBe(false);
    }
  });
});

describe('research uses Chrome first, and its own reader when Chrome is not there', () => {
  const found = [{ title: 'Evidence of global warming - NASA', url: 'https://climate.nasa.gov/evidence/', snippet: 'How we know global warming is real.' }];
  const ARTICLE = `<html><head><title>Evidence</title></head><body><article>${[1, 2, 3, 4].map((n) => `<p>Finding ${n}: carbon dioxide in the air is at its highest level in 800,000 years, measured in ice cores and at Mauna Loa.</p>`).join('')}</article></body></html>`;
  const BING = '<li class="b_algo"><h2><a href="https://example.org/a">A page</a></h2><p>About warming.</p></li>';
  const notConnected: WebBrowser = { search: () => Promise.reject(new Error('Chrome is not connected to AskLaava.')), read: () => Promise.reject(new Error('Chrome is not connected to AskLaava.')) };

  it('searches in Chrome when it is connected, and asks no search engine itself', async () => {
    wakeEngines();
    const asked: string[] = [];
    const browser: WebBrowser = { search: async () => found, read: async () => '' };
    expect(await searchWeb('global warming', async (url) => (asked.push(url), BING), undefined, browser)).toEqual(found);
    expect(asked).toEqual([]);
  });

  it('searches the engines when Chrome is not connected, found nothing, or found pages about something else', async () => {
    const offTopic = [{ title: 'GLOBLE', url: 'https://globle-game.com/', snippet: 'Every day, there is a new Mystery Country.' }];
    for (const browser of [notConnected, { search: async () => [], read: async () => '' }, { search: async () => offTopic, read: async () => '' }, null]) {
      wakeEngines();
      const asked: string[] = [];
      const results = await searchWeb('warming', async (url) => {
        asked.push(new URL(url).hostname);
        if (url.includes('brave')) throw new Error('HTTP 429');
        return BING;
      }, undefined, browser);
      expect(results).toEqual([{ title: 'A page', url: 'https://example.org/a', snippet: 'About warming.' }]);
      expect(asked).toEqual(['search.brave.com', 'www.bing.com']);
    }
    wakeEngines();
  });

  it('reads pages in Chrome when it can, and with its own reader when Chrome fails or gives nothing', async () => {
    const fetched: string[] = [];
    const fetchPage = async (url: string) => (fetched.push(url), '<p>from the shell</p>');
    const inChrome = chromeFirst(fetchPage, { search: async () => [], read: async (url) => `<p>from Chrome: ${url}</p>` });
    expect(await inChrome('https://example.com/a')).toBe('<p>from Chrome: https://example.com/a</p>');
    expect(fetched).toEqual([]);
    expect(await chromeFirst(fetchPage, notConnected)('https://example.com/b')).toBe('<p>from the shell</p>');
    expect(await chromeFirst(fetchPage, { search: async () => [], read: async () => '  ' })('https://example.com/c')).toBe('<p>from the shell</p>');
    expect(fetched).toEqual(['https://example.com/b', 'https://example.com/c']);
  });

  it('does not go on to its own reader once the job was stopped', async () => {
    const stop = new AbortController();
    const fetched: string[] = [];
    const reader = chromeFirst(async (url) => (fetched.push(url), 'x'), {
      search: async () => [],
      read: async () => {
        stop.abort();
        throw new Error('Stopped.');
      },
    });
    await expect(reader('https://example.com/', stop.signal)).rejects.toThrow('Stopped.');
    expect(fetched).toEqual([]);
  });

  it("the agent's web_search and read_page go through Chrome", async () => {
    wakeEngines();
    const fetched: string[] = [];
    const browser: WebBrowser = { search: async () => found, read: async (url) => (url === found[0].url ? ARTICLE : '') };
    const tools = webTools(async (url) => (fetched.push(url), ''), async () => '', browser);
    const ctx = { signal: new AbortController().signal } as never;
    const search = await tools.find((t) => t.name === 'web_search')!.run({ query: 'global warming evidence' }, ctx);
    expect(search.data).toEqual({ results: found });
    const read = await tools.find((t) => t.name === 'read_page')!.run({ url: found[0].url }, ctx);
    expect(read.sources).toEqual([{ title: 'Evidence', url: found[0].url }]);
    expect(fetched).toEqual([]);
  });

  it('outside the desktop app, Chrome is simply not there (every call fails at once)', async () => {
    await expect(chromeBrowser.search('x')).rejects.toThrow(/desktop app/);
    await expect(chromeBrowser.read('https://example.com/')).rejects.toThrow(/desktop app/);
  });
});
