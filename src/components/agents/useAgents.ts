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

/** Each job has its own pastel, taken in turn: its tile, the tint of its track, its trail. (Lavender, mint, peach, sky, pink, butter.) */
export const PASTELS = ['#c7b8ff', '#a8e6c1', '#ffcfa8', '#a8d8ff', '#ffb8d2', '#ffe89a'] as const;
export const jobPastel = (jobId: number) => PASTELS[(jobId - 1) % PASTELS.length];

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
