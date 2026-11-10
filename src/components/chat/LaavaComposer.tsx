/**
 * The assistant's composer: a fixed pill at the bottom of the panel with
 * attach, a growing text field, dictation, and send / stop. Enter sends,
 * Shift+Enter adds a line. The draft lives in the parent so it survives
 * collapsing and reopening the panel.
 */

import { forwardRef, useCallback, useEffect, useRef } from 'react';
import { ArrowUp, Mic, Plus, Square, X } from 'lucide-react';
import { useDictation } from './useDictation';

export interface ComposerAttachment {
  id: string;
  file: File;
  url: string;
}

interface LaavaComposerProps {
  draft: string;
  onDraftChange: (draft: string) => void;
  attachments: ComposerAttachment[];
  onAttachmentsChange: (attachments: ComposerAttachment[]) => void;
  onSubmit: () => void;
  isStreaming: boolean;
  onStop: () => void;
  placeholder: string;
  onListeningChange?: (listening: boolean) => void;
}

const MAX_ATTACHMENTS = 6;
const MAX_TEXT_HEIGHT = 132;

const iconButton =
  'flex size-8 shrink-0 items-center justify-center rounded-full text-[var(--laava-muted)] transition-colors duration-150 hover:bg-[var(--laava-panel-raised)] hover:text-[var(--laava-text)] disabled:opacity-40 disabled:pointer-events-none';

export const LaavaComposer = forwardRef<HTMLTextAreaElement, LaavaComposerProps>(function LaavaComposer(
  { draft, onDraftChange, attachments, onAttachmentsChange, onSubmit, isStreaming, onStop, placeholder, onListeningChange },
  textareaRef
) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const localRef = useRef<HTMLTextAreaElement | null>(null);
  const dictation = useDictation(onDraftChange);
  const listening = dictation.state === 'listening';
  const canSend = (draft.trim() !== '' || attachments.length > 0) && !isStreaming;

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

  const addFiles = (files: FileList | null) => {
    const images = Array.from(files ?? []).filter((f) => f.type.startsWith('image/'));
    const room = MAX_ATTACHMENTS - attachments.length;
    const added = images.slice(0, room).map((file) => ({
      id: `${file.name}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      url: URL.createObjectURL(file),
    }));
    if (added.length) onAttachmentsChange([...attachments, ...added]);
  };

  const removeAttachment = (id: string) => {
    const target = attachments.find((a) => a.id === id);
    if (target) URL.revokeObjectURL(target.url);
    onAttachmentsChange(attachments.filter((a) => a.id !== id));
  };

  return (
    <div className="flex flex-col gap-2">
      {attachments.length > 0 && (
        <ul className="flex gap-2 overflow-x-auto px-1" aria-label="Attached images">
          {attachments.map((a) => (
            <li key={a.id} className="relative shrink-0">
              <img src={a.url} alt={a.file.name} className="size-12 rounded-lg border border-[var(--laava-border)] object-cover" />
              <button
                type="button"
                onClick={() => removeAttachment(a.id)}
                aria-label={`Remove ${a.file.name}`}
                className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full bg-[var(--laava-panel-raised)] text-[var(--laava-text)] border border-[var(--laava-border-strong)]"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}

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

      <div className="flex items-end gap-1 rounded-[24px] border border-[var(--laava-border-strong)] bg-[var(--laava-panel-raised)] p-1.5 focus-within:border-[var(--laava-accent)] transition-colors duration-150">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          className={iconButton}
          onClick={() => fileInputRef.current?.click()}
          disabled={attachments.length >= MAX_ATTACHMENTS}
          aria-label="Attach image"
          title="Attach image"
        >
          <Plus className="size-4" />
        </button>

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
          className="min-h-8 flex-1 resize-none bg-transparent px-1.5 py-[7px] text-[14px] leading-[18px] text-[var(--laava-text)] outline-none placeholder:text-[var(--laava-muted)] focus-visible:outline-none"
          style={{ maxHeight: MAX_TEXT_HEIGHT }}
        />

        <button
          type="button"
          onClick={() => (listening ? dictation.stop() : dictation.start(draft))}
          aria-pressed={listening}
          aria-label={listening ? 'Stop dictation' : 'Dictate'}
          title={listening ? 'Stop dictation' : 'Dictate'}
          className={
            listening
              ? 'flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--laava-status-error)] text-[var(--laava-accent-ink)]'
              : iconButton
          }
        >
          {listening ? <Square className="size-3.5 fill-current" /> : <Mic className="size-4" />}
        </button>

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
      {listening && (
        <p className="flex items-center gap-1.5 px-2 text-xs text-[var(--laava-text)]" aria-live="polite">
          <span className="size-2 rounded-full bg-[var(--laava-status-error)]" aria-hidden />
          Listening. Press the stop button when you're done.
        </p>
      )}
    </div>
  );
});
