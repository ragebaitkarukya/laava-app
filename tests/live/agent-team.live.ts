/**
 * Agent teams with the real models (owner, 2026-11-16: "How's that working?"). A big request goes through the real
 * agent loop (the hub, its prompt, the team skill, run_team, the deployed route and its models); only the computer
 * is pretend, so nothing on this machine is written or opened. It shows whether the lead decides on a team, whom it
 * casts, what each member did, what the merged result is, and what the job cost the user's month.
 *
 *   LAAVA_ENV_FILE=<path to .env.server.local> pnpm exec vitest run --config vitest.live.config.ts tests/live/agent-team.live.ts
 *
 * AGENT_TEAM_OUT names a folder for the report (report.txt, calls.json) and the files the team made. Spends model
 * quota (a team job is 15 to 30 requests); the user's count is put back afterwards.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

const live = vi.hoisted(() => ({ token: '' }));
vi.mock('../../src/lib/supabase', async (original) => ({ ...(await original<typeof import('../../src/lib/supabase')>()), accessToken: () => live.token }));

import { AgentHub, type AgentJob } from '../../src/lib/agents/agent-hub';
import { completeTurn, type CompleteTurn } from '../../src/lib/agents/agent-model';
import { appTools } from '../../src/lib/agents/integrations/apps';
import { fileTools } from '../../src/lib/agents/integrations/files';
import { fakeComputer } from '../helpers/fake-computer';
import { signIn } from './route';

const REQUEST = process.env.AGENT_TEAM_REQUEST ?? 'make me a website for my bakery Sweet Crumbs in Jaipur, with our menu, our story and how to order, and open it';
const OUT = process.env.AGENT_TEAM_OUT ?? 'measurements/agent-team';

interface Entry {
  /** "lead", or the member's title. */
  who: string;
  at: number;
  ms: number;
  model?: string;
  offered: string[];
  calls: { name: string; args: string }[];
  text: string;
  error?: string;
}

let route: Awaited<ReturnType<typeof signIn>>;
beforeAll(async () => {
  route = await signIn();
  live.token = route.token;
});
afterAll(async () => {
  await route?.restore();
});

/** Who is asking: the lead's prompt is the agent's own; a member's starts "You are the <title> (<id>) on a small AskLaava team". */
const whoIs = (system: string) => system.match(/^You are the (.+?) \(([^)]+)\) on a small AskLaava team/)?.[1] ?? 'lead';

it(`a team: ${REQUEST}`, async () => {
  const pc = fakeComputer({});
  const log: Entry[] = [];
  const t0 = performance.now();
  const logged: CompleteTurn = async (messages, tools, signal) => {
    const started = performance.now();
    const who = whoIs(String(messages[0]?.content ?? ''));
    const entry: Entry = { who, at: Math.round(started - t0), ms: 0, offered: tools.map((t) => t.name), calls: [], text: '' };
    log.push(entry);
    try {
      const turn = await completeTurn(messages, tools, signal);
      Object.assign(entry, { ms: Math.round(turn.ms), model: turn.model, calls: turn.calls.map((c) => ({ name: c.name, args: JSON.stringify(c.args) })), text: turn.text });
      return turn;
    } catch (err) {
      Object.assign(entry, { ms: Math.round(performance.now() - started), error: (err as Error).message });
      throw err;
    }
  };

  // Every request to the route, with how it ended: the server counts each one against the task, answered or not.
  const requests: { model: string; status: number | string; ms: number }[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    if (!String(input).endsWith('/chat/completions')) return realFetch(input, init);
    const started = performance.now();
    const model = String(JSON.parse(String(init?.body ?? '{}')).model ?? '?');
    try {
      const res = await realFetch(input, init);
      requests.push({ model, status: res.status, ms: Math.round(performance.now() - started) });
      return res;
    } catch (err) {
      requests.push({ model, status: (err as Error).name, ms: Math.round(performance.now() - started) });
      throw err;
    }
  };

  const hub = new AgentHub(logged, [...appTools(pc.shell), ...fileTools(pc.shell)]);
  const before = await route.usage();
  const finished = new Promise<AgentJob>((resolve) => hub.on('finished', resolve));
  const check = await hub.tryStart(REQUEST);
  if (check.job === null) throw new Error(`no job started: ${check.because}`);
  const job = await finished;
  globalThis.fetch = realFetch;
  const after = await route.usage();
  const seconds = Math.round((performance.now() - t0) / 1000);

  // What the team made, kept for looking at (a site can be opened in a browser).
  mkdirSync(join(OUT, 'files'), { recursive: true });
  const made = [...pc.tree.entries()].filter(([, text]) => typeof text === 'string');
  for (const [path, text] of made) {
    // The pretend computer's paths are whole Windows paths (C:\Users\me\Desktop\...): kept from the user's folder on.
    const file = join(OUT, 'files', path.replace(/^[A-Za-z]:\\Users\\[^\\]+\\/, '').replace(/\\/g, '/'));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text!);
  }

  const roster = log.flatMap((e) => e.calls.filter((c) => c.name === 'run_team').map((c) => c.args));
  const byWho = new Map<string, Entry[]>();
  for (const e of log) byWho.set(e.who, [...(byWho.get(e.who) ?? []), e]);
  const report = [
    `REQUEST: ${REQUEST}`,
    `STATUS: ${job.status} in ${seconds} s, ${log.length} model calls (${log.filter((e) => e.error).length} failed)`,
    `ASKS SPENT: ${(after?.tasks ?? 0) - (before?.tasks ?? 0)}, TALK-BACKS SPENT: ${(after?.voice ?? 0) - (before?.voice ?? 0)}`,
    `TEAM CALLS: ${roster.length}`,
    `ROUTE REQUESTS: ${requests.length} (${requests.filter((r) => r.status !== 200).length} not answered: ${requests.filter((r) => r.status !== 200).map((r) => `${r.model} ${r.status} after ${r.ms} ms`).join('; ') || 'none'})`,
    `FOLLOW-UPS LEFT AFTER: ${after?.follow_left}`,
    '',
    'WHO WORKED:',
    ...[...byWho.entries()].map(([who, entries]) => `- ${who}: ${entries.length} calls, models ${[...new Set(entries.map((e) => e.model ?? 'failed'))].join(', ')}, ${Math.round(entries.reduce((s, e) => s + e.ms, 0) / 1000)} s`),
    '',
    'STEPS:',
    ...job.steps.map((s) => `${s.status === 'done' ? '✓' : '✗'} ${s.label}${s.detail ? ` — ${s.detail}` : ''}`),
    '',
    `FILES: ${made.map(([path, text]) => `${path} (${text!.length} chars)`).join(', ') || 'none'}`,
    `OPENED: ${pc.opened.join(', ') || 'nothing'}`,
    '',
    `RESULT:\n${job.result}`,
    '',
    ...roster.map((r, i) => `RUN_TEAM ${i + 1}:\n${r}\n`),
  ].join('\n');
  writeFileSync(join(OUT, 'report.txt'), report);
  writeFileSync(join(OUT, 'calls.json'), JSON.stringify(log, null, 2));
  console.log(report);

  expect(job.status).toBe('done');
  expect(roster.length, 'the lead should have run a team').toBeGreaterThan(0);
}, 25 * 60_000);
