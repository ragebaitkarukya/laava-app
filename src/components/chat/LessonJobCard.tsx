/**
 * Status of the current sketch, shown in the conversation. One card per
 * lesson id: it updates in place rather than adding a bubble per update.
 * Dismissing it only hides the card (the sketch keeps going); stopping and
 * retrying are separate, labelled actions. Progress is indeterminate because
 * the model gives no meaningful fraction; there is no fake percentage.
 */

import React, { useState } from 'react';
import { Check, AlertCircle, PenLine, Square, X, RotateCcw, PanelTopOpen, Trash2 } from 'lucide-react';
import type { LessonController } from '../../lib/lesson-controller';
import { useLesson } from '../notepad/useLesson';
import { playSound } from '../../lib/sounds';
import { actionButton } from './jobCardStyles';

// Not while it is only being decided whether to draw (most questions get no sketch): a notice that came and went
// for a question about the screen read as a sketch that failed (the owner, 2026-11-13).
// From the moment a drawing is certain ("sketching"), though, it shows at once, before the first stroke.
const VISIBLE = new Set(['sketching', 'drawing', 'done', 'failed', 'cancelled']);

export const LessonJobCard: React.FC<{ lesson: LessonController; onShowCard: () => void }> = ({ lesson, onShowCard }) => {
  const { id, status, title, question, error, cards } = useLesson(lesson);
  const notes = cards[0]?.scene.startsWith('notes-') ?? false;
  const [dismissedId, setDismissedId] = useState(0);
  if (!VISIBLE.has(status) || dismissedId === id) return null;

  const working = status === 'sketching' || status === 'drawing';
  const label = title ?? question;
  const state = {
    sketching: { icon: <PenLine className="size-3.5" />, text: 'Sketching it for you…', tone: 'text-[var(--laava-status-working)]' },
    drawing: { icon: <PenLine className="size-3.5" />, text: 'Drawing on the card…', tone: 'text-[var(--laava-status-working)]' },
    done: { icon: <Check className="size-3.5" />, text: 'Sketch ready', tone: 'text-[var(--laava-status-working)]' },
    cancelled: { icon: <Square className="size-3 fill-current" />, text: 'Stopped. What was drawn stays on the card.', tone: 'text-[var(--laava-muted)]' },
    failed: { icon: <AlertCircle className="size-3.5" />, text: error ?? "Couldn't draw this one.", tone: 'text-[var(--laava-status-error)]' },
  }[status as 'sketching' | 'drawing' | 'done' | 'cancelled' | 'failed'];

  return (
    <div
      role="status"
      aria-label={`Sketch: ${label}`}
      className="relative overflow-hidden rounded-[var(--laava-radius-card)] border border-[var(--laava-border)] bg-[var(--laava-panel-raised)] px-3.5 py-3"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium">{notes ? 'Lesson notes' : 'Sketch'} · {label}</p>
          <p className={`mt-0.5 flex items-center gap-1.5 text-[12px] ${state.tone}`}>
            {state.icon}
            <span>{state.text}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDismissedId(id)}
          aria-label={working ? 'Dismiss this status (the sketch keeps going)' : 'Dismiss this status'}
          title="Dismiss"
          className="-mr-1.5 -mt-1 flex size-7 shrink-0 items-center justify-center rounded-full text-[var(--laava-muted)] hover:bg-[var(--laava-panel)] hover:text-[var(--laava-text)]"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <div className="mt-2.5 flex flex-wrap gap-2">
        {working && (
          <button type="button" className={actionButton} onClick={() => lesson.cancel()}>
            <Square className="size-3 fill-current" /> Stop sketch
          </button>
        )}
        {(status === 'drawing' || status === 'done' || status === 'cancelled') && (
          <button type="button" className={actionButton} onClick={onShowCard}>
            <PanelTopOpen className="size-3.5" /> Show card
          </button>
        )}
        {(status === 'done' || status === 'cancelled') && (
          // Closed here, a SlipPad is gone for good (closing it on the screen only hides it: it opens again from here).
          <button type="button" className={actionButton} onClick={() => {
              playSound('erase');
              lesson.clear();
            }}>
            <Trash2 className="size-3.5" /> Remove
          </button>
        )}
        {status === 'failed' && (
          <button type="button" className={actionButton} onClick={() => lesson.retry()}>
            <RotateCcw className="size-3.5" /> Try again
          </button>
        )}
      </div>

      {working && (
        <div className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden bg-[var(--laava-border)]" aria-hidden>
          <div className="laava-indeterminate h-full w-2/5 bg-[var(--laava-status-working)]" />
        </div>
      )}
    </div>
  );
};
