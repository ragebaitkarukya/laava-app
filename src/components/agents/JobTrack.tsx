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

import React, { useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import type { AgentHub, AgentJob, AgentStep } from '../../lib/agents/agent-hub';
import { ActivityIcon, jobActivity, type IconKind } from './ActivityIcon';
import { agentLine, jobPastel, jobTitle, PASTELS, STATUS_WORD, useJobTime } from './useAgents';

gsap.registerPlugin(useGSAP);

/** How many dots fly out of the tile when a job is done, and how far. */
const SPARKS = 7;
const SPARK_REACH = 20;

/** The trail keeps the latest steps; a long job's first ones scroll off its start. */
const TRAIL_MARKS = 7;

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
          <ActivityIcon kind={stepMark(step)} size={12} drawn={false} live={step.status === 'running'} />
          <span className="laava-visually-hidden">{step.label}</span>
        </li>
      ))}
      {betweenSteps && (
        <li data-status="running" title="Working out the next step">
          <ActivityIcon kind="think" size={12} drawn={false} live />
        </li>
      )}
      {!running && (
        <li data-status={job.status === 'failed' ? 'failed' : 'done'} title={STATUS_WORD[job.status]}>
          <ActivityIcon kind={jobActivity(job)} size={12} />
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

  // A job that finishes well gets one small moment: a few pastel dots fly out of its tile. It happens once per
  // job and is over in half a second (a job ending is rare enough to earn it; nothing else in the track celebrates).
  const tileRef = useRef<HTMLDivElement>(null);
  const wasRunning = useRef(running);
  useGSAP(
    () => {
      const justDone = wasRunning.current && job.status === 'done';
      wasRunning.current = running;
      const tile = tileRef.current;
      if (!justDone || !tile) return;
      tile.dataset.celebrated = 'true';
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const dots = Array.from({ length: SPARKS }, (_, i) => {
        const dot = document.createElement('span');
        dot.className = 'laava-spark';
        dot.style.background = PASTELS[i % PASTELS.length];
        tile.appendChild(dot);
        return dot;
      });
      const angle = (i: number) => (i / SPARKS) * Math.PI * 2 - Math.PI / 2;
      gsap.fromTo(
        dots,
        { x: 0, y: 0, scale: 0.4, opacity: 1 },
        { x: (i) => Math.cos(angle(i)) * SPARK_REACH, y: (i) => Math.sin(angle(i)) * SPARK_REACH, scale: 1, opacity: 0, duration: 0.5, ease: 'power2.out', stagger: 0.012, onComplete: () => dots.forEach((dot) => dot.remove()) }
      );
    },
    { dependencies: [job.status], scope: tileRef }
  );

  return (
    <article role="status" aria-label={`Agent: ${job.request}`} data-agent-status={job.status} data-activity={activity} className="laava-track" style={{ '--job': jobPastel(job.id) } as React.CSSProperties}>
      <div ref={tileRef} className="laava-track-tile" data-lit={running}>
        <ActivityIcon kind={activity} live={running} size={19} />
      </div>

      <div className="min-w-0">
        <div className="flex items-baseline gap-2">
          <p className="min-w-0 flex-1 truncate text-[12.5px] font-semibold leading-[17px]" title={job.request}>
            {jobTitle(job)}
          </p>
          <span className="shrink-0 text-[10.5px] tabular-nums text-[var(--laava-muted)]" aria-label={running ? `Running for ${time}` : `${STATUS_WORD[job.status]}, took ${time}`}>
            {running ? time : `${STATUS_WORD[job.status]} · ${time}`}
          </span>
        </div>
        <div className={`flex gap-2 ${compact ? 'items-center' : 'items-start'}`}>
          <p
            key={line.key}
            title={compact ? line.text : undefined}
            className={`laava-track-line min-w-0 flex-1 text-[11.5px] leading-[1.4] ${compact ? 'truncate' : 'select-text'} ${job.status === 'failed' ? 'text-[var(--laava-status-error)]' : running ? 'text-[var(--laava-muted)]' : 'text-[var(--laava-text)]'}`}
          >
            {line.text}
          </p>
          <Trail job={job} />
        </div>
        {children}
      </div>

      {running ? (
        <button type="button" className="laava-track-stop" onClick={() => hub.stop(job.id)} aria-label="Stop this job" title="Stop">
          <span className="size-[7px] rounded-[2px] bg-current" aria-hidden />
        </button>
      ) : (
        <span aria-hidden />
      )}
    </article>
  );
};
