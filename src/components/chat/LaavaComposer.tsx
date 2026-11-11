/**
 * The assistant's composer: a round voice button beside a pill with a
 * growing text field and send / stop. There is no attach button:
 * AskLaava sees the user's screen itself. Enter sends,
 * Shift+Enter adds a line. The draft lives in the parent so it survives
 * collapsing and reopening the panel.
 */

import { forwardRef, useCallback, useEffect, useRef } from 'react';
import { ArrowUp, Mic, Square } from 'lucide-react';
import { useDictation, type DictationState } from './useDictation';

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

/** What is said when dictation cannot do its job, by what went wrong (given the microphone's name). */
const DICTATION_TROUBLE: Partial<Record<DictationState, (microphone: string) => string>> = {
  denied: () => "I can't hear you: the microphone is blocked. Turn it on in Windows Settings, under Privacy & security, Microphone.",
  unsupported: () => 'No microphone was found on this computer.',
  failed: () => "I couldn't write that down. Say it once more.",
  silent: (microphone) => `No sound at all is coming from ${microphone ? `“${microphone}”` : 'the microphone'}. Check that it is connected and not muted, or choose another one in Windows sound settings.`,
  unheard: () => "I didn't hear anything. Press the mic and speak.",
};

export const LaavaComposer = forwardRef<HTMLTextAreaElement, LaavaComposerProps>(function LaavaComposer(
  { draft, onDraftChange, onSubmit, isStreaming, onStop, placeholder, onListeningChange },
  textareaRef
) {
  const localRef = useRef<HTMLTextAreaElement | null>(null);
  const dictation = useDictation(onDraftChange);
  const listening = dictation.state === 'listening';
  const writing = dictation.state === 'writing';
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
      {DICTATION_TROUBLE[dictation.state] && (
        <p role="alert" className="px-2 text-xs text-[var(--laava-status-warning)]">
          {DICTATION_TROUBLE[dictation.state]!(dictation.microphone)}{' '}
          <button type="button" className="underline" onClick={dictation.clearError}>
            Dismiss
          </button>
        </p>
      )}

      <div className="flex items-end gap-2">
      {/* Voice: its own round button beside the field (the primary way to talk to AskLaava). */}
      <button
        type="button"
        onClick={() => (listening ? dictation.stop() : void dictation.start(draft))}
        disabled={writing}
        aria-pressed={listening}
        aria-label={listening ? 'Stop dictation' : writing ? 'Writing down what you said' : 'Dictate'}
        title={listening ? 'Stop dictation' : 'Dictate'}
        data-dictation={dictation.state}
        // While listening, a ring around the button follows how loud the microphone really is.
        style={listening ? { boxShadow: `0 0 0 ${Math.round(3 + dictation.level * 13)}px color-mix(in srgb, var(--laava-status-error) 30%, transparent)` } : undefined}
        className={`flex size-11 shrink-0 items-center justify-center rounded-full transition-[transform,background-color,box-shadow] duration-100 active:scale-95 ${
          listening
            ? 'bg-[var(--laava-status-error)] text-[var(--laava-accent-ink)]'
            : 'bg-[var(--laava-accent)] text-[var(--laava-accent-ink)]'
        }`}
      >
        {listening ? <Square className="size-4 fill-current" /> : <Mic className={`size-5 ${writing ? 'animate-pulse' : ''}`} />}
      </button>
      <div className="flex min-w-0 flex-1 items-end gap-1 rounded-[24px] border border-[var(--laava-border-strong)] bg-[var(--laava-panel-raised)] p-1.5 transition-[border-color] duration-150 focus-within:border-[var(--laava-muted)]">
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
          placeholder={listening ? 'Listening…' : writing ? 'Writing it down…' : placeholder}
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
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--laava-accent)] text-[var(--laava-accent-ink)] transition-[opacity,transform] duration-150 active:scale-90 disabled:opacity-35"
          >
            <ArrowUp className="size-4" />
          </button>
        )}
      </div>
      </div>
      {listening && (
        <p className="flex items-center gap-1.5 px-2 text-xs text-[var(--laava-text)]" aria-live="polite">
          <span className="size-2 rounded-full bg-[var(--laava-status-error)]" aria-hidden />
          Listening. I'll stop when you pause, or press stop.
        </p>
      )}
    </div>
  );
});
