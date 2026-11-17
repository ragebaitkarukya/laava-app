/**
 * Research: answering a question from several independent web sources, with
 * citations. A pipeline rather than a model left to wander, so every run does
 * the same careful work:
 *
 *   1. plan      the question becomes a few sub-questions and search queries,
 *                and whether the answer is a set of named things (companies,
 *                products, people) and whether contact details were asked for
 *   2. search    every query, two at a time; results merged and de-duplicated
 *   3. rank      by how trustworthy the site is (official and primary first,
 *                data-broker and social sites last), how well it matches, and
 *                variety (not five pages of one site)
 *   4. read      the best pages, text extracted, with their links and dates
 *   5. note      each page's facts that bear on the question, each with the
 *                page's own words for it: a fact whose words or figures are not
 *                on the page is dropped (the model's memory is not a source)
 *   6. gaps      which sub-questions are still open; for those, new searches
 *                and the most promising links found on the pages read (one
 *                more round, so a run cannot go on forever)
 *   7. check     for named things: each one's own site is found and crawled
 *                (home page, then its contact and about pages), its contact
 *                details read off those pages, and recent news searched, so a
 *                company that has closed is not reported as running
 *   8. answer    written from the notes only, dated where things change; any
 *                sentence with a figure no note has is taken out; contact
 *                details and what could not be verified are added by the code,
 *                from what was really read
 *
 * The sources listed are exactly the pages read, numbered as cited: the model
 * never writes an address, an e-mail or a phone number, so it cannot invent
 * one, and a citation to a number that was not given is removed.
 *
 * Everything that touches the outside (searching, fetching, the model) comes
 * in as a function, so the pipeline is tested without the network.
 */

import { readableText } from './page-text';
import { contactsOn, stripContacts, type Contact } from './contacts';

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
  /** E-mail addresses and phone numbers the page itself publishes. */
  contacts: Contact[];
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
  /** Markdown: the answer, findings with [n] citations, disagreements, how sure it is, contacts, what was not verified. */
  report: string;
  sources: ResearchSource[];
  subQuestions: string[];
}

export interface ResearchDeps {
  search: (query: string, signal?: AbortSignal) => Promise<SearchResult[]>;
  fetchPage: (url: string, signal?: AbortSignal) => Promise<string>;
  /** One model call: the messages in, the text out. `json` asks for one JSON object back. */
  ask: (messages: { role: 'system' | 'user'; content: string }[], options: { json?: boolean; maxTokens: number; signal?: AbortSignal; run?: string }) => Promise<string>;
  /** Each stage as it starts, for the job's trail ("Searching …", "Reading nasa.gov"). */
  progress?: (label: string, kind: 'search' | 'read' | 'look' | 'write') => void;
  signal?: AbortSignal;
  /** Today, for questions about what is new (tests fix it). */
  today?: string;
}

/** Pages read in the first round, and at most in the open rounds (each named thing checked adds its own). */
export const FIRST_READS = 5;
export const MAX_READS = 9;
/** Named things checked one by one, and pages read for each (its own site's pages, then one news page). */
export const MAX_ENTITIES = 5;
const OWN_SITE_PAGES = 3;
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

/** The site a page belongs to for "independent sources": en.wikipedia.org and wikipedia.org are one source; so are a.example.co.in and example.co.in. */
export const rootOf = (site: string): string => {
  const parts = site.split('.');
  const two = parts.length > 2 && /^(?:co|com|org|net|ac|gov|edu)$/.test(parts[parts.length - 2]) && parts[parts.length - 1].length === 2;
  return parts.slice(two ? -3 : -2).join('.');
};

