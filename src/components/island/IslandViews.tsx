/**
 * What the island shows besides the chat and the settings: Home (a greeting,
 * the jobs in hand as tracks, and a field to type in), and the notice when a
 * job finishes while the island is closed.
 */

import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, X } from 'lucide-react';
import type { AgentHub, AgentJob } from '../../lib/agents/agent-hub';
import { getTimePeriodInfo } from '../../lib/greetings';
import { ActivityIcon, jobActivity } from '../agents/ActivityIcon';
import { JobTrack } from '../agents/JobTrack';
import { jobTitle, useAgentJob, useAgentJobs } from '../agents/useAgents';

/** A job that ended this recently still has its track on Home, so its result can be read there. */
export const RECENT_MS = 60_000;
/** Home grows by one row per job up to this many; more than that scroll inside it. */
export const HOME_ROWS_MAX = 3;

const endedAt = (job: AgentJob) => job.startedAt + (job.durationMs ?? 0);

/** The jobs Home shows, in the order they were asked: every one that is running, and any that ended within the last minute. */
export function homeJobs(jobs: readonly AgentJob[], now: number): AgentJob[] {
  return jobs.filter((job) => job.status === 'running' || now - endedAt(job) < RECENT_MS);
}

/** The jobs for Home, kept current: a finished job leaves when its minute is up, without anything else having to change. */
export function useHomeJobs(hub: AgentHub): AgentJob[] {
  const jobs = useAgentJobs(hub);
  const [now, setNow] = useState(() => Date.now());
  const shown = homeJobs(jobs, now);
  const nextLeaves = Math.min(...shown.filter((job) => job.status !== 'running').map((job) => endedAt(job) + RECENT_MS));
  useEffect(() => {
    setNow(Date.now());
    if (!Number.isFinite(nextLeaves)) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, nextLeaves - Date.now()) + 50);
    return () => window.clearTimeout(timer);
  }, [jobs, nextLeaves]);
  return shown;
}

/** Home: say hello, show the jobs in hand, and let the user type straight away. Sending opens the chat with the message. */
export const IslandHome: React.FC<{ hub: AgentHub; userName: string; onAsk: (text: string) => void }> = ({ hub, userName, onAsk }) => {
  const [text, setText] = useState('');
  const jobs = useHomeJobs(hub);
  const running = jobs.filter((job) => job.status === 'running').length;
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
      {jobs.length > 0 && (
        <div className="mb-3 flex min-h-0 flex-col gap-2 overflow-y-auto" role="list" aria-label="Jobs">
          {jobs.map((job) => (
            <div key={job.id} role="listitem" className="shrink-0">
              <JobTrack hub={hub} job={job} compact />
            </div>
          ))}
        </div>
      )}
      <div className="laava-field mt-auto flex shrink-0 items-center gap-1 rounded-full p-1 pl-4">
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
    <div role="status" className="flex size-full items-center gap-3 py-3 pl-4 pr-2" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
      <span className={`shrink-0 ${failed ? 'text-[var(--laava-status-error)]' : ''}`}>
        <ActivityIcon kind={jobActivity(job)} size={26} />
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
