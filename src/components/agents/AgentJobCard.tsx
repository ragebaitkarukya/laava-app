/**
 * One background agent, in the conversation where it was asked for (right
 * under the user's message, so the card does not repeat the request). It
 * keeps the same shape from start to finish: which apps the agent is working
 * in, then what it is doing and finally what it did. Several agents stay
 * readable that way. Agents run unattended, so
 * the full log of what it did is one click away, and Stop really stops it.
 * Progress is indeterminate: a few steps of unknown length have no honest
 * percentage.
 */

import React, { useId, useState } from 'react';
import { AlertCircle, Check, ChevronDown, LoaderCircle, RotateCcw, Square } from 'lucide-react';
import type { AgentHub, AgentJob, AgentStep } from '../../lib/agents/agent-hub';
import { actionButton } from '../chat/jobCardStyles';
import { agentLine, useAgentJob, useJobTime } from './useAgents';

const TONE: Record<AgentJob['status'], string> = {
  running: 'text-[var(--laava-status-working)]',
  done: 'text-[var(--laava-text)]',
  failed: 'text-[var(--laava-status-error)]',
  stopped: 'text-[var(--laava-muted)]',
};

export function StatusGlyph({ status, className = 'size-4' }: { status: AgentJob['status'] | AgentStep['status']; className?: string }) {
  if (status === 'running') return <LoaderCircle className={`${className} laava-spin text-[var(--laava-status-working)]`} aria-hidden />;
  if (status === 'done') return <Check className={`${className} text-[var(--laava-status-working)]`} aria-hidden />;
  if (status === 'failed') return <AlertCircle className={`${className} text-[var(--laava-status-error)]`} aria-hidden />;
  return <Square className={`${className} scale-75 fill-current text-[var(--laava-muted)]`} aria-hidden />;
}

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
    <div
      role="status"
      aria-label={`Agent: ${job.request}`}
      data-agent-status={job.status}
      className="laava-enter relative overflow-hidden rounded-[var(--laava-radius-card)] border border-[var(--laava-border)] bg-[var(--laava-panel-raised)] px-3.5 py-3"
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 shrink-0">
          <StatusGlyph status={job.status} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium">Agent{job.apps.length > 0 && <span className="text-[var(--laava-muted)]"> · {job.apps.join(', ')}</span>}</p>
          <p key={line.key} className={`laava-enter mt-0.5 text-[12px] leading-[1.45] ${TONE[job.status]} ${running ? 'truncate' : 'line-clamp-4 select-text'}`}>
            {line.text}
          </p>
        </div>
        <span className="mt-0.5 shrink-0 text-[11px] tabular-nums text-[var(--laava-muted)]" aria-label={running ? `Running for ${time}` : `Took ${time}`}>
          {time}
        </span>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-2 pl-[26px]">
        {running && (
          <button type="button" className={actionButton} onClick={() => hub.stop(job.id)}>
            <Square className="size-3 fill-current" /> Stop
          </button>
        )}
        {(job.status === 'failed' || job.status === 'stopped') && (
          <button type="button" className={actionButton} onClick={() => hub.retry(job.id)}>
            <RotateCcw className="size-3.5" /> Try again
          </button>
        )}
        <button
          type="button"
          className={`${actionButton} border-transparent pl-2 text-[var(--laava-muted)] hover:text-[var(--laava-text)]`}
          aria-expanded={logOpen}
          aria-controls={logId}
          disabled={job.steps.length === 0}
          onClick={() => setLogOpen((open) => !open)}
        >
          <ChevronDown className={`size-3.5 transition-transform duration-200 ease-[var(--laava-ease-out)] ${logOpen ? 'rotate-180' : ''}`} />
          {job.steps.length === 0 ? 'No steps yet' : logOpen ? 'Hide what it did' : `What it did · ${stepCount}`}
        </button>
      </div>

      <div id={logId} className="laava-collapse" data-open={logOpen} inert={!logOpen}>
        <ol className="min-h-0 overflow-hidden pl-[26px]" aria-label="What the agent did">
          {job.steps.map((step) => (
            <li key={step.id} className="laava-enter flex items-start gap-2 pt-2 text-[12px] leading-[1.45] first:pt-3">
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

      {running && (
        <div className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden bg-[var(--laava-border)]" aria-hidden>
          <div className="laava-indeterminate h-full w-2/5 bg-[var(--laava-status-working)]" />
        </div>
      )}
    </div>
  );
}
