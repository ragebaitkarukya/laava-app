/**
 * The assistant's composer: a round voice button beside a pill with a
 * growing text field and send / stop. There is no attach button:
 * AskLaava sees the user's screen itself. Enter sends,
 * Shift+Enter adds a line. The draft lives in the parent so it survives
 * collapsing and reopening the panel.
 */

import { forwardRef, useCallback, useEffect, useRef } from 'react';
import { ArrowUp, Mic, Square } from 'lucide-react';
import { useDictation } from './useDictation';

interface LaavaComposerProps {
  draft: string;
  onDraftChange: (draft: string) => void;
  onSubmit: () => void;
  isStreaming: boolean;
  onStop: () => void;
  placeholder: string;
  onListeningChange?: (listening: boolean) => void;
}

const MAX_TEXT_HEIGHT = 132;

export const LaavaComposer = forwardRef<HTMLTextAreaElement, LaavaComposerProps>(function LaavaComposer(
  { draft, onDraftChange, onSubmit, isStreaming, onStop, placeholder, onListeningChange },
  textareaRef
) {
  const localRef = useRef<HTMLTextAreaElement | null>(null);
  const dictation = useDictation(onDraftChange);
  const listening = dictation.state === 'listening';
  const canSend = draft.trim() !== '' && !isStreaming;

  useEffect(() => onListeningChange?.(listening), [listening, onListeningChange]);

  // Grow with the text, up to a cap, then scroll inside the field.
  useEffect(() => {
    const el = localRef.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${Math.min(el.scrollHeight, MAX_TEXT_HEIGHT)}px`;
  }, [draft]);

  const setRefs = useCallback(
    (el: HTMLTextAreaElement | null) => {
      localRef.current = el;
      if (typeof textareaRef === 'function') textareaRef(el);
      else if (textareaRef) textareaRef.current = el;
    },
    [textareaRef]
  );

  const send = () => {
    if (!canSend) return;
    dictation.stop();
    onSubmit();
  };

  return (
    <div className="flex flex-col gap-2">
      {(dictation.state === 'denied' || dictation.state === 'unsupported') && (
        <p role="alert" className="px-2 text-xs text-[var(--laava-status-warning)]">
          {dictation.state === 'denied'
            ? 'Microphone access is blocked. Allow it in Windows settings to dictate.'
            : 'Dictation is not available in this window.'}{' '}
          <button type="button" className="underline" onClick={dictation.clearError}>
            Dismiss
          </button>
        </p>
      )}

      <div className="flex items-end gap-2">
      {/* Voice: its own round button beside the field (the primary way to talk to AskLaava). */}
      <button
        type="button"
        onClick={() => (listening ? dictation.stop() : dictation.start(draft))}
        aria-pressed={listening}
        aria-label={listening ? 'Stop dictation' : 'Dictate'}
        title={listening ? 'Stop dictation' : 'Dictate'}
        className={`flex size-11 shrink-0 items-center justify-center rounded-full transition-[transform,background-color] duration-150 active:scale-95 ${
          listening
            ? 'bg-[var(--laava-status-error)] text-[var(--laava-accent-ink)]'
            : 'bg-[linear-gradient(180deg,var(--laava-bubble-user-top),var(--laava-bubble-user))] text-[var(--laava-bubble-user-ink)] shadow-[0_0_18px_rgb(169_189_255/35%)]'
        }`}
      >
        {listening ? <Square className="size-4 fill-current" /> : <Mic className="size-5" />}
      </button>
      <div className="flex min-w-0 flex-1 items-end gap-1 rounded-[24px] border border-[var(--laava-border-strong)] bg-[var(--laava-panel-raised)] p-1.5 focus-within:border-[var(--laava-accent)] focus-within:shadow-[0_0_0_3px_rgb(169_184_255/18%)] transition-[border-color,box-shadow] duration-150">
        <textarea
          ref={setRefs}
          rows={1}
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={listening ? 'Listening…' : placeholder}
          aria-label="Prompt"
          className="min-h-8 flex-1 resize-none bg-transparent px-2.5 py-[7px] text-[14px] leading-[18px] text-[var(--laava-text)] outline-none placeholder:text-[var(--laava-muted)] focus-visible:outline-none"
          style={{ maxHeight: MAX_TEXT_HEIGHT }}
        />

        {isStreaming ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop response"
            title="Stop response"
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--laava-text)] text-[var(--laava-panel)]"
          >
            <Square className="size-3 fill-current" />
          </button>
        ) : (
          <button
            type="button"
            onClick={send}
            disabled={!canSend}
            aria-label="Send"
            title="Send (Enter)"
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--laava-accent)] text-[var(--laava-accent-ink)] transition-opacity duration-150 disabled:opacity-35"
          >
            <ArrowUp className="size-4" />
          </button>
        )}
      </div>
      </div>
      {listening && (
        <p className="flex items-center gap-1.5 px-2 text-xs text-[var(--laava-text)]" aria-live="polite">
          <span className="size-2 rounded-full bg-[var(--laava-status-error)]" aria-hidden />
          Listening. Press the stop button when you're done.
        </p>
      )}
    </div>
  );
});
