/**
 * What the island shows besides the chat and the settings: Home (a greeting,
 * the job in hand as a paper card with its steps, and a field to type in),
 * the other running jobs as notes beside the island, and the notice when a
 * job finishes.
 */

import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, Square, X } from 'lucide-react';
import type { AgentHub, AgentJob } from '../../lib/agents/agent-hub';
import { getTimePeriodInfo } from '../../lib/greetings';
import { StatusGlyph } from '../agents/AgentJobCard';
import { jobTint, jobTitle, STATUS_WORD, useAgentJob, useAgentJobs } from '../agents/useAgents';

/** A job that ended this recently still has its card on Home, so its result can be read there. */
const RECENT_MS = 60_000;

/** The job Home shows: the one the user picked, else the newest one running, else one that has only just ended. */
export function homeJob(jobs: readonly AgentJob[], pickedId: number | null): AgentJob | null {
  const picked = jobs.find((job) => job.id === pickedId && job.status === 'running');
  if (picked) return picked;
  const running = jobs.filter((job) => job.status === 'running');
  if (running.length) return running[running.length - 1];
  const last = jobs[jobs.length - 1];
  return last && Date.now() - (last.startedAt + (last.durationMs ?? 0)) < RECENT_MS ? last : null;
}

function StepMark({ status }: { status: 'running' | 'done' | 'failed' }) {
  if (status === 'done') return <Check className="size-3.5" aria-hidden />;
  if (status === 'failed') return <X className="size-3.5 text-[#b3261e]" aria-hidden />;
  return <span className="laava-dots-wait" aria-hidden />;
}

/** One job on paper: its name, each step as it happens, and a way to stop it. */
function JobPaper({ hub, job }: { hub: AgentHub; job: AgentJob }) {
  const running = job.status === 'running';
  const steps = job.steps;
  return (
    <article className="laava-paper laava-enter flex h-[208px] flex-col overflow-hidden rounded-[14px]" style={{ background: jobTint(job.id) }} aria-label={`Job: ${jobTitle(job)}`}>
      <header className="flex h-8 shrink-0 items-center gap-2 border-b border-black/10 px-3 text-[11px]">
        <span className="min-w-0 flex-1 truncate font-medium">{jobTitle(job)}</span>
        <span className={running ? 'font-semibold text-[#1c7a45]' : 'font-semibold'}>{STATUS_WORD[job.status]}</span>
      </header>
      <ol className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3.5 py-3 text-[13px] leading-[1.4]">
        {steps.length === 0 && (
          <li className="flex items-center gap-2 opacity-70">
            <StepMark status="running" /> Working out the steps
          </li>
        )}
        {steps.map((step) => (
          <li key={step.id} className="laava-enter flex items-start gap-2">
            <span className="mt-[3px] flex w-3.5 shrink-0 justify-center">
              <StepMark status={step.status} />
            </span>
            <span className={step.status === 'done' ? 'opacity-70' : ''}>
              {step.label}
              {step.detail && <span className="block text-[12px] text-[#b3261e]">{step.detail}</span>}
            </span>
          </li>
        ))}
        {!running && job.result && <li className="pt-1 font-medium">{job.result}</li>}
      </ol>
      <footer className="flex h-9 shrink-0 items-center gap-3 border-t border-black/10 px-3">
        <span className="relative h-1 flex-1 overflow-hidden rounded-full bg-black/10">{running && <span className="laava-indeterminate absolute inset-y-0 w-2/5 rounded-full bg-[#2f9e5b]" />}</span>
        <span className="text-[11px] tabular-nums opacity-70">
          {steps.filter((s) => s.status === 'done').length} done
        </span>
        {running && (
          <button type="button" onClick={() => hub.stop(job.id)} aria-label="Stop this job" title="Stop" className="flex size-6 items-center justify-center rounded-full border border-black/25 transition-transform duration-150 active:scale-90">
            <Square className="size-2.5 fill-current" />
          </button>
        )}
      </footer>
    </article>
  );
}