const PRIMARY = /\.(?:gov|mil|int)(?:\.[a-z]{2})?$|\.gov\.[a-z]{2}$|\.edu(?:\.[a-z]{2})?$|\.ac\.[a-z]{2}$|(?:^|\.)(?:who\.int|un\.org|europa\.eu|oecd\.org|worldbank\.org|imf\.org|nasa\.gov|noaa\.gov|nih\.gov|cdc\.gov|ipcc\.ch|w3\.org|ietf\.org|iso\.org)$/;
const REFERENCE = /(?:^|\.)(?:wikipedia\.org|britannica\.com|nature\.com|science\.org|sciencedirect\.com|springer\.com|arxiv\.org|pubmed\.ncbi\.nlm\.nih\.gov|ncbi\.nlm\.nih\.gov|nejm\.org|thelancet\.com|bmj\.com|jstor\.org|acm\.org|ieee\.org|mozilla\.org|python\.org|microsoft\.com|apple\.com|google\.com|github\.com|stackoverflow\.com|reuters\.com|apnews\.com|bbc\.co\.uk|bbc\.com|economist\.com|ft\.com|nytimes\.com|theguardian\.com|nationalgeographic\.com|statista\.com|ourworldindata\.org|investopedia\.com|mayoclinic\.org|clevelandclinic\.org|nhs\.uk|healthline\.com|techcrunch\.com|bloomberg\.com|cnbc\.com|forbes\.com|livemint\.com|economictimes\.indiatimes\.com|thehindu\.com|hindustantimes\.com|indianexpress\.com|business-standard\.com|moneycontrol\.com|inc42\.com|yourstory\.com|entrackr\.com|the-ken\.com|ndtv\.com)$/;
const DOCS = /^(?:docs|developer|developers|learn|help|support|api|reference|devcenter)\./;
const WEAK = /(?:^|\.)(?:pinterest\.[a-z.]+|quora\.com|facebook\.com|instagram\.com|tiktok\.com|x\.com|twitter\.com|linkedin\.com|scribd\.com|slideshare\.net|coursehero\.com|chegg\.com|answers\.com|brainly\.[a-z.]+|reddit\.com|medium\.com|youtube\.com)$/;
/**
 * Sites that sell lists of companies and people: their pages are guessed and copied from elsewhere, often years
 * old, and their contact details are patterns ("first.last@") rather than anything the company published.
 */
const BROKER = /(?:^|\.)(?:cbinsights\.com|tracxn\.com|crunchbase\.com|zoominfo\.com|rocketreach\.co|contactout\.com|leadiq\.com|apollo\.io|signalhire\.com|lusha\.com|g2\.com|sourceforge\.net|capterra\.[a-z.]+|getapp\.com|owler\.com|craft\.co|pitchbook\.com|dnb\.com|zaubacorp\.com|tofler\.in|ambitionbox\.com|glassdoor\.[a-z.]+|justdial\.com|indiamart\.com|clay\.com|datanyze\.com|growjo\.com|kona-ai\.com|similarweb\.com|semrush\.com|f6s\.com|wellfound\.com|startupranking\.com|seedtable\.com|2une\.ai)$/;

/** How much a site is trusted, 0 to 3: official and primary sources, references, news and documentation, everyone else, then social, copy and data-broker sites. */
export function trustOf(url: string): number {
  const site = siteOf(url);
  if (!site) return 0;
  if (PRIMARY.test(site)) return 3;
  if (REFERENCE.test(site) || DOCS.test(site)) return 2;
  if (WEAK.test(site) || BROKER.test(site)) return 0;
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
    .map((c) => {
      // Trust counts only as far as the page is about the question: a government "Contact us" page beat every
      // edtech article for "edtech companies with contact details" (2026-11-16) on trust alone.
      const match = relevance(`${c.title} ${c.snippet}`, question);
      return { c, score: trustOf(c.url) * 1.5 * Math.min(1, match / 0.35) + match * 2 + Math.max(0, 1 - c.rank * 0.12) };
    });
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

/** A name's letters and digits only, lower case ("Physics Wallah" -> "physicswallah"). */
const squash = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * The thing's own site among search results for "<name> official website": the first result that is not a
 * reference, news, social or data-broker site and whose address or title carries the name. A site named in no
 * result is never guessed.
 */
export function ownSite(name: string, results: readonly SearchResult[]): string | null {
  const whole = squash(name);
  const parts = name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !STOP.has(w) && !/^(?:ltd|pvt|inc|llc|private|limited|company|india|technologies|official)$/.test(w));
  for (const r of results) {
    const site = siteOf(r.url);
    if (!site || REFERENCE.test(site) || WEAK.test(site) || BROKER.test(site) || PRIMARY.test(site)) continue;
    const host = squash(site);
    const title = squash(r.title.split(/[|\-–—:]/)[0] ?? r.title);
    const named = host.includes(whole) || (whole.length >= 4 && title.includes(whole)) || parts.some((p) => host.includes(squash(p)));
    if (named) {
      const u = new URL(r.url);
      return `${u.protocol}//${u.hostname}/`;
    }
  }
  return null;
}

