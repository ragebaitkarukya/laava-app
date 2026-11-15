/**
 * Owns the live lesson for the SlipPad card as an external store, so a lesson
 * update re-renders only the components that read it (the card and its job
 * status) instead of the whole companion.
 *
 * Events are published at visible boundaries (group.commit, chips.add,
 * scene.end), once per beat rather than once per streamed line. Starting a new
 * lesson aborts the previous one; the previous drawing stays on screen until
 * the new lesson's first group commits, and stays if the model declines.
 */

import { streamLesson, type LessonResult, type LessonTurn } from './lesson-stream';
import { SlipPadEventSchema, type SlipPadEvent } from './drawing-engine/protocol';
import { decideSketch } from './presentation-policy';

/** running: request in flight, nothing drawn yet; drawing: groups arriving. */
/** running: deciding whether to draw (most questions get no drawing); sketching: certain, the first strokes are on their way; drawing: on the card. */
export type LessonStatus = 'idle' | 'running' | 'sketching' | 'drawing' | 'done' | 'declined' | 'failed' | 'cancelled';

export interface LessonSnapshot {
  /** Increments per lesson; a job card is keyed by it. */
  id: number;
  status: LessonStatus;
  question: string;
  /** The first card's title once the model has sent one. */
  title: string | null;
  /** The cards on screen (from the latest lesson that drew anything), each with its own events. */
  cards: readonly LessonCard[];
  /** Safe, user-facing message when status is 'failed'. */
  error: string | null;
}

export interface LessonCard {
  /** Scene id from the compiler (card-1, card-2...). */
  scene: string;
  title: string;
  events: readonly SlipPadEvent[];
}

const PUBLISH_ON = new Set<SlipPadEvent['t']>(['group.commit', 'chips.add', 'scene.end']);

/** Lines of notes on one SlipPad page (a 1000 x 600 card, 72 px apart under its title strip). */
export const NOTES_PER_PAGE = 7;
/** The longest note line: a longer note is written over two or more lines, broken between words. */
const NOTE_CHARS = 56;

/** A note broken into lines that fit the page. */
export function wrapNote(text: string): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.replace(/\s+/g, ' ').trim().split(' ')) {
    if (line && (line + ' ' + word).length > NOTE_CHARS) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line.slice(0, 80));
  return out;
}

/** Teach mode's SlipPad: `write` puts a note on it (taking `ms` to write); `end` says the lesson is over. */
export interface NotesPad {
  write(text: string, ms: number): void;
  end(): void;
}

const INITIAL: LessonSnapshot = { id: 0, status: 'idle', question: '', title: null, cards: [], error: null };

/** A stand-in for the model that writes the given lines, a few at a time, as a model streams them. */
function replayLines(lines: readonly string[]) {
  return (async (request: { onDelta: (delta: string) => void; signal?: AbortSignal }) => {
    let text = '';
    for (const line of lines) {
      if (request.signal?.aborted) break;
      text += `${line}\n`;
      request.onDelta(`${line}\n`);
      await new Promise((settle) => setTimeout(settle, 140));
    }
    return text;
  }) as never;
}

export class LessonController {
  private snapshot: LessonSnapshot = INITIAL;
  private readonly listeners = new Set<() => void>();
  private abort: AbortController | null = null;

