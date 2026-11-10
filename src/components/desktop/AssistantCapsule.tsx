import React from 'react';
import { ChevronUp, X } from 'lucide-react';

export type CapsuleTone = 'idle' | 'working' | 'done' | 'error';

const DOT: Record<CapsuleTone, string> = {
  idle: 'bg-[var(--laava-muted)]',
  working: 'bg-[var(--laava-status-working)] animate-pulse',
  done: 'bg-[var(--laava-status-working)]',
  error: 'bg-[var(--laava-status-error)]',
};

/**
 * The collapsed assistant: a status pill with one target to expand it and a
 * separate control to hide it. Status changes never expand it or take focus.
 */
export const AssistantCapsule: React.FC<{
  label: string;
  tone: CapsuleTone;
  onExpand: () => void;
  onHide: () => void;
  style?: React.CSSProperties;
}> = ({ label, tone, onExpand, onHide, style }) => (
  <div
    className="laava-surface fixed z-40 flex h-11 items-center gap-1 rounded-full border border-[var(--laava-border)] bg-[var(--laava-panel)] pl-1.5 pr-1 shadow-[var(--laava-shadow-panel)]"
    style={style}
  >
    <button
      type="button"
      onClick={onExpand}
      aria-label={`Open AskLaava. ${label}`}
      className="flex h-9 min-w-0 items-center gap-2 rounded-full pl-1.5 pr-3 transition-colors duration-150 hover:bg-[var(--laava-panel-raised)]"
    >
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-white p-0.5">
        <img src="/logo.png" alt="" className="size-full object-contain" />
      </span>
      {/* Status uses a shape (dot) plus text, never colour alone. */}
      <span className={`size-2 shrink-0 rounded-full ${DOT[tone]}`} aria-hidden />
      <span className="max-w-[220px] truncate text-[13px] font-medium" aria-live="polite">
        {label}
      </span>
      <ChevronUp className="size-4 shrink-0 text-[var(--laava-muted)]" aria-hidden />
    </button>
    <button
      type="button"
      onClick={onHide}
      aria-label="Hide AskLaava"
      title="Hide"
      className="flex size-8 items-center justify-center rounded-full text-[var(--laava-muted)] transition-colors duration-150 hover:bg-[var(--laava-panel-raised)] hover:text-[var(--laava-text)]"
    >
      <X className="size-4" />
    </button>
  </div>
);
