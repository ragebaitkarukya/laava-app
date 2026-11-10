/**
 * One background job, in the conversation where it was asked for: its name,
 * a stamp saying where it stands, and a small paper bubble with what it is
 * doing now and, at the end, what it did. Jobs run unattended, so every step
 * is one click away, and Stop really stops it. Progress is indeterminate: a
 * few steps of unknown length have no honest percentage.
 */

import React, { useId, useState } from 'react';
import { AlertCircle, Check, LoaderCircle, Square } from 'lucide-react';
import type { AgentHub, AgentJob, AgentStep } from '../../lib/agents/agent-hub';
import { agentLine, jobTint, jobTitle, STATUS_WORD, useAgentJob, useJobTime } from './useAgents';

export function StatusGlyph({ status, className = 'size-4' }: { status: AgentJob['status'] | AgentStep['status']; className?: string }) {
  if (status === 'running') return <LoaderCircle className={`${className} laava-spin text-[var(--laava-status-working)]`} aria-hidden />;
  if (status === 'done') return <Check className={`${className} text-[var(--laava-status-working)]`} aria-hidden />;
  if (status === 'failed') return <AlertCircle className={`${className} text-[var(--laava-status-error)]`} aria-hidden />;
  return <Square className={`${className} scale-75 fill-current text-[var(--laava-muted)]`} aria-hidden />;
}

const STAMP: Record<AgentJob['status'], string> = {
  running: 'border-[var(--laava-text)] text-[var(--laava-text)]',
  done: 'border-[var(--laava-status-working)] text-[var(--laava-status-working)]',
  failed: 'border-[var(--laava-status-error)] text-[var(--laava-status-error)]',
  stopped: 'border-[var(--laava-muted)] text-[var(--laava-muted)]',
};

const link = 'text-[12px] text-[var(--laava-muted)] underline decoration-[var(--laava-border-strong)] underline-offset-2 transition-colors duration-150 hover:text-[var(--laava-text)]';

export const AgentJobCard: React.FC<{ hub: AgentHub; jobId: number }> = ({ hub, jobId }) => {
  const job = useAgentJob(hub, jobId);
  if (!job) return null;
  return <Card hub={hub} job={job} />;
};

function Card({ hub, job }: { hub: AgentHub; job: AgentJob }) {
  const [logOpen, setLogOpen] = useState(false);
  const logId = useId();
  const time = useJobTime(job);
  const running = job.status === 'running';
  const line = agentLine(job);
  const stepCount = `${job.steps.length} ${job.steps.length === 1 ? 'step' : 'steps'}`;

  return (
    <div role="status" aria-label={`Agent: ${job.request}`} data-agent-status={job.status} className="laava-enter">
      <div className="flex items-center gap-2">
        <span className="size-3 shrink-0 rounded-[4px]" style={{ background: jobTint(job.id) }} aria-hidden />
        <p className="min-w-0 truncate text-[13px] font-semibold">{jobTitle(job)}</p>
        <span className={`shrink-0 rounded-[5px] border px-1.5 py-px text-[9px] font-bold uppercase tracking-[0.08em] ${STAMP[job.status]}`}>{STATUS_WORD[job.status]}</span>
        <span className="shrink-0 text-[11px] tabular-nums text-[var(--laava-muted)]" aria-label={running ? `Running for ${time}` : `Took ${time}`}>
          {time}
        </span>
      </div>

      <div className="laava-paper relative mt-1.5 inline-block max-w-[88%] overflow-hidden rounded-[14px] px-3.5 py-2.5" style={{ background: jobTint(job.id) }}>
        <p key={line.key} className={`laava-enter text-[13px] leading-[1.45] ${running ? '' : 'select-text'} ${job.status === 'failed' ? 'text-[#b3261e]' : ''}`}>
          {line.text}
        </p>
        {running && (
          <span className="relative mt-2 block h-1 w-28 overflow-hidden rounded-full bg-black/10" aria-hidden>
            <span className="laava-indeterminate absolute inset-y-0 w-2/5 rounded-full bg-[#2f9e5b]" />
          </span>
        )}
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 pl-0.5">
        {running && (
          <button type="button" className={link} onClick={() => hub.stop(job.id)}>
            Stop
          </button>
        )}
        {(job.status === 'failed' || job.status === 'stopped') && (
          <button type="button" className={link} onClick={() => hub.retry(job.id)}>
            Try again
          </button>
        )}
        {job.steps.length > 0 && (
          <button type="button" className={link} aria-expanded={logOpen} aria-controls={logId} onClick={() => setLogOpen((open) => !open)}>
            {logOpen ? 'Hide what it did' : `What it did · ${stepCount}`}
          </button>
        )}
      </div>

      <div id={logId} className="laava-collapse" data-open={logOpen} inert={!logOpen}>
        <ol className="min-h-0 overflow-hidden" aria-label="What the agent did">
          {job.steps.map((step) => (
            <li key={step.id} className="laava-enter flex items-start gap-2 pt-1.5 text-[12px] leading-[1.45] first:pt-2">
              <span className="mt-[3px] shrink-0">
                <StatusGlyph status={step.status} className="size-3" />
              </span>
              <span className="min-w-0 flex-1 select-text">
                {step.label}
                {step.detail && <span className="block text-[var(--laava-status-error)]">{step.detail}</span>}
              </span>
              {step.endedAtMs !== null && <span className="shrink-0 tabular-nums text-[11px] text-[var(--laava-muted)]">{(step.endedAtMs / 1000).toFixed(1)} s</span>}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
