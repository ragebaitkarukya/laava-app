/**
 * A long answer (a research report, an explanation with headings, a table, anything long) is not poured into
 * the conversation, where it would have to be scrolled through: it is a small card with its title, the first
 * lines, how long it is, and a button that copies all of it. "Show" opens it in place for reading. Short
 * replies stay ordinary messages (owner, 2026-11-13).
 */

import React, { useState } from 'react';
import { Check, Copy, FileText } from 'lucide-react';
import { SafeMarkdown } from './SafeMarkdown';

/** Long enough to be a card: many words, or built like a document (headings, a table, many lines). */
export function isLongAnswer(text: string): boolean {
  const lines = text.split('\n').filter((l) => l.trim());
  return text.length > 700 || /^\s*#{1,6}\s/m.test(text) || /^\s*\|.*\|\s*$/m.test(text) || lines.length > 10;
}

/** Text without Markdown's marks, for the card's title and preview. */
const plain = (text: string) =>
  text
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`/g, '$1$2$3')
    .replace(/\s*\[\d+\]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();

/** The card's title: the heading the answer starts with, or else its first sentence, cut short. */
export function titleOf(text: string, fallback: string): string {
  const heading = text.trimStart().match(/^#{1,6}\s+(.+)$/m)?.index === 0 ? text.trimStart().match(/^#{1,6}\s+(.+)$/m)?.[1] : undefined;
  const first = plain(heading ?? text.split(/\n\s*\n/)[0] ?? '').split(/(?<=[.!?])\s/)[0] ?? '';
  const title = (heading ? plain(heading) : first) || fallback;
  return title.length > 80 ? `${title.slice(0, 79).trimEnd()}…` : title;
}

export interface LongAnswerProps {
  text: string;
  /** "report" for research (its copy ends with the numbered sources). */
  kind?: 'report' | 'answer';
  /** What the user asked, for a title when the answer has none. */
  asked?: string;
  sources?: readonly { title: string; url: string }[];
}

export const LongAnswer: React.FC<LongAnswerProps> = ({ text, kind = 'answer', asked = 'Answer', sources = [] }) => {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const title = titleOf(text, asked);
  // The preview skips the heading the title came from.
  const body = plain(/^\s*#/.test(text) ? text.replace(/^\s*#{1,6}\s+.+$/m, '') : text);
  const words = text.split(/\s+/).filter(Boolean).length;
  const copy = async () => {
    const withSources = sources.length ? `${text.trim()}\n\nSources\n${sources.map((s, i) => `[${i + 1}] ${s.title} — ${s.url}`).join('\n')}` : text.trim();
    try {
      await navigator.clipboard.writeText(withSources);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setOpen(true); // the clipboard refused: at least it can be selected and copied by hand
    }
  };
  const label = kind === 'report' ? 'report' : 'answer';
  return (
    <div className="laava-doc" data-open={open}>
      <div className="flex items-start gap-2.5">
        <span className="laava-doc-icon" aria-hidden>
          <FileText className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold" title={title}>
            {title}
          </p>
          <p className="text-[11.5px] text-[var(--laava-muted)]">
            {kind === 'report' ? 'Report' : 'Long answer'} · {words} words{sources.length ? ` · ${sources.length} ${sources.length === 1 ? 'source' : 'sources'}` : ''}
          </p>
        </div>
      </div>
      {!open && <p className="laava-doc-preview">{body}</p>}
      {open && (
        <div className="laava-doc-body select-text">
          <SafeMarkdown text={text} />
        </div>
      )}
      <div className="flex items-center gap-1.5">
        <button type="button" className="laava-doc-copy" onClick={() => void copy()} aria-label={`Copy the ${label}`}>
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          {copied ? 'Copied' : `Copy ${label}`}
        </button>
        <button type="button" className="laava-doc-show" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? 'Hide' : 'Show'}
        </button>
      </div>
    </div>
  );
};
