/**
 * One job, two ways. In the conversation it is a short thread (JobTrack): a
 * line with its tile, name and stamp; while it works, one bar in the job's
 * full colour saying what it is doing; when it ends, what came of it as a few
 * short messages, one after another, the way a person would report. On Home
 * it is a card in the job's colour (JobCard), one of the deck in JobCarousel.
 *
 * Nothing here pretends to know how far along a job is: a few steps of
 * unknown length have no honest percentage. The trail shows what has been
 * done; the tile shows what is being done.
 */

import React, { useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import type { AgentHub, AgentJob, AgentStep } from '../../lib/agents/agent-hub';
import { TypingDots } from '../chat/TypingDots';
import { isLongAnswer, LongAnswer } from '../chat/LongAnswer';
import { openInBrowser } from '../../lib/desktop-shell';
import { ActivityIcon, jobActivity, type IconKind } from './ActivityIcon';
import { agentLine, jobColour, jobTitle, JOB_COLOURS, reportMessages, STATUS_WORD, stillWorkingNote, useJobTime } from './useAgents';

gsap.registerPlugin(useGSAP);

/** How many dots fly out of the tile when a job is done, and how far. */
const SPARKS = 7;
const SPARK_REACH = 20;

/** The trail keeps the latest steps; a long job's first ones scroll off its start. */
const TRAIL_MARKS = 7;

/** A step keeps the drawing of its work whether it went well or not (a failed one is red), so the trail shows what failed. */
export const stepMark = (step: AgentStep): IconKind => step.kind ?? 'failed';

/** What the job has done so far, one small mark per step, ending with how it ended. (The pause between steps has no mark of its own: the tile shows it.) */
function Trail({ job }: { job: AgentJob }) {
  const running = job.status === 'running';
  const steps = job.steps.slice(-TRAIL_MARKS);
  return (
    <ol className="laava-trail" aria-label="Steps so far">
      {steps.map((step) => (
        <li key={step.id} data-status={step.status} title={step.detail ? `${step.label}: ${step.detail}` : step.label}>
          <ActivityIcon kind={stepMark(step)} size={13} drawn={false} live={step.status === 'running'} />
          <span className="laava-visually-hidden">{step.label}</span>
        </li>
      ))}
      {!running && (
        <li data-status={job.status === 'failed' ? 'failed' : 'done'} title={STATUS_WORD[job.status]}>
          <ActivityIcon kind={jobActivity(job)} size={13} />
        </li>
      )}
    </ol>
  );
}

/**
 * A job that finishes well gets one small moment: a few coloured dots fly out of its tile. It happens once per
 * job and is over in half a second (a job ending is rare enough to earn it; nothing else celebrates).
 */
function useDoneBurst(job: AgentJob) {
  const tileRef = useRef<HTMLDivElement>(null);
  const running = job.status === 'running';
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
        dot.style.background = JOB_COLOURS[i % JOB_COLOURS.length];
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
  return tileRef;
}

function StopButton({ hub, job }: { hub: AgentHub; job: AgentJob }) {
  return (
    <button type="button" className="laava-track-stop" onClick={() => hub.stop(job.id)} aria-label="Stop this job" title="Stop">
      <span className="size-[7px] rounded-[2px] bg-current" aria-hidden />
    </button>
  );
}

const jobProps = (job: AgentJob) => ({
  role: 'status',
  'aria-label': `Agent: ${job.request}`,
  'data-agent-status': job.status,
  'data-activity': jobActivity(job),
  style: { '--job': jobColour(job) } as React.CSSProperties,
});

export interface JobTrackProps {
  hub: AgentHub;
  job: AgentJob;
  /** Shown under the thread (the conversation's retry and log). */
  children?: React.ReactNode;
}

/** A job in the conversation. */
export const JobTrack: React.FC<JobTrackProps> = ({ hub, job, children }) => {
  const time = useJobTime(job);
  const running = job.status === 'running';
  const line = agentLine(job);
  const tileRef = useDoneBurst(job);
  // What it reports, then (as a person would add) what else is still in hand. Read once the job has ended; it cannot change after.
  // A research report, or any long result, is a card to copy (or open), not a wall of messages; anything else is a few short messages.
  const report = !running && !!job.result && (isLongAnswer(job.result) || (job.sources.length > 0 && /\n\s*(?:- |\||#)/.test(job.result)));
  const says = running ? [] : [...(report ? [] : reportMessages(job.result ?? '')), ...stillWorkingNote(job, hub.getSnapshot())];

  return (
    <article {...jobProps(job)} className="laava-track">
      <header className="flex items-center gap-2">
        <div ref={tileRef} className="laava-track-tile" data-lit={running}>
          <ActivityIcon kind={jobActivity(job)} live={running} size={16} />
        </div>
        <p className="min-w-0 truncate text-[13px] font-semibold" title={job.request}>
          {jobTitle(job)}
        </p>
        <span key={job.status} className="laava-stamp">
          {STATUS_WORD[job.status]}
        </span>
        <span className="shrink-0 text-[11px] tabular-nums text-[var(--laava-muted)]" aria-label={running ? `Running for ${time}` : `Took ${time}`}>
          {time}
        </span>
      </header>

      {running ? (
        <div className="laava-job-colour laava-track-now">
          <p key={line.key} className="laava-track-line min-w-0 flex-1 truncate text-[13px] font-medium" title={line.text}>
            {line.text}
          </p>
          <TypingDots />
          <StopButton hub={hub} job={job} />
        </div>
      ) : (
        <div className="flex flex-col items-start gap-1">
          {report && <LongAnswer text={job.result ?? ''} kind={job.sources.length ? 'report' : 'answer'} asked={jobTitle(job)} sources={job.sources} />}
          {says.map((text, i) => (
            <p key={i} className="laava-say select-text" style={{ '--i': i } as React.CSSProperties}>
              {text}
            </p>
          ))}
        </div>
      )}
      {running && job.asking && <AskCard hub={hub} job={job} />}
      {job.sources.length > 0 && <Sources sources={job.sources} reading={running} />}
      {children}
    </article>
  );
};

/** A job waiting for the user's OK: the question, and the two answers. */
export function AskCard({ hub, job }: { hub: AgentHub; job: AgentJob }) {
  if (!job.asking) return null;
  const [allow, refuse] = job.asking.options;
  return (
    <div className="laava-ask" role="alertdialog" aria-label="AskLaava needs your OK">
      <p className="text-[13.5px] font-medium leading-[1.4]">{job.asking.question}</p>
      <div className="flex gap-1.5">
        <button type="button" className="laava-ask-yes" onClick={() => hub.answer(job.id, true)}>
          {allow}
        </button>
        <button type="button" className="laava-ask-no" onClick={() => hub.answer(job.id, false)}>
          {refuse}
        </button>
      </div>
    </div>
  );
}

const site = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/** A site's own icon, asked of the site itself (no icon service learns what was read); its first letter if it has none. */
function SiteIcon({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  let icon = '';
  try {
    icon = `${new URL(url).origin}/favicon.ico`;
  } catch {
    /* not a web address: the letter */
  }
  return failed || !icon ? (
    <span className="laava-source-letter" aria-hidden>
      {site(url).charAt(0).toUpperCase()}
    </span>
  ) : (
    <img className="laava-source-icon" src={icon} alt="" aria-hidden referrerPolicy="no-referrer" onError={() => setFailed(true)} />
  );
}

/** The pages a job read (as it reads them, while it works), as chips that open them in the browser. */
function Sources({ sources, reading = false }: { sources: readonly { title: string; url: string }[]; reading?: boolean }) {
  return (
    <div className="laava-sources" aria-label="Sources">
      <p className="text-[11.5px] text-[var(--laava-muted)]">
        {reading ? 'Reading' : 'Read'} {sources.length} {sources.length === 1 ? 'site' : 'sites'}
        {reading && '…'}
      </p>
      <ul className="flex flex-wrap gap-1.5">
        {sources.map((source, i) => (
          <li key={source.url}>
            <button type="button" className="laava-source" title={source.title} onClick={() => void openInBrowser(source.url)}>
              {!reading && <span className="laava-source-n">{i + 1}</span>}
              <SiteIcon url={source.url} />
              {site(source.url)}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A job on Home: a card made like the notepad's. A head strip (its drawing, its state, the way to stop it),
 * then the sheet: the job's name large, what it is doing, and its trail. Only the card in front moves its
 * drawing and can be stopped.
 */
export const JobCard: React.FC<{ hub: AgentHub; job: AgentJob; front?: boolean }> = ({ hub, job, front = true }) => {
  const time = useJobTime(job);
  const running = job.status === 'running';
  const line = agentLine(job);
  const tileRef = useDoneBurst(job);
  return (
    <article {...jobProps(job)} className="laava-job-colour laava-card">
      <header className="laava-card-head">
        <div ref={tileRef} className="laava-track-tile" data-lit={running}>
          <ActivityIcon kind={jobActivity(job)} live={running && front} size={17} />
        </div>
        <span className="pointer-events-none absolute inset-x-12 flex items-center justify-center gap-1.5 text-[11px] font-medium tabular-nums" aria-label={running ? `Running for ${time}` : `${STATUS_WORD[job.status]}, took ${time}`}>
          <span key={job.status} className="laava-stamp">
            {STATUS_WORD[job.status]}
          </span>
          {time}
        </span>
        {running && front && <StopButton hub={hub} job={job} />}
      </header>
      <div className="flex min-h-0 flex-1 flex-col px-3.5 pb-2.5 pt-2.5">
        <p className="line-clamp-2 text-[17px] font-bold leading-[1.16] tracking-[-0.02em]" title={job.request}>
          {jobTitle(job)}
        </p>
        <p key={line.key} className="laava-track-line laava-card-line mt-1 line-clamp-2 text-[12px] font-medium leading-[1.38]" title={line.text}>
          {line.text}
        </p>
        <div className="mt-auto flex h-5 items-center justify-between gap-2">
          <Trail job={job} />
          {running && <TypingDots />}
        </div>
      </div>
    </article>
  );
};
