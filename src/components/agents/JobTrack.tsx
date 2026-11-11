/**
 * One job, as a track: the tile with its live drawing, the job's name, the
 * line that says what it is doing now (or what came of it), and a trail of
 * the steps so far. The same track is used on Home and in the conversation;
 * the conversation adds the written log under it (AgentJobCard).
 *
 * Nothing here pretends to know how far along a job is: a few steps of
 * unknown length have no honest percentage. The trail shows what has been
 * done; the tile shows what is being done.
 */

import React from 'react';
import type { AgentHub, AgentJob, AgentStep } from '../../lib/agents/agent-hub';
import { ActivityIcon, jobActivity, type IconKind } from './ActivityIcon';
import { agentLine, jobTitle, STATUS_WORD, useJobTime } from './useAgents';

/** The trail keeps the latest steps; a long job's first ones scroll off its start. */
const TRAIL_MARKS = 11;

/** A step keeps the drawing of its work whether it went well or not (a failed one is red), so the trail shows what failed. */
export const stepMark = (step: AgentStep): IconKind => step.kind ?? 'failed';

/** What the job has done so far, one small mark per step, ending with what it is doing or how it ended. */
function Trail({ job }: { job: AgentJob }) {
  const running = job.status === 'running';
  const steps = job.steps.slice(-TRAIL_MARKS);
  const betweenSteps = running && job.steps.every((step) => step.status !== 'running');
  return (
    <ol className="laava-trail" aria-label="Steps so far">
      {steps.map((step) => (
        <li key={step.id} data-status={step.status} title={step.detail ? `${step.label}: ${step.detail}` : step.label}>
          <ActivityIcon kind={stepMark(step)} size={14} drawn={false} live={step.status === 'running'} />
          <span className="laava-visually-hidden">{step.label}</span>
        </li>
      ))}
      {betweenSteps && (
        <li data-status="running" title="Working out the next step">
          <ActivityIcon kind="think" size={14} drawn={false} live />
        </li>
      )}
      {!running && (
        <li data-status={job.status === 'failed' ? 'failed' : 'done'} title={STATUS_WORD[job.status]}>
          <ActivityIcon kind={jobActivity(job)} size={14} />
        </li>
      )}
    </ol>
  );
}

export interface JobTrackProps {
  hub: AgentHub;
  job: AgentJob;
  /** On Home a track is one fixed height (the result is cut to a line); in the conversation the result is shown whole. */
  compact?: boolean;
  /** Shown under the track, inside it (the conversation's links and log). */
  children?: React.ReactNode;
}

export const JobTrack: React.FC<JobTrackProps> = ({ hub, job, compact = false, children }) => {
  const time = useJobTime(job);
  const running = job.status === 'running';
  const line = agentLine(job);
  const activity = jobActivity(job);
  return (
    <article role="status" aria-label={`Agent: ${job.request}`} data-agent-status={job.status} data-activity={activity} className="laava-track">
      <div className="laava-track-tile" data-lit={running}>
        <ActivityIcon kind={activity} live={running} />
      </div>

      <div className="min-w-0">
        <div className="flex items-baseline gap-2">
          <p className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-5" title={job.request}>
            {jobTitle(job)}
          </p>
          <span className="shrink-0 text-[11px] tabular-nums text-[var(--laava-muted)]" aria-label={running ? `Running for ${time}` : `${STATUS_WORD[job.status]}, took ${time}`}>
            {running ? time : `${STATUS_WORD[job.status]} · ${time}`}
          </span>
        </div>
        <p
          key={line.key}
          title={compact ? line.text : undefined}
          className={`laava-track-line text-[12.5px] leading-[1.45] ${compact ? 'truncate' : 'select-text'} ${job.status === 'failed' ? 'text-[var(--laava-status-error)]' : running ? 'text-[var(--laava-muted)]' : 'text-[var(--laava-text)]'}`}
        >
          {line.text}
        </p>
        <Trail job={job} />
        {children}
      </div>

      {running ? (
        <button type="button" className="laava-track-stop mt-[7px]" onClick={() => hub.stop(job.id)} aria-label="Stop this job" title="Stop">
          <span className="size-[9px] rounded-[2px] bg-current" aria-hidden />
        </button>
      ) : (
        <span aria-hidden />
      )}
    </article>
  );
};
