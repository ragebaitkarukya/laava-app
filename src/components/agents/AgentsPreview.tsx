/**
 * A page for looking at the agents' drawings and tracks without running a
 * real agent: every drawing (still, live, at trail size), and three pretend
 * jobs that walk through the kinds of work on a pretend computer. Browser
 * preview only (`/?phase=agents`); the tests use it to check that a job's
 * drawing follows the tool that is running.
 */

import React, { useEffect, useState } from 'react';
import { AgentHub } from '../../lib/agents/agent-hub';
import type { CompleteTurn, ModelTurn } from '../../lib/agents/agent-model';
import type { ActivityKind, AgentTool } from '../../lib/agents/tools';
import { ActivityIcon, type IconKind } from './ActivityIcon';
import { AgentJobCard } from './AgentJobCard';
import { JobCarousel } from './JobCarousel';
import { useAgentJobs } from './useAgents';

const KINDS: readonly ActivityKind[] = ['app', 'close', 'search', 'look', 'read', 'write', 'folder', 'move', 'copy', 'bin', 'open', 'web', 'video', 'music', 'mail'];
const STATES: readonly IconKind[] = ['think', 'done', 'failed', 'stopped'];

const WORDS: Record<ActivityKind, [doing: string, did: string]> = {
  app: ['Opening Notepad', 'Opened Notepad'],
  close: ['Closing Spotify', 'Closed Spotify'],
  search: ['Searching for “invoice”', 'Found 4 matches for “invoice”'],
  look: ['Looking in Downloads', 'Looked in Downloads: 23 items'],
  read: ['Reading Desktop/notes.txt', 'Read Desktop/notes.txt'],
  write: ['Writing Desktop/ideas.txt', 'Created Desktop/ideas.txt'],
  folder: ['Creating the folder Desktop/Invoices', 'Created the folder Desktop/Invoices'],
  move: ['Moving invoice-march.pdf', 'Moved invoice-march.pdf to Desktop/Invoices'],
  copy: ['Copying report.docx', 'Copied report.docx to Documents'],
  bin: ['Moving old-notes.txt to the Recycle Bin', 'Moved old-notes.txt to the Recycle Bin'],
  open: ['Opening Desktop/ideas.txt', 'Opened Desktop/ideas.txt'],
  web: ['Opening wikipedia.org in Chrome', 'Opened wikipedia.org in Chrome'],
  video: ['Opening the video in Chrome', 'Opened youtube.com/watch in Chrome'],
  music: ['Finding “apocalypse” on Spotify', 'Playing “Apocalypse” by Cigarettes After Sex on Spotify'],
  mail: ['Writing the email', 'Wrote the email'],
};

/** Each pretend step takes this long, so every drawing can be seen at work. */
export const PREVIEW_STEP_MS = 1500;
/** The pretend model takes this long to choose the next step. */
const PREVIEW_THINK_MS = 500;

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), reject(new Error('aborted'))), { once: true });
  });

const pretendTools: AgentTool[] = KINDS.map((kind) => ({
  name: kind,
  app: 'Preview',
  kind,
  description: kind,
  parameters: { type: 'object', properties: {}, required: [] },
  describe: () => WORDS[kind][0],
  async run(args: Record<string, unknown>, { signal }) {
    await wait(PREVIEW_STEP_MS, signal);
    if (args.fail) throw new Error('Windows denied access (it may be open in another app).');
    return { summary: WORDS[kind][1], data: {} };
  },
}));

/** What each pretend job does, by its request. */
export const PREVIEW_JOBS: Record<string, { steps: (ActivityKind | `${ActivityKind}!`)[]; result: string }> = {
  'Put the invoices in my downloads into a new folder': { steps: ['search', 'look', 'folder', 'move', 'open'], result: 'Moved 4 invoices into a new folder.\nIt is Desktop/Invoices, and I left it open for you.' },
  'Write down three ideas and play apocalypse': { steps: ['write', 'music'], result: 'Saved three ideas to Desktop/ideas.txt.\n“Apocalypse” by Cigarettes After Sex is playing on Spotify.' },
  'Delete old-notes.txt and close notepad': { steps: ['bin', 'close!'], result: 'Notepad is still open: it is asking about unsaved work.\nold-notes.txt is in the Recycle Bin.' },
};

