/**
 * Research: answering a question from several independent web sources, with
 * citations. A pipeline rather than a model left to wander, so every run does
 * the same careful work:
 *
 *   1. plan      the question becomes a few sub-questions and search queries
 *   2. search    every query, two at a time; results merged and de-duplicated
 *   3. rank      by how trustworthy the site is (official and primary first),
 *                how well it matches, and variety (not five pages of one site)
 *   4. read      the best pages, text extracted, with their links and dates
 *   5. note      each page's facts that bear on the question, numbered by page:
 *                these notes are the research's memory, not the pages
 *   6. gaps      which sub-questions are still open; for those, new searches
 *                and the most promising links found on the pages read (one
 *                more round, so a run cannot go on forever)
 *   7. answer    written from the notes only: a direct answer first, then the
 *                findings with [n] citations, a table where things are
 *                compared, where sources disagree, and how sure it is
 *
 * The sources listed are exactly the pages read, numbered as cited: the model
 * never writes an address, so it cannot invent one, and a citation to a number
 * that was not given is removed.
 *
 * Everything that touches the outside (searching, fetching, the model) comes
 * in as a function, so the pipeline is tested without the network.
 */

import { readableText } from './page-text';

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}
export interface ReadPage {
  url: string;
  title: string;
  site: string;
  text: string;
  /** When the page says it was published or updated, if it does. */
  date: string | null;
  /** Links on the page worth following: where they go and what they say. */
  links: { url: string; text: string }[];
}
export interface Note {
  /** The page it came from: its number in the sources (1-based). */
  source: number;
  /** The sub-question it helps answer (0-based), or -1 for background. */
  about: number;
  fact: string;
}
export interface ResearchSource {
  n: number;
  title: string;
  url: string;
}
export interface ResearchResult {
  /** Markdown: the answer, findings with [n] citations, disagreements, how sure it is. */
  report: string;
  sources: ResearchSource[];
  subQuestions: string[];
}

export interface ResearchDeps {
  search: (query: string, signal?: AbortSignal) => Promise<SearchResult[]>;
  fetchPage: (url: string, signal?: AbortSignal) => Promise<string>;
  /** One model call: the messages in, the text out. `json` asks for one JSON object back. */
  ask: (messages: { role: 'system' | 'user'; content: string }[], options: { json?: boolean; maxTokens: number; signal?: AbortSignal }) => Promise<string>;
  /** Each stage as it starts, for the job's trail ("Searching …", "Reading nasa.gov"). */
  progress?: (label: string, kind: 'search' | 'read' | 'look' | 'write') => void;
  signal?: AbortSignal;
  /** Today, for questions about what is new (tests fix it). */
  today?: string;
}

/** Pages read in the first round, and at most in all. */
export const FIRST_READS = 5;
export const MAX_READS = 9;
const PAGE_CHARS = 6_000;
const MIN_TEXT = 300;

// ---------------------------------------------------------------------------
// Judging sources (no model: rules a person would use)
// ---------------------------------------------------------------------------

export const siteOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
};

/** The site a page belongs to for "independent sources": en.wikipedia.org and wikipedia.org are one source. */
const rootOf = (site: string) => site.split('.').slice(-2).join('.');