/** Links on a site's page that lead to its contact, about or support pages, on the same site, best first. */
export function ownSiteLinks(page: ReadPage, max = 2): string[] {
  const root = rootOf(page.site);
  const want = /contact|reach[- ]?us|get[- ]in[- ]touch|support|help[- ]?(?:desk|center|centre)|customer[- ]care|about|company|corporate|who[- ]we[- ]are|our[- ]story|press|media|investor/i;
  const scored = page.links
    .filter((l) => rootOf(siteOf(l.url)) === root && (want.test(l.url) || want.test(l.text)))
    .map((l) => ({ url: l.url, score: (/contact|reach|touch|support|care/i.test(`${l.url} ${l.text}`) ? 2 : 1) - l.url.split('/').length * 0.01 }));
  scored.sort((a, b) => b.score - a.score);
  return [...new Set(scored.map((s) => s.url))].slice(0, max);
}

// ---------------------------------------------------------------------------
// Reading a page
// ---------------------------------------------------------------------------

/** A page's text, its date, its contact details and the links on it worth following. */
export function readPage(html: string, url: string): ReadPage {
  const { title, text } = readableText(html);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const ld = [...doc.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent ?? '').join(' ');
  const date =
    doc.querySelector('meta[property="article:modified_time"], meta[property="article:published_time"], meta[name="date"], meta[itemprop="dateModified"], meta[itemprop="datePublished"]')?.getAttribute('content') ??
    doc.querySelector('time[datetime]')?.getAttribute('datetime') ??
    ld.match(/"date(?:Modified|Published)"\s*:\s*"(\d{4}-\d{2}-\d{2})/)?.[1] ??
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
    if (links.length >= 80) break;
  }
  // A page built by scripts has little text in its HTML; its own description still says what it is.
  const described = text.length >= MIN_TEXT ? text : [doc.querySelector('meta[name="description"], meta[property="og:description"]')?.getAttribute('content') ?? '', text].join('\n').trim();
  return { url, title: title || siteOf(url), site: siteOf(url), text: described.slice(0, PAGE_CHARS), date: date ? date.slice(0, 10) : null, links, contacts: contactsOn(html, url) };
}

// ---------------------------------------------------------------------------
// Keeping the model to what the pages say
// ---------------------------------------------------------------------------

/** Text for comparing: lower case, one kind of quote and dash, words and numbers separated by single spaces. */
const flat = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[‘’“”]/g, "'")
    .replace(/(\d),(?=\d)/g, '$1')
    .replace(/[^\p{L}\p{N}.%]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The figures in a text (years, counts, amounts), as digits: "15,00,000 and 2.5" -> ["1500000", "2.5"]. Citation marks are not figures. */
export function figures(text: string): string[] {
  return [...text.replace(/\[\d+\]/g, ' ').replace(/(\d),(?=\d)/g, '$1').matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0].replace(/\.0+$/, '')).filter((n) => n.length >= 2 || n.includes('.'));
}

/**
 * Whether a note is really on its page: the words the model quoted are there (exactly, or nearly: a run of six
 * of them in a row and most of the rest), and every figure in the fact is on the page too. This is what keeps
 * the model's own memory ("Byju's has 15 lakh students") out of the research.
 */
export function onPage(fact: string, quote: string, pageText: string): boolean {
  const page = flat(pageText);
  const q = flat(quote);
  if (q.split(' ').length < 3) return false;
  let quoted = page.includes(q);
  if (!quoted) {
    const qw = q.split(' ');
    const have = new Set(page.split(' '));
    const share = qw.filter((w) => have.has(w)).length / qw.length;
    const run = qw.length >= 6 && qw.slice(0, qw.length - 5).some((_, i) => page.includes(qw.slice(i, i + 6).join(' ')));
    quoted = share >= 0.8 && run;
  }
  if (!quoted) return false;
  // Whole figures: "15" is not on a page that says "150".
  const onThePage = new Set(figures(pageText));
  return figures(fact).every((n) => onThePage.has(n));
}

/**
 * The report with every line or sentence that states a figure no note has taken out (a model writing a number
 * from memory), and with no e-mail address or phone number in it (those come from the pages, added by the code).
 */
