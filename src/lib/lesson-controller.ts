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
import type { SlipPadEvent } from './drawing-engine/protocol';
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
