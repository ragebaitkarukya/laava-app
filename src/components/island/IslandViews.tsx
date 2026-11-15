/**
 * What the island shows besides the chat and the settings: Home (a greeting
 * and the jobs in hand as a deck of cards), and the notice when a job finishes
 * while the island is closed.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Rotate3d, X } from 'lucide-react';
import { playSound } from '../../lib/sounds';
import type { AgentHub, AgentJob } from '../../lib/agents/agent-hub';
import { getTimePeriodInfo } from '../../lib/greetings';
import { ActivityIcon, jobActivity } from '../agents/ActivityIcon';
import { JobCarousel } from '../agents/JobCarousel';
import { installUpdate, useUpdateState } from '../../lib/updates';
import { refreshApps, useConnectedApps } from '../../lib/connected-apps';
import { AppLogo } from './IntegrationsPage';
import { Plus } from 'lucide-react';
import { jobTitle, useAgentJob, useAgentJobs } from '../agents/useAgents';

/** A job that ended this recently still has its card on Home, so its result can be read there. */
export const RECENT_MS = 60_000;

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

/** Home: say hello and show the jobs in hand. Asking is done in the chat (one click on the tab beside Home). */
/**
 * Home's way to Integrations (as on HeyClicky's Home): the logos of a couple of connected apps, or Gmail's when
 * none is connected yet, and a plus.
 */
function IntegrationsPill({ onOpen }: { onOpen: () => void }) {
  const { apps, accounts, loaded } = useConnectedApps();
  useEffect(() => {
    if (!loaded) void refreshApps();
  }, [loaded]);
  const shown = [...new Set(accounts.map((a) => a.app))]
    .map((slug) => apps.find((app) => app.slug === slug))
    .filter((app): app is NonNullable<typeof app> => !!app)
    .slice(0, 2);
  const logos = shown.length ? shown : [{ name: 'Gmail', logo: '/integrations/gmail.svg' }];
  return (
    <button type="button" className="laava-home-apps" onClick={onOpen} aria-label="Connect apps" title={shown.length ? 'Connected apps' : 'Connect Gmail, Slack, Notion and more'}>
      {logos.map((app) => (
        <AppLogo key={app.name} app={app} size={20} />
      ))}
      <Plus className="size-3.5" aria-hidden />
    </button>
  );
}

export const IslandHome: React.FC<{ hub: AgentHub; userName: string; onIntegrations?: () => void }> = ({ hub, userName, onIntegrations }) => {
  const jobs = useHomeJobs(hub);
  const update = useUpdateState();
  const running = jobs.filter((job) => job.status === 'running').length;
  // "Good evening, Manas", or just "Good evening" before AskLaava knows a name.
  const greeting = userName.trim() ? getTimePeriodInfo(userName).timeGreeting : getTimePeriodInfo('you').timeGreeting.replace(', you', '');
  return (
    <div className="relative flex size-full flex-col pb-3">
      {onIntegrations && <IntegrationsPill onOpen={onIntegrations} />}
      <div className="text-center">
        <p className="text-[19px] font-bold tracking-[-0.02em]">{/[?!.]$/.test(greeting) ? greeting : `${greeting}.`}</p>
        <p className="mt-0.5 text-[12.5px] text-[var(--laava-muted)]">{running === 0 ? 'Ask me anything in the chat.' : running === 1 ? '1 job running' : `${running} jobs running`}</p>
        {(update.status === 'ready' || update.status === 'installing') && (
          <button type="button" className="laava-update-chip" disabled={update.status === 'installing'} onClick={() => void installUpdate()}>
            {update.status === 'installing' ? `Updating to ${update.version}…` : `Update to ${update.version}`}
          </button>
        )}
      </div>
      {jobs.length > 0 && <JobCarousel hub={hub} jobs={jobs} />}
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
  const waiting = job?.status === 'running' && !!job.asking;
  useEffect(() => {
    if (held || waiting) return; // a question stays until it is answered
    const timer = window.setTimeout(() => gone.current(), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [held, jobId, waiting]);

  if (!job) return null;
  if (job.status === 'running' && job.asking) {
    const [allow, refuse] = job.asking.options;
    return (
      <div role="alertdialog" aria-label="AskLaava needs your OK" className="flex size-full items-center gap-3 py-3 pl-4 pr-3" onPointerEnter={() => setHeld(true)}>
        <span className="shrink-0">
          <ActivityIcon kind={jobActivity(job)} size={26} live />
        </span>
        <p className="min-w-0 flex-1 line-clamp-2 text-[13px] font-medium leading-[1.35]">{job.asking.question}</p>
        <button type="button" className="laava-ask-yes" onClick={() => hub.answer(job.id, true)}>
          {allow}
        </button>
        <button type="button" className="laava-ask-no" onClick={() => hub.answer(job.id, false)}>
          {refuse}
        </button>
      </div>
    );
  }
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

/** How long "Make it in 3D?" waits on the island for an answer before it goes (it stays under the reply in the chat). */
const OFFER_MS = 20_000;

/**
 * "Make it in 3D?" on the island (owner, 2026-11-15): while the chat is not in front, the question the chat asks
 * under a reply about a real thing also pops up here, with a sound, to answer with Yes or No without opening it.
 */
export const Offer3DNotice: React.FC<{ onAnswer: (yes: boolean) => void; onGone: () => void }> = ({ onAnswer, onGone }) => {
  const [held, setHeld] = useState(false);
  const gone = useRef(onGone);
  gone.current = onGone;
  useEffect(() => playSound('open'), []);
  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(() => gone.current(), OFFER_MS);
    return () => window.clearTimeout(timer);
  }, [held]);
  return (
    <div role="alertdialog" aria-label="Make it in 3D?" className="flex size-full items-center gap-3 py-3 pl-4 pr-3" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
      <Rotate3d className="size-6 shrink-0 text-[#c6def1]" aria-hidden />
      <p className="min-w-0 flex-1 text-[13px] font-medium leading-[1.35]">Make it in 3D?</p>
      <button type="button" className="laava-ask-yes" onClick={() => onAnswer(true)}>
        Yes
      </button>
      <button type="button" className="laava-ask-no" onClick={() => onAnswer(false)}>
        No
      </button>
    </div>
  );
};
