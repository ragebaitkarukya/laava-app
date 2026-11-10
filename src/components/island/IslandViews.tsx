/**
 * The island's smaller views: the peek (a greeting and a field to type in),
 * the notice (what an agent just finished) and the Agents tab (every job).
 */

import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, X } from 'lucide-react';
import type { AgentHub } from '../../lib/agents/agent-hub';
import { getTimePeriodInfo } from '../../lib/greetings';
import { AgentJobCard, StatusGlyph } from '../agents/AgentJobCard';
import { agentLine, useAgentJob, useAgentJobs } from '../agents/useAgents';

/** Hovering shows this: say hello, and let the user type straight away. Sending opens the chat with the message. */
export const IslandPeek: React.FC<{ hub: AgentHub; userName: string; onAsk: (text: string) => void; onOpen: () => void }> = ({ hub, userName, onAsk, onOpen }) => {
  const [text, setText] = useState('');
  const jobs = useAgentJobs(hub);
  const running = jobs.filter((job) => job.status === 'running');
  // "Good evening, Manas", or just "Good evening" before AskLaava knows a name.
  const greeting = userName.trim() ? getTimePeriodInfo(userName).timeGreeting : getTimePeriodInfo('you').timeGreeting.replace(', you', '');
  const send = () => {
    if (!text.trim()) return;
    onAsk(text.trim());
    setText('');
  };
  return (
    <div className="flex size-full flex-col px-4 pb-3.5 pt-3">
      <button type="button" onClick={onOpen} className="group -mx-1 rounded-lg px-1 text-left" aria-label="Open the chat">
        <p className="text-[17px] font-semibold tracking-tight">{greeting}</p>
        <p className="mt-0.5 truncate text-[12px] text-[var(--laava-muted)]">
          {running.length === 0 ? 'Ask something, or tell me what to do on this PC.' : running.length === 1 ? agentLine(running[0]).text : `${running.length} agents working…`}
        </p>
      </button>
      <div className="mt-auto flex items-center gap-1 rounded-full border border-[var(--laava-border-strong)] bg-[var(--laava-panel-raised)] p-1 pl-3.5 transition-[border-color,box-shadow] duration-150 focus-within:border-[var(--laava-accent)] focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--laava-accent)_18%,transparent)]">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && send()}
          aria-label="Ask AskLaava"
          placeholder="Open Spotify, find my resume, explain a neuron…"
          className="h-8 min-w-0 flex-1 bg-transparent text-[14px] text-[var(--laava-text)] outline-none placeholder:text-[var(--laava-muted)]"
        />
        <button
          type="button"
          onClick={send}
          disabled={!text.trim()}
          aria-label="Send"
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--laava-accent)] text-[var(--laava-accent-ink)] transition-[opacity,transform] duration-150 ease-[var(--laava-ease-out)] active:scale-[0.94] disabled:opacity-35"
        >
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
    <div role="status" className="flex size-full items-start gap-2.5 py-3 pl-4 pr-2" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
      <span className="mt-0.5 shrink-0">
        <StatusGlyph status={job.status} />
      </span>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 rounded-md text-left" aria-label={`${failed ? "Agent couldn't finish" : 'Agent finished'}: ${job.result ?? job.request}. Open AskLaava.`}>
        <span className="block truncate text-[12px] text-[var(--laava-muted)]">
          {failed ? "Couldn't finish" : 'Done'} · {job.request}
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

/** Every agent, newest first: what each is doing or did, with its log, Stop and Try again. */
export const IslandAgents: React.FC<{ hub: AgentHub }> = ({ hub }) => {
  const jobs = useAgentJobs(hub);
  return (
    <div className="laava-dots flex h-full flex-col gap-2.5 overflow-y-auto px-4 pb-4 pt-1" role="region" aria-label="Agents">
      {jobs.length === 0 ? (
        <div className="my-auto px-4 text-center">
          <p className="text-[15px] font-semibold">No agents yet</p>
          <p className="mt-1 text-[13px] leading-relaxed text-[var(--laava-muted)]">
            Tell AskLaava to do something on this PC and an agent does it in the background: open an app, find or make files, play a video. Each one shows up here with everything it did.
          </p>
        </div>
      ) : (
        [...jobs].reverse().map((job) => (
          <div key={job.id}>
            <p className="mb-1 truncate px-1 text-[12px] text-[var(--laava-muted)]" title={job.request}>
              “{job.request}”
            </p>
            <AgentJobCard hub={hub} jobId={job.id} />
          </div>
        ))
      )}
    </div>
  );
};