/** Home: say hello, show the job in hand, and let the user type straight away. Sending opens the chat with the message. */
export const IslandHome: React.FC<{ hub: AgentHub; userName: string; pickedJob: number | null; onAsk: (text: string) => void }> = ({ hub, userName, pickedJob, onAsk }) => {
  const [text, setText] = useState('');
  const jobs = useAgentJobs(hub);
  const running = jobs.filter((job) => job.status === 'running').length;
  const job = homeJob(jobs, pickedJob);
  // "Good evening, Manas", or just "Good evening" before AskLaava knows a name.
  const greeting = userName.trim() ? getTimePeriodInfo(userName).timeGreeting : getTimePeriodInfo('you').timeGreeting.replace(', you', '');
  const send = () => {
    if (!text.trim()) return;
    onAsk(text.trim());
    setText('');
  };
  return (
    <div className="flex size-full flex-col px-5 pb-4">
      <div className="pb-3 text-center">
        <p className="text-[17px] font-semibold tracking-tight">{/[?!.]$/.test(greeting) ? greeting : `${greeting}.`}</p>
        <p className="mt-0.5 text-[12px] text-[var(--laava-muted)]">{running === 0 ? 'Tell me what you need.' : running === 1 ? '1 job running' : `${running} jobs running`}</p>
      </div>
      {job && (
        <div className="mb-3">
          <JobPaper hub={hub} job={job} />
        </div>
      )}
      <div className="laava-field mt-auto flex items-center gap-1 rounded-full p-1 pl-4">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && send()}
          aria-label="Ask AskLaava"
          placeholder="AskLaava…"
          className="h-8 min-w-0 flex-1 bg-transparent text-[14px] text-[var(--laava-text)] outline-none placeholder:text-[var(--laava-muted)]"
        />
        <button type="button" onClick={send} disabled={!text.trim()} aria-label="Send" className="laava-send flex size-8 shrink-0 items-center justify-center rounded-full">
          <ArrowUp className="size-4" />
        </button>
      </div>
    </div>
  );
};

/** Where the notes sit, relative to the island's top centre: beside it, alternating left and right, slightly askew. */
const NOTE_SPOTS = [
  { x: -410, y: 86, turn: -3 },
  { x: 278, y: 104, turn: 4 },
  { x: -398, y: 196, turn: 2 },
  { x: 286, y: 214, turn: -2 },
];

/** The other running jobs, as small notes beside the island. Picking one puts it on Home's card. */
export const IslandJobNotes: React.FC<{ hub: AgentHub; pickedJob: number | null; onPick: (id: number) => void }> = ({ hub, pickedJob, onPick }) => {
  const jobs = useAgentJobs(hub);
  const shown = homeJob(jobs, pickedJob);
  const others = jobs.filter((job) => job.status === 'running' && job.id !== shown?.id).slice(-NOTE_SPOTS.length);
  return (
    <>
      {others.map((job, i) => (
        <button
          key={job.id}
          type="button"
          onClick={() => onPick(job.id)}
          aria-label={`Show the job: ${jobTitle(job)}`}
          className="laava-surface laava-paper laava-enter pointer-events-auto absolute w-[132px] rounded-[10px] px-3 py-2.5 text-left shadow-[0_10px_30px_rgb(0_0_0/35%)] transition-transform duration-200 ease-[var(--laava-ease-out)] hover:scale-[1.04] active:scale-[0.98]"
          style={{ left: NOTE_SPOTS[i].x, top: NOTE_SPOTS[i].y, rotate: `${NOTE_SPOTS[i].turn}deg`, background: jobTint(job.id) }}
        >
          <span className="block text-[12px] font-semibold text-[#1c7a45]">Working</span>
          <span className="mt-0.5 line-clamp-2 block text-[12px] font-medium leading-[1.3]">{jobTitle(job)}</span>
          <span className="mt-1 block text-[10px] opacity-60">{job.steps.filter((s) => s.status === 'done').length} done</span>
        </button>
      ))}
    </>
  );
};

const NOTICE_MS = 7000;

/**
 * What an agent just finished. It shows for a few seconds (longer while the
 * pointer is on it), then the island goes back to what it was. A click opens
 * the conversation; it never opens anything by itself.
 */
export const IslandNotice: React.FC<{ hub: AgentHub; jobId: number; onOpen: () => void; onGone: () => void }> = ({ hub, jobId, onOpen, onGone }) => {
  const job = useAgentJob(hub, jobId);
  const [held, setHeld] = useState(false);
  const gone = useRef(onGone);
  gone.current = onGone;
  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(() => gone.current(), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [held, jobId]);

  if (!job) return null;
  const failed = job.status === 'failed';
  return (
    <div role="status" className="flex size-full items-start gap-2.5 py-3.5 pl-4 pr-2" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
      <span className="mt-0.5 shrink-0">
        <StatusGlyph status={job.status} />
      </span>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 rounded-md text-left" aria-label={`${failed ? "Agent couldn't finish" : 'Agent finished'}: ${job.result ?? job.request}. Open AskLaava.`}>
        <span className="block truncate text-[12px] text-[var(--laava-muted)]">
          {failed ? "Couldn't finish" : 'Done'} · {jobTitle(job)}
        </span>
        <span className={`mt-0.5 line-clamp-2 block text-[13px] font-medium leading-[1.4] ${failed ? 'text-[var(--laava-status-error)]' : ''}`}>{job.result}</span>
      </button>
      <button
        type="button"
        onClick={onGone}
        aria-label="Dismiss"
        title="Dismiss"
        className="flex size-7 shrink-0 items-center justify-center rounded-full text-[var(--laava-muted)] transition-colors duration-150 hover:bg-[var(--laava-panel-raised)] hover:text-[var(--laava-text)]"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
};
