/**
 * The web, for research: search it, and read pages. A job that is asked to
 * find something out ("search and give me a report on global warming") looks
 * it up and reads the pages itself, and every page it read is kept on the job
 * as a source, shown on its card.
 *
 * When the user has added the AskLaava extension to their Chrome (Settings > Integrations > Chrome),
 * both are done there: Google's results, and pages as the browser shows them (src/lib/chrome.ts).
 * Search pages turn away a program reading them from this PC; the user's own browser is let in.
 * Otherwise, or when Chrome fails, both are fetched by the shell from the user's own PC
 * (src-tauri/src/web.rs, asked like a plain browser), never through a service that would see the
 * searches: results from Brave Search's page, then Bing, DuckDuckGo and Wikipedia. Only reading
 * is done: nothing is posted to any site.
 */

import { CHROME_NEEDED, chromeBrowser, researchNeedsChrome, type WebBrowser } from '../../chrome';
import { callShell } from '../../desktop-shell';
import { brainService } from '../../freellmapi';
import { RESEARCH_ROUTES } from '../../model-routes';
import { relevance, research, type ResearchDeps } from '../../research/research';
import { requireString, type AgentTool, type Integration, type Source } from '../tools';

const APP = 'Web';
/** How much of one page the model is given: about 1,000 words, the substance of an article, short enough to read four or five. */
export const PAGE_CHARS = 6_000;
const RESULTS = 8;

/** The address DuckDuckGo's result link stands for (its links go through a redirect that carries the real address). */
export function realAddress(href: string): string | null {
  try {
    const url = new URL(href, 'https://duckduckgo.com');
    const target = url.searchParams.get('uddg');
    const real = new URL(target ?? url.href);
    if (!/^https?:$/.test(real.protocol) || /(^|\.)duckduckgo\.com$/.test(real.hostname)) return null;
    return real.href;
  } catch {
    return null;
  }
}

/** The results on DuckDuckGo's HTML page: title, address and the snippet under it. Adverts are left out. */
export function parseResults(html: string): { title: string; url: string; snippet: string }[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: { title: string; url: string; snippet: string }[] = [];
  for (const result of doc.querySelectorAll('.result')) {
    if (result.classList.contains('result--ad')) continue;
    const link = result.querySelector<HTMLAnchorElement>('a.result__a');
    const url = link ? realAddress(link.getAttribute('href') ?? '') : null;
    if (!link || !url || out.some((r) => r.url === url)) continue;
    out.push({ title: link.textContent?.trim() ?? url, url, snippet: result.querySelector('.result__snippet')?.textContent?.trim() ?? '' });
    if (out.length >= RESULTS) break;
  }
  return out;
}