export function keepSupported(report: string, material: string): { report: string; dropped: string[] } {
  const known = new Set(figures(material));
  const dropped: string[] = [];
  const fine = (s: string) => figures(s).every((n) => known.has(n));
  const lines = stripContacts(report)
    .split('\n')
    .flatMap((line) => {
      if (/^\s*#/.test(line) || /^\s*\|?\s*:?-{2,}/.test(line) || fine(line)) return [line];
      // A table row or a point goes whole; in prose only the sentence with the figure goes.
      if (/^\s*(?:\||[-*•]|\d+\.\s)/.test(line)) {
        dropped.push(line.trim());
        return [];
      }
      const sentences = line.split(/(?<=[.!?])\s+/);
      const kept = sentences.filter((s) => fine(s) || (dropped.push(s.trim()), false));
      return kept.length ? [kept.join(' ')] : [];
    });
  return { report: lines.join('\n'), dropped };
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
{"subQuestions":["..."],"queries":["..."],"recent":true|false,"entities":true|false,"contacts":true|false}
- subQuestions: 1 to 4 parts the answer needs (a simple question has 1).
- queries: 2 to 5 web searches that together cover every part, as a person would type them; include the year ${today.slice(0, 4)} when the question is about what is current, new, active or the best now; one query may target an official or primary source (e.g. "site:who.int ...").
- recent: whether the answer depends on how things stand now.
- entities: whether the answer is a set of named companies, organisations, products, places or people (find, list, compare, alternatives, competitors, "like X"), or is about named ones.
- contacts: whether the user asked for contact details (e-mail, phone, address or how to reach them).`;

const NOTES_PROMPT = (today: string) => `You take research notes from one web page. Today is ${today}. Given the question, its parts (numbered from 0) and the page, answer with one JSON object and nothing else:
{"facts":[{"about":0,"fact":"...","quote":"..."}]}
- Only facts the page itself states that help answer the question: names, figures, dates, definitions, findings, with the page's numbers exactly.
- quote: the page's own words that state the fact, copied exactly, 6 to 30 words. A fact you cannot quote from the page is not a note.
- One short sentence each, at most 8. "about" is the part it answers, or -1 for useful background.
- How things stand (whether a company still operates, its users, staff, funding, leaders, prices, rankings) changes: write the page's date into such a fact when the page has one ("as of 2023, ...").
- Note any closure, insolvency, takeover, shutdown, layoffs or relaunch the page reports, with its date.
- Never write an e-mail address or phone number in a fact.
- Nothing from your own knowledge. If the page is not relevant, give {"facts":[]}.`;

const ENTITIES_PROMPT = `You list the named things that answer a research question (companies, organisations, products, places or people), from research notes. Answer with one JSON object and nothing else:
{"entities":["..."]}
- Only names that are in the question or the notes, written as they are written there.
- Most relevant to the question first; a name the question asks about directly comes first; at most ${MAX_ENTITIES}.
- Leave out the thing the question compares against ("like X", "alternatives to X") unless it asks about X itself.`;

const GAPS_PROMPT = `You check research for gaps. Given the question, its parts (numbered from 0) and the notes so far (each tagged with its source), answer with one JSON object and nothing else:
{"open":[0],"queries":["..."],"follow":["words to look for in links"]}
- open: the parts the notes do not yet answer well (fewer than two independent sources, or nothing).
- queries: at most 3 new searches for the open parts (empty when nothing is open).
- follow: a few words naming what a link on a page should be about to be worth reading for the open parts.`;

const ANSWER_PROMPT = (today: string) => `You write the answer to a research question from numbered research notes. Today is ${today}. Use only the notes: nothing from your own knowledge, no sources that are not given, no names that are not in the notes.

Write Markdown, in this order:
1. The direct answer in one to three sentences, first, with no heading.
2. "## What the sources say": the findings as short points, each ending with the numbers of the sources that state it, like [1] or [2][4]. Put a table (Markdown, with a header row) where things are compared or several figures belong together.
3. "## Where they differ": only if sources disagree or one is out of date; say which says what, with their numbers.
4. "## How sure this is": one or two sentences: what at least two independent sources agree on (confirmed), what rests on one source, and what could not be found.

Rules:
- Things that change (whether something still operates, users or students, staff, funding, valuation, leaders, prices, rankings): say when the source said it ("as of 2023 [2]"). If a later note reports a closure, insolvency, takeover, shutdown or big layoffs, say so plainly and never present the older state as current. If the only source for such a fact is more than a year older than today, say it may be out of date.
- Write a figure only as a note gives it; never convert, total or estimate one.
- Never write an e-mail address, phone number, street address or web address: the contact details that were really found are added after your answer.
- Cite only the source numbers given; mark anything that is your inference, not stated by a source ("probably", "this suggests"); plain, clear words; no more than about 400 words.`;

interface Plan {
  subQuestions: string[];
  queries: string[];
  recent: boolean;
  entities: boolean;
  contacts: boolean;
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

/** What was checked about one named thing, for the contact table and the list of what could not be verified. */
interface Checked {
  name: string;
  /** Its own site, as a search result gave it (null when none could be found). */
  site: string | null;
  /** Its own site's pages that were read, whether or not they had much text. */
  ownPages: { url: string; title: string; contacts: Contact[] }[];
  /** Whether a recent news page about it was read. */
  news: boolean;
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
  const year = Number(today.slice(0, 4));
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
  const wantsContacts = planned?.contacts === true || /\b(?:contact|e-?mail|phone|number|address|reach (?:them|out))\b/i.test(question);
  const aboutNamedThings = planned?.entities === true || wantsContacts;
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
  /** Sites that were asked for a page and gave no text to read (they need a browser, or refuse readers). */
  const refused = new Set<string>();
  /** Reads one page; null when it gave nothing (the reason is kept for the list of what could not be verified). */
  const readOne = async (url: string): Promise<ReadPage | null> => {
    tried.add(normalise(url));
    progress(`Reading ${siteOf(url)}${new URL(url).pathname.length > 1 ? new URL(url).pathname.replace(/\/$/, '') : ''}`, 'read');
    const html = await deps.fetchPage(url, signal).catch(() => '');
    if (!html) refused.add(siteOf(url));
    return html ? readPage(html, url) : null;
  };
  const keep = (page: ReadPage | null): boolean => {
    if (!page || page.text.length < MIN_TEXT || pages.some((p) => normalise(p.url) === normalise(page.url))) return false;
    pages.push(page);
    return true;
  };
  const readSome = async (candidates: { url: string; title?: string }[], want: number, cap = MAX_READS) => {
    const queue = candidates.filter((c) => !tried.has(normalise(c.url)));
    let got = 0;
    // Read in small waves until enough pages gave real text (some block reading or are empty).
    while (got < want && queue.length && pages.length < cap) {
      const wave = queue.splice(0, Math.min(3, want - got, cap - pages.length));
      const read = await pool(wave, 3, (c) => readOne(c.url));
      stop();
      for (const page of read) {
        if (page && page.text.length < MIN_TEXT) refused.add(page.site);
        if (keep(page)) got++;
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
            { role: 'system', content: NOTES_PROMPT(today) },
            { role: 'user', content: `Question: ${question}\nParts:\n${parts}\n\nPage: ${page.title} (${page.site}${page.date ? `, dated ${page.date}` : ', undated'})\n${page.text}` },
          ],
          { json: true, maxTokens: 900, signal }
        )
        .catch(() => '');
      const facts = parseJson<{ facts?: { about?: unknown; fact?: unknown; quote?: unknown }[] }>(answer)?.facts ?? [];
      for (const f of facts.slice(0, 8)) {
        if (typeof f.fact !== 'string' || !f.fact.trim()) continue;
        // A fact the page does not state (its words or its figures are not there) is the model's memory: dropped.
        if (typeof f.quote !== 'string' || !onPage(f.fact, f.quote, `${page.title}\n${page.date ?? ''}\n${page.text}`)) continue;
        const about = typeof f.about === 'number' && f.about >= 0 && f.about < subQuestions.length ? f.about : -1;
        notes.push({ source: n, about, fact: stripContacts(f.fact.trim()) });
      }
    });
    stop();
  };
  const listed = () => notes.map((note) => `[${note.source} ${pages[note.source - 1].site}${pages[note.source - 1].date ? ` ${pages[note.source - 1].date}` : ''}] (part ${note.about}) ${note.fact}`).join('\n');

  // 2-5. Search, rank, read, note.
  await searchAll(queries);
  const topic = `${question} ${subQuestions.join(' ')}`;
  await readSome(rankSources(found, topic), FIRST_READS);
  await noteFrom(0);

  // 6. Gaps: one more round for what is still open, from new searches and from links on the pages read.
  if (pages.length) {
    progress('Checking what is still missing', 'look');
    const gaps = parseJson<Partial<Gaps>>(
      await deps
        .ask([{ role: 'system', content: GAPS_PROMPT }, { role: 'user', content: `Question: ${question}\nParts:\n${subQuestions.map((q, i) => `${i}. ${q}`).join('\n')}\n\nNotes:\n${listed() || '(none yet)'}` }], { json: true, maxTokens: 300, signal })
        .catch(() => '')
    );
    const open = (gaps?.open ?? []).filter((i): i is number => typeof i === 'number' && i >= 0 && i < subQuestions.length);
    const more = strings(gaps?.queries, 3);
    const cap = pages.length + 4;
    if (open.length) {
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
      await readSome([...links.map((l) => ({ url: l.url })), ...fromSearch], 4, cap);
      await noteFrom(before);
    }
  }

  // 7. Named things, after the gaps round so the names it found are in: each one's own site crawled for what it says and how to reach it, and recent news on it.
  const checked: Checked[] = [];
  if (aboutNamedThings && pages.length) {
    progress('Listing what to check one by one', 'look');
    const named = parseJson<{ entities?: unknown }>(
      await deps.ask([{ role: 'system', content: ENTITIES_PROMPT }, { role: 'user', content: `Question: ${question}\n\nNotes:\n${listed() || '(none)'}` }], { json: true, maxTokens: 200, signal }).catch(() => '')
    );
    // A name that is in neither the question nor any page read was made up: not checked.
    const everything = squash(`${question} ${pages.map((p) => `${p.title} ${p.text}`).join(' ')}`);
    const names = [...new Set(strings(named?.entities, MAX_ENTITIES * 2))].filter((n) => squash(n).length >= 2 && everything.includes(squash(n))).slice(0, MAX_ENTITIES);
    const before = pages.length;
    await pool(names, 2, async (name) => {
      const check: Checked = { name, site: null, ownPages: [], news: false };
      checked.push(check);
      progress(`Finding ${name}'s own site`, 'search');
      check.site = ownSite(name, await deps.search(`${name} official website`, signal).catch(() => []));
      stop();
      if (check.site) {
        const home = await readOne(check.site);
        const visit = (page: ReadPage | null, url: string) => {
          check.ownPages.push({ url: page?.url ?? url, title: page?.title ?? siteOf(url), contacts: page?.contacts ?? [] });
          keep(page);
        };
        visit(home, check.site);
        // Its contact and about pages, found by following the home page's own links.
        const inner = home ? ownSiteLinks(home, OWN_SITE_PAGES - 1).filter((u) => !tried.has(normalise(u))) : [];
        const more = await pool(inner, 2, (u) => readOne(u));
        more.forEach((page, i) => visit(page, inner[i]));
        stop();
      }
      // How it stands now: the newest news about it, from anyone but itself.
      progress(`Checking recent news on ${name}`, 'search');
      const news = (await deps.search(`${name} news ${year}`, signal).catch(() => []))
        .filter((r) => !check.site || rootOf(siteOf(r.url)) !== rootOf(siteOf(check.site)))
        .filter((r) => !tried.has(normalise(r.url)) && trustOf(r.url) > 0)
        .map((r, rank) => ({ r, score: trustOf(r.url) + (new RegExp(`\\b(?:${year}|${year - 1})\\b`).test(`${r.title} ${r.snippet} ${r.url}`) ? 2 : 0) + relevance(r.title, name) - rank * 0.1 }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 2);
      for (const { r } of news) {
        if (keep(await readOne(r.url))) {
          check.news = true;
          break;
        }
      }
      stop();
    });
    await noteFrom(before);
  }

  // 8. The answer, from the notes, citing the pages by number.
  const used = [...new Set(notes.map((n) => n.source))].sort((a, b) => a - b);
  const contactRows = wantsContacts ? checked : [];
  if (!used.length && !contactRows.some((c) => c.ownPages.some((p) => p.contacts.length))) {
    return {
      report: pages.length
        ? "I read several pages but none of them answered this. Try asking it another way, or more specifically."
        : "I couldn't reach any pages to read just now (no results, or the sites refused to be read). Try again in a moment.",
      sources: pages.map((p, i) => ({ n: i + 1, title: p.title, url: p.url })),
      subQuestions,
    };
  }
  // Sources are renumbered to just the ones with notes, in order, so the list under the answer has no gaps;
  // the pages the contact details were read on follow them.
  const renumber = new Map(used.map((old, i) => [old, i + 1]));
  const sources: ResearchSource[] = used.map((old) => ({ n: renumber.get(old)!, title: pages[old - 1].title, url: pages[old - 1].url }));
  const sourceFor = (url: string, title: string): number => {
    const had = sources.find((s) => normalise(s.url) === normalise(url));
    if (had) return had.n;
    sources.push({ n: sources.length + 1, title, url });
    return sources.length;
  };
  const material = used
    .map((old) => {
      const page = pages[old - 1];
      const facts = notes.filter((n) => n.source === old).map((n) => `- ${n.fact}${n.about >= 0 ? ` (part ${n.about})` : ''}`);
      return `[${renumber.get(old)}] ${page.title} — ${page.site}${page.date ? `, dated ${page.date}` : ', undated'}\n${facts.join('\n')}`;
    })
    .join('\n\n');
  const checkedLines = checked.map((c) => `- ${c.name}: ${c.site ? `own site ${siteOf(c.site)} read` : 'own site not found'}; ${c.news ? 'recent news read' : 'no recent news found'}`).join('\n');

  progress('Writing the answer', 'write');
  const written = used.length
    ? await deps.ask(
        [
          { role: 'system', content: ANSWER_PROMPT(today) },
          { role: 'user', content: `Question: ${question}\nParts:\n${subQuestions.map((q, i) => `${i}. ${q}`).join('\n')}\n\nNotes by source:\n${material}${checkedLines ? `\n\nChecked one by one:\n${checkedLines}` : ''}` },
        ],
        { maxTokens: 1600, signal }
      )
    : 'Here are the contact details I found on their own sites.';
  stop();
  // Any figure the notes do not have is the model's, not the sources': that sentence or point goes.
  const supported = keepSupported(cleanReport(written, used.length), `${material}\n${today}`);
  if (supported.dropped.length) console.info('[Research] taken out (figures no source gave):', supported.dropped);

  const extra: string[] = [];
  if (contactRows.length) {
    const rows = contactRows.map((c) => {
      const own = c.ownPages.flatMap((p) => p.contacts.map((contact) => ({ ...contact, title: p.title })));
      const domain = c.site ? rootOf(siteOf(c.site)) : '';
      // E-mails at the company's own domain first: those are certainly its own.
      const emails = own.filter((x) => x.kind === 'email').sort((a, b) => Number(b.value.endsWith(`@${domain}`)) - Number(a.value.endsWith(`@${domain}`))).slice(0, 2);
      const phones = own.filter((x) => x.kind === 'phone').slice(0, 2);
      const cite = [...new Set([...emails, ...phones].map((x) => sourceFor(x.url, x.title)))].map((n) => `[${n}]`).join('');
      const where = c.site ? siteOf(c.site) : 'own site not found';
      return `| ${c.name} | ${emails.map((e) => e.value).join(', ') || '—'} | ${phones.map((p) => p.value).join(', ') || '—'} | ${where} ${cite} |`;
    });
    extra.push('## Contact details', 'Only what each one publishes on its own site, as read today.', '', '| Name | E-mail | Phone | Read on |', '| --- | --- | --- | --- |', ...rows);
  }
  const unverified = [
    ...checked.filter((c) => !c.site).map((c) => `${c.name}: its own site could not be found, so nothing about it was checked at the source.`),
    ...(wantsContacts ? checked.filter((c) => c.site && !c.ownPages.some((p) => p.contacts.length)).map((c) => `${c.name}: no e-mail or phone number is published on the pages of ${siteOf(c.site!)} that could be read.`) : []),
    ...checked.filter((c) => !c.news).map((c) => `${c.name}: no recent news could be read, so whether it still operates as described was not confirmed.`),
    ...(refused.size ? [`These sites could not be read (they need a browser or refuse readers): ${[...refused].slice(0, 8).join(', ')}.`] : []),
  ];
  if (unverified.length) extra.push("## What I couldn't verify", ...unverified.map((line) => `- ${line}`));
  const report = [supported.report, ...(extra.length ? ['', extra.join('\n')] : [])].join('\n').trim();
  return { report, sources, subQuestions };
}
