/**
 * Marks on the screen: what the chat model asks to have drawn over what is on the user's screen (a ring round a
 * word, an underline, a highlight, a box round a button, an arrow pointing at something, with a short note).
 *
 * The model writes each mark as a line of its reply, before the reply itself:
 *
 *   !circle 12 "ephemeral" = short-lived
 *   !underline 14 "had not yet risen"
 *   !box area "the play button in the timeline"
 *
 * the number being the line of the screen's text it was given (see look.ts), the words in quotes copied from
 * that line, `area` for something without words, and an optional note after "=". `!label area "the left ventricle,
 * the lower right chamber" = Left ventricle` names a part of a picture the textbook way: a dot on the part and a
 * line out to its name beside the picture (owner, 2026-11-14: a heart picture with no labels, "label it"). `!write "words"` is different:
 * the words are the user's (or the answer's), written by hand in blank space on the screen, next to the line when
 * one is given (owner, 2026-11-14: "I wanted to write" on the screen, as the introduction writes "hi"). These lines are never shown
 * in the chat: `MarkStream` takes them out of the reply as it streams and hands each one over as it completes,
 * so the pen can start on the first mark while the model is still writing the next.
 */

export type MarkKind = 'circle' | 'underline' | 'highlight' | 'box' | 'arrow' | 'write' | 'label';

export interface MarkRequest {
  kind: MarkKind;
  /** The line of the screen's text the words are on (1-based, as listed to the model), or null. */
  line: number | null;
  /** Words copied from the screen, or (with `area`) what a thing without words is and where; for `write`, the words to write. */
  target: string;
  area: boolean;
  /** A few words written beside the mark, or null. */
  note: string | null;
}

/** How an answer's marks are told to the models that see the answer afterwards (the SlipPad's). */
export const MARKED_ON_SCREEN = "Marked on the user's screen:";

/** More than this many marks is clutter, not help. */
export const MAX_MARKS = 12;

const KINDS: Record<string, MarkKind> = {
  circle: 'circle',
  ring: 'circle',
  underline: 'underline',
  highlight: 'highlight',
  box: 'box',
  arrow: 'arrow',
  point: 'arrow',
  write: 'write',
  scribble: 'write',
  label: 'label',
};

/** Words to write may hold quotes of their own: everything between the first quote and the last is the words. */
const WRITE_LINE = new RegExp(`^\\s*[-*•]?\\s*!\\s*(?:write|scribble)\\b\\s*(?:L?(\\d{1,4})\\s*[:.)]?\\s*)?${'["“”„«»\']'}(.*)${'["“”„«»\']'}\\s*$`, 'i');
/** Most a mark may write, so a runaway answer cannot fill the screen. */
const MAX_WRITE = 400;

const QUOTE = `["“”„«»']`;
const MARK_LINE = new RegExp(
  `^\\s*[-*•]?\\s*!\\s*(${Object.keys(KINDS).join('|')})\\b\\s*(?:(area)\\b\\s*|L?(\\d{1,4})\\s*[:.)]?\\s*)?${QUOTE}(.+?)${QUOTE}\\s*(?:(?:=|\\||—|–|:|->|-)\\s*(.*))?$`,
  'i'
);

/** The mark a line of the model's reply asks for, or null when the line is not a mark. */
export function parseMarkLine(line: string): MarkRequest | null {
  const w = WRITE_LINE.exec(line.replace(/`/g, ''));
  if (w) {
    const words = w[2].replace(/\s+/g, ' ').trim().slice(0, MAX_WRITE);
    return words ? { kind: 'write', line: w[1] ? Number(w[1]) : null, target: words, area: false, note: null } : null;
  }
  const m = MARK_LINE.exec(line.replace(/`/g, ''));
  if (!m) return null;
  const target = m[4].trim();
  if (!target) return null;
  const note = (m[5] ?? '').trim().replace(/^["“”']+|["“”']+$/g, '').trim();
  return {
    kind: KINDS[m[1].toLowerCase()],
    line: m[3] ? Number(m[3]) : null,
    target,
    area: Boolean(m[2]),
    note: note ? note.slice(0, 48) : null,
  };
}

/** Whether a line that is still arriving may turn out to be a mark (it starts like one). */
function mayBeMark(partial: string): boolean {
  return /^\s*[-*•]?\s*(?:!.*)?$/.test(partial);
}

/**
 * Splits a streaming reply into what is shown and the marks. Feed it each piece as it arrives (`push`) and once
 * at the end (`end`); both return the text to show that has become certain since, so the caller can append it.
 * A line that starts like a mark is held back until it is complete; every other line is shown as it arrives.
 */
export class MarkStream {
  private carry = '';
  /** The line being received has turned out to be ordinary text: the rest of it is shown as it comes. */
  private inProse = false;
  /** Nothing has been shown yet: blank lines before the reply (after the marks) are dropped. */
  private atStart = true;
  private count = 0;

  constructor(private readonly onMark: (mark: MarkRequest) => void) {}

  push(delta: string): string {
    let shown = '';
    let text = this.carry + delta;
    this.carry = '';
    while (text) {
      const nl = text.indexOf('\n');
      if (this.inProse) {
        if (nl < 0) {
          shown += text;
          break;
        }
        shown += text.slice(0, nl + 1);
        text = text.slice(nl + 1);
        this.inProse = false;
        continue;
      }
      if (nl < 0) {
        if (mayBeMark(text)) this.carry = text;
        else {
          this.inProse = true;
          shown += text;
        }
        break;
      }
      shown += this.line(text.slice(0, nl), true);
      text = text.slice(nl + 1);
    }
    return this.show(shown);
  }

  end(): string {
    const rest = this.carry;
    this.carry = '';
    return this.show(rest ? this.line(rest, false) : '');
  }

  /** A whole line: a mark (handed over, nothing shown) or text. */
  private line(line: string, newline: boolean): string {
    const mark = parseMarkLine(line);
    if (mark) {
      if (this.count++ < MAX_MARKS) this.onMark(mark);
      return '';
    }
    return newline ? `${line}\n` : line;
  }

  private show(text: string): string {
    if (!this.atStart) return text;
    const trimmed = text.replace(/^\s+/, '');
    if (trimmed) this.atStart = false;
    return trimmed;
  }
}

/** A finished reply without its mark lines (for a reply that was not streamed through a MarkStream). */
export function withoutMarks(reply: string): string {
  const stream = new MarkStream(() => {});
  return (stream.push(reply) + stream.end()).trim();
}