/** The web results on a Brave Search page: title, address and the snippet under it. */
export function parseBraveResults(html: string): { title: string; url: string; snippet: string }[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: { title: string; url: string; snippet: string }[] = [];
  for (const result of doc.querySelectorAll('[data-type="web"]')) {
    const link = result.querySelector<HTMLAnchorElement>('a[href^="http"]');
    const url = link?.getAttribute('href') ?? '';
    if (!url || /(^|\.)brave\.com\//.test(url.replace(/^https?:\/\//, '').split('?')[0] + '/') || out.some((r) => r.url === url)) continue;
    const title = result.querySelector('.title')?.textContent?.trim() || link?.textContent?.trim() || url;
    out.push({ title, url, snippet: result.querySelector('.generic-snippet, .snippet-description')?.textContent?.replace(/\s+/g, ' ').trim() ?? '' });
    if (out.length >= RESULTS) break;
  }
  return out;
}

export { readableText } from '../../research/page-text';
import { readableText } from '../../research/page-text';

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/** A page's HTML, fetched by the shell. */
export type FetchPage = (url: string, signal?: AbortSignal) => Promise<string>;
const shellFetchPage: FetchPage = (url) => callShell<string>('web_get', { url });

/**
 * Pages read in the user's Chrome when it is connected (a page built by scripts is read whole there, and a site
 * that turns away readers lets a browser in), else, or when Chrome could not, with `fetchPage`.
 */
export function chromeFirst(fetchPage: FetchPage, browser: WebBrowser | null = chromeBrowser): FetchPage {
  if (!browser) return fetchPage;
  return async (url, signal) => {
    try {
      const html = await browser.read(url, signal);
      if (html.trim()) return html;
    } catch (err) {
      if (signal?.aborted) throw err;
    }
    return fetchPage(url, signal);
  };
}

/** The address a Bing result link stands for: its links go through a redirect that carries the real address in `u`, base64. */
export function bingAddress(href: string): string | null {
  try {
    const url = new URL(href, 'https://www.bing.com');
    const u = url.searchParams.get('u');
    const real = new URL(u?.startsWith('a1') ? atob(u.slice(2).replace(/-/g, '+').replace(/_/g, '/')) : url.href);
    if (!/^https?:$/.test(real.protocol) || /(^|\.)bing\.com$|(^|\.)microsoft\.com$/.test(real.hostname)) return null;
    return real.href;
  } catch {
    return null;
  }
}

/** The web results on a Bing page: title, address and the snippet under it. */
export function parseBingResults(html: string): { title: string; url: string; snippet: string }[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: { title: string; url: string; snippet: string }[] = [];
  for (const result of doc.querySelectorAll('li.b_algo')) {
    const link = result.querySelector<HTMLAnchorElement>('h2 a');
    const url = link ? bingAddress(link.getAttribute('href') ?? '') : null;
    if (!link || !url || out.some((r) => r.url === url)) continue;
    out.push({ title: link.textContent?.trim() || url, url, snippet: result.querySelector('.b_caption p, p')?.textContent?.replace(/\s+/g, ' ').trim() ?? '' });
    if (out.length >= RESULTS) break;
  }
  return out;
}

/** Wikipedia's own search (its API answers readers without a bot check): articles, as results. */
export function parseWikipediaResults(json: string): { title: string; url: string; snippet: string }[] {
  try {
    const found = (JSON.parse(json) as { query?: { search?: { title?: string; snippet?: string }[] } }).query?.search ?? [];
    return found
      // Articles only: not Wikipedia's own pages ("Wikipedia:Contact us", "Help:...").
      .filter((r): r is { title: string; snippet?: string } => typeof r.title === 'string' && !/^(?:Wikipedia|Help|Template|Category|Portal|File|Special|Talk|User):|^Main Page$/.test(r.title))
      .slice(0, RESULTS)
      .map((r) => ({ title: `${r.title} - Wikipedia`, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, '_'))}`, snippet: (r.snippet ?? '').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&') }));
  } catch {
    return [];
  }
}

/**
 * The search engines, in the order they are asked. One that refuses or gives nothing (Brave answers a burst of
 * searches with HTTP 429; DuckDuckGo with a bot check, measured 2026-11-16) is left alone for a while, so a
 * research run of fifteen searches moves on to the next engine instead of asking a refusing one each time.
 * Wikipedia is last: it only has encyclopedia articles, but it always answers.
 */
const ENGINES: { name: string; url: (q: string) => string; parse: (html: string) => { title: string; url: string; snippet: string }[] }[] = [
  { name: 'brave', url: (q) => `https://search.brave.com/search?q=${q}`, parse: parseBraveResults },
  { name: 'bing', url: (q) => `https://www.bing.com/search?q=${q}&setlang=en`, parse: parseBingResults },
  { name: 'duckduckgo', url: (q) => `https://html.duckduckgo.com/html/?q=${q}`, parse: parseResults },
  { name: 'wikipedia', url: (q) => `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=${RESULTS}&srsearch=${q}`, parse: parseWikipediaResults },
];
const ENGINE_REST_MS = 3 * 60_000;
/** The least time between two searches on one engine: a burst is what gets a reader refused. */
const ENGINE_GAP_MS = 1100;
const resting = new Map<string, number>();
const nextAt = new Map<string, number>();

/**
 * Whether results are about the search at all. Bing answers some searches from this app with pages on anything
 * but the question (Chinese Q&A threads and dress-up games for "top edtech companies in India", 2026-11-16): such
 * an answer is passed over for the next engine, as if it had given nothing.
 */
export function onTopic(results: readonly { title: string; snippet: string }[], query: string): boolean {
  if (!results.length) return false;
  const about = results.filter((r) => relevance(`${r.title} ${r.snippet}`, query) >= 0.25).length;
  return about / results.length >= 0.3;
}

/**
 * One search: in the user's Chrome when it is connected and its results are about the search, else on the first
 * engine that is not resting and gives results about it.
 */
export async function searchWeb(query: string, fetchPage: FetchPage, signal?: AbortSignal, browser: WebBrowser | null = chromeBrowser) {
  if (browser) {
    const found = await browser.search(query, signal).catch(() => []);
    if (onTopic(found, query)) return found.slice(0, RESULTS);
    if (signal?.aborted) return [];
  }
  const q = encodeURIComponent(query);
  for (const engine of ENGINES) {
    if ((resting.get(engine.name) ?? 0) > Date.now()) continue;
    const wait = (nextAt.get(engine.name) ?? 0) - Date.now();
    nextAt.set(engine.name, Math.max(Date.now(), nextAt.get(engine.name) ?? 0) + ENGINE_GAP_MS);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    if (signal?.aborted) return [];
    let refused = false;
    const results = engine.parse(await fetchPage(engine.url(q), signal).catch(() => ((refused = true), '')));
    if (onTopic(results, query)) return results;
    if (signal?.aborted) return [];
    // Refused, or a page with no results (a bot check): rest it. Results about something else: just try the next.
    if (refused || !results.length) resting.set(engine.name, Date.now() + ENGINE_REST_MS);
  }
  return [];
}

/** Every engine asked again, at once (tests). */
export function wakeEngines(): void {
  resting.clear();
  nextAt.clear();
}

/** A research step's model call gives up after this long and the next route is asked (a call that hangs once stalled a whole run). */
const ASK_DEADLINE_MS = 40_000;

/** One model call for research, on the routes for it, each tried in turn until one answers. */
const askModel: ResearchDeps['ask'] = async (messages, { maxTokens, signal, run }) => {
  let lastError: unknown = null;
  for (const route of RESEARCH_ROUTES) {
    const deadline = AbortSignal.timeout(ASK_DEADLINE_MS);
    try {
      const text = await brainService.streamCompletion({ model: route.model, messages, research: run, temperature: 0.2, maxTokens: Math.min(maxTokens, route.maxTokens), reasoningEffort: route.reasoningEffort, signal: signal ? AbortSignal.any([signal, deadline]) : deadline, onDelta: () => {} });
      if (text.trim()) return text;
    } catch (err) {
      if (signal?.aborted) throw err;
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('No model answered.');
};

/** `fetchPage` reads pages when Chrome (`browser`) is not connected; null for no Chrome at all. */
export function webTools(fetchPage: FetchPage = shellFetchPage, ask: ResearchDeps['ask'] = askModel, browser: WebBrowser | null = chromeBrowser, needsChrome: () => Promise<boolean> = researchNeedsChrome): AgentTool[] {
  const readWebPage = chromeFirst(fetchPage, browser);
  const researchTool: AgentTool<{ question?: unknown }> = {
    name: 'research',
    app: APP,
    kind: 'search',
    description:
      'Researches a question on the web properly and gives back the finished answer, with numbered citations and the list of sources: it plans what to look for, runs several searches, picks trustworthy and independent sites, reads them, follows useful links, cross-checks the facts and writes the answer. Use it for anything that needs looking up beyond one quick fact: research, reports, comparisons, "what is the latest on", "find out", explanations that need sources. Its answer is shown to the user as it is: do not call anything after it.',
    parameters: { type: 'object', properties: { question: { type: 'string', description: "The question to research, in full, in the user's words with any detail they gave" } }, required: ['question'] },
    describe: (args) => `Researching “${typeof args.question === 'string' ? args.question : ''}”`,
    async run(args, ctx) {
      const question = requireString(args, 'question');
      // Research runs in the user's own Chrome: without the extension, the user is shown how to add it instead.
      if (await needsChrome()) return { summary: 'Needs AskLaava in Chrome first', data: { needs: 'chrome' }, final: CHROME_NEEDED, needs: 'chrome' as const };
      // Every model call of this run carries its id: the route counts the run once, as the week's deep research.
      const run = crypto.randomUUID();
      const found = await research(question, {
        search: (q, signal) => searchWeb(q, fetchPage, signal, browser),
        fetchPage: readWebPage,
        ask: (messages, options) => ask(messages, { ...options, run }),
        signal: ctx.signal,
        progress: (label, kind) => ctx.progress?.(label, kind),
      });
      return {
        summary: `Researched ${found.sources.length} ${found.sources.length === 1 ? 'source' : 'sources'}`,
        data: { answer: found.report },
        sources: found.sources.map((s) => ({ title: s.title, url: s.url })),
        final: found.report,
      };
    },
  };

  const webSearch: AgentTool<{ query?: unknown }> = {
    name: 'web_search',
    app: APP,
    kind: 'search',
    description:
      'Searches the web and gives back the top results: title, address and a short snippet each. For one quick fact, or to find a page to open or work with. For research, reports or anything that needs sources, use research instead.',
    parameters: { type: 'object', properties: { query: { type: 'string', description: 'What to search for, as you would type it into a search engine' } }, required: ['query'] },
    describe: (args) => `Searching for “${typeof args.query === 'string' ? args.query : ''}”`,
    async run(args, ctx) {
      const query = requireString(args, 'query');
      const results = await searchWeb(query, fetchPage, ctx.signal, browser);
      if (!results.length) throw new Error(`The search for "${query}" found nothing. Try other words.`);
      return { summary: `Found ${results.length} results for “${query}”`, data: { results } };
    },
  };

  const readPage: AgentTool<{ url?: unknown }> = {
    name: 'read_page',
    app: APP,
    kind: 'read',
    description:
      'Opens a web page (usually one found with web_search) and reads its text, quietly in the background. Every page read is listed to the user as a source. For a report, read three to five good pages from different sites.',
    parameters: { type: 'object', properties: { url: { type: 'string', description: 'The full address, starting with https://' } }, required: ['url'] },
    describe: (args) => `Reading ${typeof args.url === 'string' ? host(args.url) : 'a page'}`,
    async run(args, ctx) {
      const url = requireString(args, 'url');
      if (!/^https?:\/\//i.test(url)) throw new Error('That is not a web address: it must start with https://');
      const page = readableText(await readWebPage(url, ctx.signal));
      if (page.text.length < 200) throw new Error(`${host(url)} gave almost no text (it may need a browser, or block reading). Try another result.`);
      const source: Source = { title: page.title || host(url), url };
      const cut = page.text.length > PAGE_CHARS;
      return { summary: `Read ${host(url)}`, data: { title: page.title, url, text: page.text.slice(0, PAGE_CHARS), ...(cut ? { note: 'The page was longer; this is its beginning.' } : {}) }, sources: [source] };
    },
  };

  return [researchTool, webSearch, readPage];
}

export const web: Integration = {
  id: 'web',
  name: APP,
  summary: 'Research questions on the web: several searches, trustworthy sources read and cross-checked, and an answer with numbered citations.',
  cues: /\b(?:search|research|look (?:it |this |that )?up|look into|find out|google|report|summar(?:y|ise|ize)|sources?|latest news|compare|investigate)\b/i,
  tools: webTools(),
};
