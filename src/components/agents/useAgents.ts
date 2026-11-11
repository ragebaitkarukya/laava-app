import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AgentHub, AgentJob } from '../../lib/agents/agent-hub';

/** Every job; re-renders on any change to any of them. */
export function useAgentJobs(hub: AgentHub): readonly AgentJob[] {
  return useSyncExternalStore(hub.subscribe, hub.getSnapshot);
}

/** One job; re-renders only when that job changes (the hub keeps untouched jobs identical). */
export function useAgentJob(hub: AgentHub, id: number): AgentJob | undefined {
  return useSyncExternalStore(hub.subscribe, () => hub.getJob(id));
}

/** A job's name: what the user asked, without the "hey laava", short enough for one line. */
export function jobTitle(job: AgentJob): string {
  const asked = job.request.replace(/^\s*(?:(?:hey|hi|ok|okay)\s*,?\s*)?(?:ask)?laava\s*[,:]?\s*/i, '').trim() || job.request.trim();
  const title = asked.charAt(0).toUpperCase() + asked.slice(1);
  return title.length > 52 ? `${title.slice(0, 51).trimEnd()}…` : title;
}

/** Each job has its own colour, taken in turn, used at full strength with dark ink on it. (Sun, pink, green, sky, peach, cream.) */
export const JOB_COLOURS = ['#ffd166', '#ff9db5', '#8fdba9', '#8fc7ff', '#ffab7a', '#f3e7cb'] as const;
/** A job's colour: its own while it works and when it ends well, red when it could not finish, grey when it was stopped. */
export const jobColour = (job: Pick<AgentJob, 'id' | 'status'>) =>
  job.status === 'failed' ? 'var(--laava-status-error)' : job.status === 'stopped' ? '#c9c9cf' : JOB_COLOURS[(job.id - 1) % JOB_COLOURS.length];

/** An agent's report as the short messages it is shown as: a line or a sentence each, three at most (the rest stay with the third). */
export function reportMessages(result: string): string[] {
  const parts = result
    .split(/\n+|(?<=[.!?])\s+(?=[A-Z\u201c"'(])/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length <= 3 ? parts : [...parts.slice(0, 2), parts.slice(2).join(' ')];
}

/** What a person would add after reporting: the other jobs that were still going when this one ended. Nothing when there were none. */
export function stillWorkingNote(job: AgentJob, jobs: readonly AgentJob[]): string[] {
  if (job.durationMs === null) return [];
  const ended = job.startedAt + job.durationMs;
  const others = jobs.filter((other) => other.id !== job.id && other.startedAt < ended && (other.durationMs === null || other.startedAt + other.durationMs > ended));
  if (others.length === 0) return [];
  return [others.length === 1 ? `Still working on \u201c${jobTitle(others[0])}\u201d.` : `Still working on ${others.length} other jobs.`];
}

/** A job's state in a word. */
export const STATUS_WORD: Record<AgentJob['status'], string> = { running: 'Working', done: 'Done', failed: "Couldn't finish", stopped: 'Stopped' };

/** What a job is doing right now, or what came of it; `key` changes when the wording does (so the line can fade in afresh). */
export function agentLine(job: AgentJob): { key: string; text: string } {
  if (job.status !== 'running') return { key: job.status, text: job.result ?? '' };
  const step = job.steps[job.steps.length - 1];
  if (!step) return { key: 'planning', text: 'Getting started…' };
  if (step.status === 'running') return { key: `step-${step.id}`, text: `${step.label}…` };
  // Between steps the agent is deciding what to do next.
  return { key: `after-${step.id}`, text: step.status === 'failed' ? "That didn't work. Trying to sort it out…" : `${step.label}. On to the next…` };
}

/** "3 s", "1 min 12 s": how long a job has run (ticking once a second) or took (measured). */
export function useJobTime(job: AgentJob): string {
  const running = job.status === 'running';
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  if (job.durationMs !== null) return job.durationMs < 10_000 ? `${(job.durationMs / 1000).toFixed(1)} s` : formatSeconds(Math.round(job.durationMs / 1000));
  return formatSeconds(Math.max(0, Math.round((now - job.startedAt) / 1000)));
}

function formatSeconds(total: number): string {
  return total < 60 ? `${total} s` : `${Math.floor(total / 60)} min ${total % 60} s`;
}
