/**
 * "Tell me when it's done": a notification on the desktop when an agent
 * finishes while the chat panel is not open (with the panel open, the job's
 * own card says it). It never opens the panel or takes the keyboard; it goes
 * away by itself, waits while the pointer is on it, and one click opens the
 * conversation at the job.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { AgentHub } from '../../lib/agents/agent-hub';
import { StatusGlyph } from './AgentJobCard';
import { useAgentJob } from './useAgents';

const VISIBLE_MS = 7000;
const LEAVE_MS = 140;
const MAX_TOASTS = 3;
export const TOAST_WIDTH = 340;

export const AgentToasts: React.FC<{
  hub: AgentHub;
  /** True while the chat panel is open: nothing is shown, and anything showing is cleared. */
  quiet: boolean;
  onOpen: () => void;
  style?: React.CSSProperties;
}> = ({ hub, quiet, onOpen, style }) => {
  const [ids, setIds] = useState<number[]>([]);
  const quietRef = useRef(quiet);
  quietRef.current = quiet;

  useEffect(() => {
    if (quiet) setIds([]);
  }, [quiet]);

  // A job the user stopped needs no notification: they were there.
  useEffect(
    () =>
      hub.on('finished', (job) => {
        if (job.status !== 'stopped' && !quietRef.current) setIds((prev) => [...prev, job.id].slice(-MAX_TOASTS));
      }),
    [hub]
  );

  const remove = useCallback((id: number) => setIds((prev) => prev.filter((other) => other !== id)), []);

  if (ids.length === 0) return null;
  return (
    <div className="fixed z-50 flex flex-col gap-2" style={{ width: TOAST_WIDTH, ...style }}>
      {ids.map((id) => (
        <Toast key={id} hub={hub} jobId={id} onOpen={onOpen} onGone={remove} />
      ))}
    </div>
  );
};

function Toast({ hub, jobId, onOpen, onGone }: { hub: AgentHub; jobId: number; onOpen: () => void; onGone: (id: number) => void }) {
  const job = useAgentJob(hub, jobId);
  const [leaving, setLeaving] = useState(false);
  const [held, setHeld] = useState(false);

  const leave = useCallback(() => setLeaving(true), []);
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => onGone(jobId), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving, jobId, onGone]);
  useEffect(() => {
    if (held || leaving) return;
    const timer = window.setTimeout(leave, VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [held, leaving, leave]);

  if (!job) return null;
  const failed = job.status === 'failed';
  return (
    <div
      role="status"
      data-leaving={leaving}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      className="laava-surface laava-enter flex items-start gap-2.5 rounded-[var(--laava-radius-card)] border border-[var(--laava-border-strong)] bg-[var(--laava-panel)] py-2.5 pl-3 pr-1.5 shadow-[var(--laava-shadow-panel)]"
    >
      <span className="mt-0.5 shrink-0">
        <StatusGlyph status={job.status} />
      </span>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 rounded-md text-left" aria-label={`${failed ? "Agent couldn't finish" : 'Agent finished'}: ${job.result ?? job.request}. Open AskLaava.`}>
        <span className="block truncate text-[12px] text-[var(--laava-muted)]">{failed ? "Couldn't finish" : 'Done'} · {job.request}</span>
        <span className={`mt-0.5 line-clamp-2 block text-[13px] font-medium leading-[1.4] ${failed ? 'text-[var(--laava-status-error)]' : ''}`}>{job.result}</span>
      </button>
      <button
        type="button"
        onClick={leave}
        aria-label="Dismiss"
        title="Dismiss"
        className="flex size-7 shrink-0 items-center justify-center rounded-full text-[var(--laava-muted)] transition-colors duration-150 hover:bg-[var(--laava-panel-raised)] hover:text-[var(--laava-text)]"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}