const PRIMARY = /\.(?:gov|mil|int)(?:\.[a-z]{2})?$|\.gov\.[a-z]{2}$|\.edu(?:\.[a-z]{2})?$|\.ac\.[a-z]{2}$|(?:^|\.)(?:who\.int|un\.org|europa\.eu|oecd\.org|worldbank\.org|imf\.org|nasa\.gov|noaa\.gov|nih\.gov|cdc\.gov|ipcc\.ch|w3\.org|ietf\.org|iso\.org)$/;
const REFERENCE = /(?:^|\.)(?:wikipedia\.org|britannica\.com|nature\.com|science\.org|sciencedirect\.com|springer\.com|arxiv\.org|pubmed\.ncbi\.nlm\.nih\.gov|ncbi\.nlm\.nih\.gov|nejm\.org|thelancet\.com|bmj\.com|jstor\.org|acm\.org|ieee\.org|mozilla\.org|python\.org|microsoft\.com|apple\.com|google\.com|github\.com|stackoverflow\.com|reuters\.com|apnews\.com|bbc\.co\.uk|bbc\.com|economist\.com|ft\.com|nytimes\.com|theguardian\.com|nationalgeographic\.com|statista\.com|ourworldindata\.org|investopedia\.com|mayoclinic\.org|clevelandclinic\.org|nhs\.uk|healthline\.com)$/;
const DOCS = /^(?:docs|developer|developers|learn|help|support|api|reference|devcenter)\./;
const WEAK = /(?:^|\.)(?:pinterest\.[a-z.]+|quora\.com|facebook\.com|instagram\.com|tiktok\.com|x\.com|twitter\.com|linkedin\.com|scribd\.com|slideshare\.net|coursehero\.com|chegg\.com|answers\.com|brainly\.[a-z.]+|reddit\.com|medium\.com|youtube\.com)$/;

/** How much a site is trusted, 0 to 3: official and primary sources, references and documentation, everyone else, then social and copy sites. */
export function trustOf(url: string): number {
  const site = siteOf(url);
  if (!site) return 0;
  if (PRIMARY.test(site)) return 3;
  if (REFERENCE.test(site) || DOCS.test(site)) return 2;
  if (WEAK.test(site)) return 0;
  return 1;
}

const STOP = new Set('a an and are as at be by do does for from has have how i in is it of on or that the this to was what when where which who why will with you your about into than then there their them they its can more most'.split(' '));
const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w));

/** How many of the question's words a text has, 0 to 1. */
export function relevance(text: string, question: string): number {
  const want = new Set(words(question));
  if (!want.size) return 0;
  const have = new Set(words(text));
  let hit = 0;
  for (const w of want) if (have.has(w)) hit++;
  return hit / want.size;
}

interface Candidate extends SearchResult {
  /** How high it came in its search (0 = first). */
  rank: number;
}

/**
 * The pages to read, best first: trust, then how well title and snippet match, then how high the search put it;
 * a second page from the same site counts for much less, a third for nothing, so the reading is spread over
 * independent sources.
 */