/** A model that walks a job through its steps, one tool call per turn. */
const pretendModel: CompleteTurn = async (messages, _tools, signal) => {
  await wait(PREVIEW_THINK_MS, signal);
  const request = String([...messages].reverse().find((m) => m.role === 'user')?.content ?? '');
  const plan = PREVIEW_JOBS[request] ?? { steps: [], result: 'Done.' };
  const done = messages.filter((m) => m.role === 'tool').length;
  const step = plan.steps[done];
  const turn = (message: ModelTurn['message'], text: string, calls: ModelTurn['calls']): ModelTurn => ({ message, text, calls, model: 'preview', ms: PREVIEW_THINK_MS });
  if (!step) return turn({ role: 'assistant', content: plan.result }, plan.result, []);
  const name = step.replace('!', '');
  const args = step.endsWith('!') ? { fail: true } : {};
  const call = { id: `call-${done}`, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } };
  return turn({ role: 'assistant', content: null, tool_calls: [call] }, '', [{ id: call.id, name, args }]);
};

function Sheet({ title, kinds, lit }: { title: string; kinds: readonly IconKind[]; lit: boolean }) {
  return (
    <section>
      <h2 className="mb-2 text-[12px] text-[var(--laava-muted)]">{title}</h2>
      <div className="flex flex-wrap gap-3">
        {kinds.map((kind) => (
          <figure key={kind} className="flex w-[52px] flex-col items-center gap-1.5" data-drawing={kind}>
            <div className="laava-track-tile" data-lit={lit} style={{ width: 40, height: 40, borderRadius: 13 }}>
              <ActivityIcon kind={kind} live={lit} />
            </div>
            <figcaption className="text-[10px] text-[var(--laava-muted)]">{kind}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

export const AgentsPreview: React.FC = () => {
  const [hub] = useState(() => new AgentHub(pretendModel, pretendTools));
  const jobs = useAgentJobs(hub);
  const [round, setRound] = useState(0);
  useEffect(() => {
    // One after another, a moment apart, as a user would ask.
    const timers = Object.keys(PREVIEW_JOBS).map((request, i) => window.setTimeout(() => hub.start(request), 300 + i * 700));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [hub, round]);

  return (
    <main className="laava-surface min-h-screen bg-black p-8">
      <div className="mx-auto flex max-w-[1080px] flex-col gap-8">
        <div className="flex items-center gap-4">
          <h1 className="text-[17px] font-semibold tracking-tight">Agents: drawings and tracks</h1>
          <button type="button" className="laava-field rounded-full px-3 py-1 text-[12px] font-medium" onClick={() => setRound((n) => n + 1)}>
            Run the jobs again
          </button>
        </div>
        <Sheet title="At work (the tile is lit, the drawing moves)" kinds={KINDS} lit />
        <Sheet title="Between steps, and how a job ends" kinds={STATES} lit={false} />
        <Sheet title="The same drawings, still" kinds={KINDS} lit={false} />
        <div className="grid grid-cols-[620px_1fr] gap-8">
          <section className="flex flex-col gap-2" aria-label="Home tracks">
            <h2 className="text-[12px] text-[var(--laava-muted)]">On Home (620 px wide)</h2>
            <div className="flex h-[310px] w-[620px] overflow-hidden rounded-[26px] bg-black pb-3">
              <JobCarousel hub={hub} jobs={jobs.slice(-3)} />
            </div>
          </section>
          <section className="flex flex-col gap-2" aria-label="Chat tracks">
            <h2 className="text-[12px] text-[var(--laava-muted)]">In the conversation</h2>
            <div className="flex w-[400px] flex-col gap-3">
              {jobs.slice(-3).map((job) => (
                <AgentJobCard key={job.id} hub={hub} jobId={job.id} />
              ))}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
};

export default AgentsPreview;
