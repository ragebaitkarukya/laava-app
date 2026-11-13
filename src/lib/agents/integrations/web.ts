/**
 * The web, for research: search it, and read pages. A job that is asked to
 * find something out ("search and give me a report on global warming") looks
 * it up and reads the pages itself, and every page it read is kept on the job
 * as a source, shown on its card.
 *
 * Both are fetched by the shell from the user's own PC (src-tauri/src/web.rs,
 * asked like a plain browser), never through a service that would see the searches. Search
 * results come from Brave Search's page, or DuckDuckGo's plain HTML page when Brave gives
 * none (DuckDuckGo answered this app with a bot check, 2026-11-13). Only reading (GET) is done:
 * nothing is posted to any site.
 */

import { callShell } from '../../desktop-shell';
import { brainService } from '../../freellmapi';
import { RESEARCH_ROUTES } from '../../model-routes';
import { research, type ResearchDeps } from '../../research/research';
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

/** One search: Brave Search's page, or DuckDuckGo's plain page when Brave gives nothing. */
export async function searchWeb(query: string, fetchPage: FetchPage, signal?: AbortSignal) {
  const q = encodeURIComponent(query);
  let results = parseBraveResults(await fetchPage(`https://search.brave.com/search?q=${q}`, signal).catch(() => ''));
  if (!results.length) results = parseResults(await fetchPage(`https://html.duckduckgo.com/html/?q=${q}`, signal).catch(() => ''));
  return results;
}

/** A research step's model call gives up after this long and the next route is asked (a call that hangs once stalled a whole run). */
const ASK_DEADLINE_MS = 40_000;

/** One model call for research, on the routes for it, each tried in turn until one answers. */
const askModel: ResearchDeps['ask'] = async (messages, { maxTokens, signal }) => {
  let lastError: unknown = null;
  for (const route of RESEARCH_ROUTES) {
    const deadline = AbortSignal.timeout(ASK_DEADLINE_MS);
    try {
      const text = await brainService.streamCompletion({ model: route.model, messages, temperature: 0.2, maxTokens: Math.min(maxTokens, route.maxTokens), reasoningEffort: route.reasoningEffort, signal: signal ? AbortSignal.any([signal, deadline]) : deadline, onDelta: () => {} });
      if (text.trim()) return text;
    } catch (err) {
      if (signal?.aborted) throw err;
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('No model answered.');
};

export function webTools(fetchPage: FetchPage = shellFetchPage, ask: ResearchDeps['ask'] = askModel): AgentTool[] {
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
      const found = await research(question, {
        search: (q, signal) => searchWeb(q, fetchPage, signal),
        fetchPage: (url, signal) => fetchPage(url, signal),
        ask,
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
      const results = await searchWeb(query, fetchPage, ctx.signal);
      if (!results.length) throw new Error(`The search for "${query}" found nothing. Try other words.`);
      return { summary: `Found ${results.length} results for “${query}”`, data: { results } };
    },
  };

  const readPage: AgentTool<{ url?: unknown }> = {
    name: 'read_page',
    app: APP,
    kind: 'read',
    description:
      'Opens a web page (usually one found with web_search) and reads its text, quietly, without opening a browser window. Every page read is listed to the user as a source. For a report, read three to five good pages from different sites.',
    parameters: { type: 'object', properties: { url: { type: 'string', description: 'The full address, starting with https://' } }, required: ['url'] },
    describe: (args) => `Reading ${typeof args.url === 'string' ? host(args.url) : 'a page'}`,
    async run(args, ctx) {
      const url = requireString(args, 'url');
      if (!/^https?:\/\//i.test(url)) throw new Error('That is not a web address: it must start with https://');
      const page = readableText(await fetchPage(url, ctx.signal));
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