export function rankSources(found: readonly Candidate[], question: string, skip: ReadonlySet<string> = new Set()): Candidate[] {
  const scored = found
    .filter((c) => !skip.has(normalise(c.url)) && /^https?:\/\//.test(c.url) && !/\.(?:pdf|docx?|pptx?|xlsx?|zip)(?:$|\?)/i.test(c.url))
    .map((c) => ({ c, score: trustOf(c.url) * 1.5 + relevance(`${c.title} ${c.snippet}`, question) * 2 + Math.max(0, 1 - c.rank * 0.12) }));
  scored.sort((a, b) => b.score - a.score);
  const perSite = new Map<string, number>();
  const out: { c: Candidate; score: number }[] = [];
  for (const s of scored) {
    const site = rootOf(siteOf(s.c.url));
    const seen = perSite.get(site) ?? 0;
    perSite.set(site, seen + 1);
    out.push({ c: s.c, score: s.score - seen * 1.8 });
  }
  return out.sort((a, b) => b.score - a.score).map((s) => s.c);
}

/** One address for one page: no fragment, no tracking parameters, no trailing slash. */
export function normalise(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    for (const p of [...u.searchParams.keys()]) if (/^(?:utm_|fbclid|gclid|ref$|ref_)/i.test(p)) u.searchParams.delete(p);
    return `${u.protocol}//${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}${u.search}`.toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

// ---------------------------------------------------------------------------
// Reading a page
// ---------------------------------------------------------------------------

/** A page's text, its date and the links on it worth following. */
export function readPage(html: string, url: string): ReadPage {
  const { title, text } = readableText(html);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const date =
    doc.querySelector('meta[property="article:modified_time"], meta[property="article:published_time"], meta[name="date"], meta[itemprop="dateModified"], meta[itemprop="datePublished"]')?.getAttribute('content') ??
    doc.querySelector('time[datetime]')?.getAttribute('datetime') ??
    null;
  const links: { url: string; text: string }[] = [];
  const seen = new Set<string>();
  for (const a of doc.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const label = a.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    if (label.length < 4 || label.length > 120) continue;
    let target: string;
    try {
      target = new URL(a.getAttribute('href') ?? '', url).href;
    } catch {
      continue;
    }
    if (!/^https?:/.test(target) || /\/(?:login|signin|signup|register|cart|account|share|privacy|terms|cookie)/i.test(target)) continue;
    const key = normalise(target);
    if (seen.has(key) || key === normalise(url)) continue;
    seen.add(key);
    links.push({ url: target, text: label });
    if (links.length >= 60) break;
  }
  return { url, title: title || siteOf(url), site: siteOf(url), text: text.slice(0, PAGE_CHARS), date: date ? date.slice(0, 10) : null, links };
}

// ---------------------------------------------------------------------------
// The model's parts
// ---------------------------------------------------------------------------

/** The first JSON object in a model's answer (models wrap it in prose or fences now and then). */
export function parseJson<T>(text: string): T | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}

const PLAN_PROMPT = (today: string) => `You plan web research. Today is ${today}.
Given a question, answer with one JSON object and nothing else:
{"subQuestions":["..."],"queries":["..."],"recent":true|false}
- subQuestions: 1 to 4 parts the answer needs (a simple question has 1).
- queries: 2 to 5 web searches that together cover every part, as a person would type them; include the year when the question is about what is current or new; one query may target an official or primary source (e.g. "site:who.int ...").
- recent: whether the answer depends on recent information.`;

const NOTES_PROMPT = `You take research notes from one web page. Given the question, its parts (numbered from 0) and the page, answer with one JSON object and nothing else:
{"facts":[{"about":0,"fact":"..."}]}
- Only facts the page itself states that help answer the question: figures, dates, names, definitions, findings, with the page's numbers exactly.
- One short sentence each, at most 8. "about" is the part it answers, or -1 for useful background.
- Nothing from your own knowledge. If the page is not relevant, give {"facts":[]}.`;

const GAPS_PROMPT = `You check research for gaps. Given the question, its parts (numbered from 0) and the notes so far (each tagged with its source), answer with one JSON object and nothing else:
{"open":[0],"queries":["..."],"follow":["words to look for in links"]}
- open: the parts the notes do not yet answer well (fewer than two independent sources, or nothing).
- queries: at most 3 new searches for the open parts (empty when nothing is open).
- follow: a few words naming what a link on a page should be about to be worth reading for the open parts.`;

const ANSWER_PROMPT = (today: string) => `You write the answer to a research question from numbered research notes. Today is ${today}. Use only the notes: nothing from your own knowledge, no sources that are not given.

Write Markdown, in this order:
1. The direct answer in one to three sentences, first, with no heading.
2. "## What the sources say": the findings as short points, each ending with the numbers of the sources that state it, like [1] or [2][4]. Put a table (Markdown, with a header row) where things are compared or several figures belong together.
3. "## Where they differ": only if sources disagree or one is out of date; say which says what, with their numbers.
4. "## How sure this is": one or two sentences: what at least two independent sources agree on (confirmed), what rests on one source, and what could not be found.

Rules: cite only the source numbers given; never write a web address; mark anything that is your inference, not stated by a source, as such ("probably", "this suggests"); plain, clear words; no more than about 350 words.`;

interface Plan {
  subQuestions: string[];
  queries: string[];
  recent: boolean;
}
interface Gaps {
  open: number[];
  queries: string[];
  follow: string[];
}

const strings = (v: unknown, max: number): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.trim() !== '').map((s) => s.trim()).slice(0, max) : []);

