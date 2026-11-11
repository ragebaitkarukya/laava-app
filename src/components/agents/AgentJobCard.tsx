/**
 * One background job, in the conversation where it was asked for: its track
 * (see JobTrack) and, under it, the way to stop it or run it again and the
 * written log of every step. Jobs run unattended, so each step is one click
 * away, and Stop really stops it.
 */

import React, { useId, useState } from 'react';
import type { AgentHub, AgentJob } from '../../lib/agents/agent-hub';
import { ActivityIcon } from './ActivityIcon';
import { JobTrack, stepMark } from './JobTrack';
import { useAgentJob } from './useAgents';

const link = 'text-[11.5px] text-[var(--laava-muted)] underline decoration-[var(--laava-border-strong)] underline-offset-2 transition-colors duration-150 hover:text-[var(--laava-text)]';

export const AgentJobCard: React.FC<{ hub: AgentHub; jobId: number }> = ({ hub, jobId }) => {
  const job = useAgentJob(hub, jobId);
  if (!job) return null;
  return <Card hub={hub} job={job} />;
};

function Card({ hub, job }: { hub: AgentHub; job: AgentJob }) {
  const [logOpen, setLogOpen] = useState(false);
  const logId = useId();
  const stepCount = `${job.steps.length} ${job.steps.length === 1 ? 'step' : 'steps'}`;
  const canRetry = job.status === 'failed' || job.status === 'stopped';

  return (
    <JobTrack hub={hub} job={job}>
      {(canRetry || job.steps.length > 0) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          {canRetry && (
            <button type="button" className="laava-track-button" onClick={() => hub.retry(job.id)}>
              Try again
            </button>
          )}
          {job.steps.length > 0 && (
            <button type="button" className={link} aria-expanded={logOpen} aria-controls={logId} onClick={() => setLogOpen((open) => !open)}>
              {logOpen ? 'Hide what it did' : `What it did · ${stepCount}`}
            </button>
          )}
        </div>
      )}

      <div id={logId} className="laava-collapse" data-open={logOpen} inert={!logOpen}>
        <ol className="min-h-0 overflow-hidden" aria-label="What the agent did">
          {job.steps.map((step) => (
            <li key={step.id} className="laava-enter flex items-start gap-2 pt-1.5 text-[12px] leading-[1.45] first:pt-2">
              <span className={`mt-[2px] shrink-0 ${step.status === 'failed' ? 'text-[var(--laava-status-error)]' : 'text-[var(--laava-muted)]'}`}>
                <ActivityIcon kind={stepMark(step)} size={14} drawn={false} live={step.status === 'running'} />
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
    </JobTrack>
  );
}
