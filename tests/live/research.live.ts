// @vitest-environment jsdom
/**
 * The research agent on the real web with the real models: the pipeline the app runs (src/lib/research), with
 * the web read from this PC the way the shell reads it (a plain browser's request, GET only) and the models
 * through the deployed route, signed in as the project's first user, whose usage is put back afterwards.
 *
 *   RESEARCH_Q="..." RESEARCH_OUT=before pnpm exec vitest run --config vitest.live.config.ts tests/live/research.live.ts
 *
 * Writes measurements/research/<RESEARCH_OUT>.md: the report, its sources, the trail of stages and the time.
 * Spends model quota: one research run is 10 to 40 model calls.
 */

import { afterAll, beforeAll, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { research, type ResearchDeps } from '../../src/lib/research/research';
import { searchWeb } from '../../src/lib/agents/integrations/web';
import { RESEARCH_ROUTES } from '../../src/lib/model-routes';
import { signIn } from './route';

const QUESTION = process.env.RESEARCH_Q ?? 'Find edtech companies like Physics Wallah in India, with their contact details';
const OUT = process.env.RESEARCH_OUT ?? 'run';

/** As src-tauri/src/web.rs asks: a browser's headers, redirects followed, 20 s, 3 MB. */
async function fetchPage(url: string, signal?: AbortSignal): Promise<string> {
  if (!/^https?:\/\//i.test(url)) throw new Error('not a web address');
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    redirect: 'follow',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  return text.slice(0, 3 * 1024 * 1024);
}

let route: Awaited<ReturnType<typeof signIn>>;
beforeAll(async () => {
  route = await signIn();
});
afterAll(async () => {
  await route?.restore();
});

it('researches the question on the real web', async () => {
  const trail: string[] = [];
  const started = performance.now();
  const stamp = () => `${((performance.now() - started) / 1000).toFixed(1)}s`;
  let calls = 0;
  const ask: ResearchDeps['ask'] = async (messages, { maxTokens, signal }) => {
    calls++;
    let last: unknown = null;
    for (const r of RESEARCH_ROUTES) {
      try {
        const text = await route.complete({ model: r.model, messages, temperature: 0.2, maxTokens: Math.min(maxTokens, r.maxTokens), reasoningEffort: r.reasoningEffort, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(40_000)]) : AbortSignal.timeout(40_000), onDelta: () => {} });
        if (text.trim()) return text;
      } catch (err) {
        last = err;
      }
    }
    throw last instanceof Error ? last : new Error('no model answered');
  };
  const found = await research(QUESTION, {
    search: (q, signal) => searchWeb(q, fetchPage, signal),
    fetchPage,
    ask,
    progress: (label) => trail.push(`${stamp()} ${label}`),
  });
  const seconds = ((performance.now() - started) / 1000).toFixed(0);
  mkdirSync('measurements/research', { recursive: true });
  const text = [
    `# ${QUESTION}`,
    `Run "${OUT}" on ${new Date().toISOString()}: ${seconds} s, ${calls} model calls, ${found.sources.length} sources.`,
    '',
    '## Report as the user sees it',
    '',
    found.report,
    '',
    '## Sources',
    ...found.sources.map((s) => `${s.n}. ${s.title} — ${s.url}`),
    '',
    '## Trail',
    ...trail,
  ].join('\n');
  writeFileSync(`measurements/research/${OUT}.md`, text);
  console.log(text);
}, 15 * 60_000);