/** Keeps only citations to sources that exist, and drops any address the model wrote anyway. */
export function cleanReport(report: string, count: number): string {
  return report
    .replace(/\[(\d+)\]/g, (whole, n: string) => (Number(n) >= 1 && Number(n) <= count ? whole : ''))
    .replace(/\[([^\]]+)\]\((?:https?:)?\/\/[^)]+\)/g, '$1')
    .replace(/(?<![\w/])https?:\/\/\S+/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

// ---------------------------------------------------------------------------
// The pipeline
// ---------------------------------------------------------------------------

async function pool<T, R>(items: readonly T[], width: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(width, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await work(items[i]);
      }
    })
  );
  return out;
}

export async function research(question: string, deps: ResearchDeps): Promise<ResearchResult> {
  const { signal } = deps;
  const today = deps.today ?? new Date().toISOString().slice(0, 10);
  const progress = deps.progress ?? (() => {});
  const stop = () => {
    if (signal?.aborted) throw new DOMException('Stopped.', 'AbortError');
  };

  // 1. Plan.
  progress('Planning the research', 'look');
  const planned = parseJson<Partial<Plan>>(await deps.ask([{ role: 'system', content: PLAN_PROMPT(today) }, { role: 'user', content: question }], { json: true, maxTokens: 500, signal }).catch(() => ''));
  const subQuestions = strings(planned?.subQuestions, 4);
  if (!subQuestions.length) subQuestions.push(question);
  const queries = strings(planned?.queries, 5);
  if (!queries.length) queries.push(question);
  stop();

  const found: Candidate[] = [];
  const known = new Set<string>();
  const searchAll = async (qs: string[]) => {
    await pool(qs, 2, async (q) => {
      progress(`Searching “${q}”`, 'search');
      const results = await deps.search(q, signal).catch(() => []);
      results.forEach((r, rank) => {
        const key = normalise(r.url);
        if (!known.has(key)) {
          known.add(key);
          found.push({ ...r, rank });
        }
      });
    });
    stop();
  };

  const pages: ReadPage[] = [];
  const notes: Note[] = [];
  const tried = new Set<string>();
  const readSome = async (candidates: { url: string; title?: string }[], want: number) => {
    const queue = candidates.filter((c) => !tried.has(normalise(c.url)));
    let got = 0;
    // Read in small waves until enough pages gave real text (some block reading or are empty).
    while (got < want && queue.length && pages.length < MAX_READS) {
      const wave = queue.splice(0, Math.min(3, want - got, MAX_READS - pages.length));
      const read = await pool(wave, 3, async (c) => {
        tried.add(normalise(c.url));
        progress(`Reading ${siteOf(c.url)}`, 'read');
        const html = await deps.fetchPage(c.url, signal).catch(() => '');
        const page = html ? readPage(html, c.url) : null;
        return page && page.text.length >= MIN_TEXT ? page : null;
      });
      stop();
      for (const page of read) {
        if (!page || pages.some((p) => normalise(p.url) === normalise(page.url))) continue;
        pages.push(page);
        got++;
      }
    }
  };
  const noteFrom = async (from: number) => {
    const fresh = pages.slice(from).map((page, i) => ({ page, n: from + i + 1 }));
    if (!fresh.length) return;
    progress(`Taking notes from ${fresh.length} ${fresh.length === 1 ? 'page' : 'pages'}`, 'look');
    const parts = subQuestions.map((q, i) => `${i}. ${q}`).join('\n');
    await pool(fresh, 4, async ({ page, n }) => {
      const answer = await deps
        .ask(
          [
            { role: 'system', content: NOTES_PROMPT },
            { role: 'user', content: `Question: ${question}\nParts:\n${parts}\n\nPage: ${page.title} (${page.site}${page.date ? `, dated ${page.date}` : ''})\n${page.text}` },
          ],
          { json: true, maxTokens: 700, signal }
        )
        .catch(() => '');
      const facts = parseJson<{ facts?: { about?: unknown; fact?: unknown }[] }>(answer)?.facts ?? [];
      for (const f of facts.slice(0, 8)) {
        if (typeof f.fact !== 'string' || !f.fact.trim()) continue;
        const about = typeof f.about === 'number' && f.about >= 0 && f.about < subQuestions.length ? f.about : -1;
        notes.push({ source: n, about, fact: f.fact.trim() });
      }
    });
    stop();
  };

  // 2-5. Search, rank, read, note.
  await searchAll(queries);
  const topic = `${question} ${subQuestions.join(' ')}`;
  await readSome(rankSources(found, topic), FIRST_READS);
  await noteFrom(0);

  // 6. Gaps: one more round for what is still open, from new searches and from links on the pages read.
  if (pages.length) {
    progress('Checking what is still missing', 'look');
    const listed = notes.map((note) => `[${note.source} ${pages[note.source - 1].site}] (part ${note.about}) ${note.fact}`).join('\n');
    const gaps = parseJson<Partial<Gaps>>(
      await deps
        .ask([{ role: 'system', content: GAPS_PROMPT }, { role: 'user', content: `Question: ${question}\nParts:\n${subQuestions.map((q, i) => `${i}. ${q}`).join('\n')}\n\nNotes:\n${listed || '(none yet)'}` }], { json: true, maxTokens: 300, signal })
        .catch(() => '')
    );
    const open = (gaps?.open ?? []).filter((i): i is number => typeof i === 'number' && i >= 0 && i < subQuestions.length);
    const more = strings(gaps?.queries, 3);
    if (open.length && pages.length < MAX_READS) {
      const before = pages.length;
      if (more.length) await searchAll(more);
      // Links on the pages already read, about what is still missing, are often the best next pages.
      const wanted = `${strings(gaps?.follow, 6).join(' ')} ${open.map((i) => subQuestions[i]).join(' ')}`;
      const links = pages
        .flatMap((p) => p.links.map((l) => ({ ...l, from: p.site })))
        .map((l) => ({ ...l, score: relevance(l.text, wanted) * 2 + trustOf(l.url) * 0.5 }))
        .filter((l) => l.score >= 0.9)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);
      const fromSearch = rankSources(found, `${question} ${open.map((i) => subQuestions[i]).join(' ')}`, tried).slice(0, 4);
      await readSome([...links.map((l) => ({ url: l.url })), ...fromSearch], Math.min(4, MAX_READS - pages.length));
      await noteFrom(before);
    }
  }

  // 7. The answer, from the notes, citing the pages by number.
  const used = [...new Set(notes.map((n) => n.source))].sort((a, b) => a - b);
  if (!used.length) {
    return {
      report: pages.length
        ? "I read several pages but none of them answered this. Try asking it another way, or more specifically."
        : "I couldn't reach any pages to read just now (no results, or the sites refused to be read). Try again in a moment.",
      sources: pages.map((p, i) => ({ n: i + 1, title: p.title, url: p.url })),
      subQuestions,
    };
  }
  // Sources are renumbered to just the ones with notes, in order, so the list under the answer has no gaps.
  const renumber = new Map(used.map((old, i) => [old, i + 1]));
  const sources = used.map((old) => ({ n: renumber.get(old)!, title: pages[old - 1].title, url: pages[old - 1].url }));
  const material = used
    .map((old) => {
      const page = pages[old - 1];
      const facts = notes.filter((n) => n.source === old).map((n) => `- ${n.fact}${n.about >= 0 ? ` (part ${n.about})` : ''}`);
      return `[${renumber.get(old)}] ${page.title} — ${page.site}${page.date ? `, dated ${page.date}` : ''}\n${facts.join('\n')}`;
    })
    .join('\n\n');
  progress('Writing the answer', 'write');
  const written = await deps.ask(
    [
      { role: 'system', content: ANSWER_PROMPT(today) },
      { role: 'user', content: `Question: ${question}\nParts:\n${subQuestions.map((q, i) => `${i}. ${q}`).join('\n')}\n\nNotes by source:\n${material}` },
    ],
    { maxTokens: 1400, signal }
  );
  stop();
  return { report: cleanReport(written, sources.length), sources, subQuestions };
}