  constructor(private readonly stream: typeof streamLesson = streamLesson) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): LessonSnapshot => this.snapshot;

  private lastHistory: readonly LessonTurn[] | null = null;
  private lastSeen: string | undefined;
  private lastTurn: string | undefined;

  /**
   * Starts a sketch for the latest message, unless the presentation policy
   * says this message gets none (then nothing changes, and a sketch already
   * in progress keeps going).
   */
  /**
   * `replay`: the drawing's lines already written (the introduction's heart): drawn exactly as a model's would be, with no model asked.
   * `turn`: the id of what the user said, with which the sketch is counted (one agent task when it draws).
   */
  start(history: readonly LessonTurn[], seen?: string, replay?: readonly string[], turn?: string): void {
    const question = history[history.length - 1]?.content ?? '';
    const { intent } = decideSketch(question);
    if (intent === 'no-draw') return;

    this.cancel();
    this.lastHistory = history;
    this.lastSeen = seen;
    this.lastTurn = turn;
    const controller = new AbortController();
    this.abort = controller;
    const id = this.snapshot.id + 1;
    this.update({ id, status: 'running', question, title: null, error: null });

    const cards: { scene: string; title: string; events: SlipPadEvent[] }[] = [];
    const current = () => this.snapshot.id === id && !controller.signal.aborted;

    this.stream(history, {
      signal: controller.signal,
      intent,
      seen,
      turn,
      ...(replay ? { complete: replayLines(replay) } : {}),
      onCommitted: (title) => {
        if (current() && this.snapshot.status === 'running') this.update({ status: 'sketching', ...(title ? { title } : {}) });
      },
      onEvent: (event) => {
        if (!current()) return;
        let card = cards.find((c) => c.scene === event.scene);
        if (!card) {
          card = { scene: event.scene, title: event.t === 'scene.begin' ? event.title : '', events: [] };
          cards.push(card);
        }
        card.events.push(event);
        if (event.t === 'scene.begin' && this.snapshot.title === null) this.update({ title: event.title });
        if (PUBLISH_ON.has(event.t)) this.update({ status: 'drawing', cards: cards.map((c) => ({ ...c, events: [...c.events] })) });
      },
    })
      .then((result: LessonResult) => {
        if (!current()) return;
        logResult(result);
        const declined = result.attempts[result.attempts.length - 1]?.outcome === 'declined';
        if (result.drew) this.update({ status: 'done' });
        else if (declined) this.update({ status: 'declined' });
        else this.update({ status: 'failed', error: "Couldn't draw this one. The model service didn't return a usable sketch." });
      })
      .catch((err: Error) => {
        if (!current()) return;
        console.warn('[SlipPad] lesson stream failed:', err.message);
        this.update({ status: 'failed', error: "Couldn't draw this one. The model service didn't respond." });
      });
  }

  /** Runs the last sketch request again (a new lesson id; nothing from the old attempt is reused). */
  retry(): void {
    // The same turn: a sketch tried again is not counted twice.
    if (this.lastHistory) this.start(this.lastHistory, this.lastSeen, undefined, this.lastTurn);
  }

  /**
   * A lesson's notes (teach mode): written on the SlipPad a line at a time, as the lesson says them, at the pace
   * given; a full page is followed by a new SlipPad (owner, 2026-11-16: "when the slip pad finishes, a new slip pad
   * comes"). No model is asked here: the lesson's own model wrote the notes.
   */
  notes(title: string, question: string): NotesPad {
    this.cancel();
    const controller = new AbortController();
    this.abort = controller;
    const id = this.snapshot.id + 1;
    this.update({ id, status: 'drawing', question, title, cards: [], error: null });
    const cards: { scene: string; title: string; events: SlipPadEvent[] }[] = [];
    let line = NOTES_PER_PAGE;
    let seq = 0;
    let n = 0;
    const current = () => this.snapshot.id === id && !controller.signal.aborted;
    const add = (scene: string, event: Record<string, unknown>) => {
      const parsed = SlipPadEventSchema.parse({ v: 1, scene, seq: seq++, ...event });
      cards.find((c) => c.scene === scene)!.events.push(parsed);
    };
    const publish = () => this.update({ cards: cards.map((c) => ({ ...c, events: [...c.events] })) });
    return {
      write: (text, ms) => {
        if (!current()) return;
        for (const piece of wrapNote(text)) {
          if (line >= NOTES_PER_PAGE) {
            const scene = `notes-${id}-${cards.length + 1}`;
            const page = cards.length ? `${title} (${cards.length + 1})` : title;
            cards.push({ scene, title: page, events: [] });
            add(scene, { t: 'scene.begin', title: page });
            line = 0;
          }
          const scene = cards[cards.length - 1].scene;
          const group = `n${++n}`;
          add(scene, { t: 'group.begin', group, beat: n });
          add(scene, { t: 'object.add', group, obj: { type: 'text', id: group, role: 'primary', at: [64, 96 + line * 72], text: piece, px: 30, ms: Math.round(ms * (piece.length / Math.max(1, text.length))) } });
          add(scene, { t: 'group.commit', group, ids: [group] });
          line++;
        }
        publish();
      },
      end: () => {
        if (!current()) return;
        this.abort = null;
        this.update({ status: 'done' });
      },
    };
  }

  /** Removes the SlipPads for good (closed from the chat): stopped if running, and gone from the screen and the chat. */
  clear(): void {
    this.abort?.abort();
    this.abort = null;
    this.update({ status: 'idle', title: null, cards: [], error: null });
  }

  /** Stops the running lesson; whatever was already drawn stays on the card. */
  cancel(): void {
    if (!this.abort) return;
    this.abort.abort();
    this.abort = null;
    if (this.snapshot.status === 'running' || this.snapshot.status === 'sketching' || this.snapshot.status === 'drawing') this.update({ status: 'cancelled' });
  }

  private update(patch: Partial<LessonSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }
}

function logResult(result: LessonResult): void {
  (globalThis as { __lastLessonResult?: LessonResult }).__lastLessonResult = result;
  console.info('[SlipPad] lesson stream finished', {
    drew: result.drew,
    events: result.events,
    rejectedLines: result.issues.filter((i) => i.stage !== 'repair').length,
    repairedLines: result.issues.filter((i) => i.stage === 'repair').length,
    attempts: result.attempts.map((a) => `${a.model}:${a.outcome}:${Math.round(a.ms)}ms`).join(' -> '),
    ...result.timings,
  });
  if (result.issues.length > 0) console.warn('[SlipPad] lesson line issues', result.issues);
}
