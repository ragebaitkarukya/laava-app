/**
 * One answer's marks on the screen, from the model's streaming reply to the pen.
 *
 * The reply goes through `push` piece by piece: mark lines are taken out (MarkStream) and each mark is found
 * on the screen and drawn as soon as its line is complete, while the rest of the reply streams into the chat.
 * Quoted words are found among the screen's words (exact boxes); a thing without words, or words the reader
 * did not see, is pointed at by a pointing model once the mark lines are over (ground.ts), all in one request.
 *
 * Notes are written once the mark lines are over too, all placed together (placeNotes): a note placed while
 * later marks were still unknown could end up beside one of them and read as its note.
 *
 * Marks already on the screen from earlier answers stay (only Vanish takes marks away): new ones join them and keep
 * clear of them.
 */

import { screenInk } from './ink';
import { locate } from './locate';
import type { Look } from './look';
import { MARKED_ON_SCREEN, MarkStream, type MarkRequest } from './marks';
import { boundsOf } from './locate';
import { placeLabels, placeNotes, placeStrokes, placeWords, type Box, type InkMark, type MarkTarget, type PendingLabel, type PendingNote, type PlaceContext } from './place';

export type PointAt = (things: readonly string[]) => Promise<(Box | null)[]>;

/** Every mark gets an id of its own, whichever answer it came from. */
let nextMark = 0;

export class MarkSession {
  private readonly stream: MarkStream;
  private readonly ctx: PlaceContext;
  private readonly waiting: { id: string; mark: MarkRequest; thing: string }[] = [];
  private readonly placed: InkMark[] = [];
  /** What each placed mark was asked as, in the same order. */
  private readonly requests: MarkRequest[] = [];
  private readonly missed: MarkRequest[] = [];
  /** Notes of marks already drawn, waiting for the mark lines to be over. */
  private readonly notes: PendingNote[] = [];
  private pointing: Promise<void> = Promise.resolve();

  constructor(
    private readonly look: Look,
    private readonly pointAt: PointAt | null
  ) {
    screenInk.lookedAt(look.words, look.screen);
    // What earlier answers left on the screen is kept clear of, like this answer's own marks.
    const already = screenInk.getSnapshot().marks;
    this.ctx = {
      words: look.words,
      taken: already.map((m) => m.bounds),
      marks: already.filter((m) => m.kind !== 'note').map((m) => ({ covers: m.bounds, marked: m.bounds })),
      screen: look.screen,
    };
    this.stream = new MarkStream((mark) => this.take(mark));
  }

  /** The screen's text as listed to the model. */
  get listing(): string {
    return this.look.listing;
  }

  /** A piece of the reply; returns what of it is to be shown in the chat. */
  push(delta: string): string {
    const shown = this.stream.push(delta);
    // The reply proper has begun: the mark lines are over, so what needs pointing at can be asked for, and then
    // the notes written.
    if (shown) this.marksOver();
    return shown;
  }

  /**
   * Finds and draws now whatever is waiting to be pointed at, with its note, instead of when the reply ends. A
   * spoken lesson calls it after each mark: its marks belong to the words being said, and one the reader could not
   * match used to appear only after the whole lesson had been spoken (owner, 2026-11-17).
   */
  flush(): void {
    this.marksOver();
  }

  /** The reply has ended; returns the last of it to show. */
  end(): string {
    const shown = this.stream.end();
    this.marksOver();
    return shown;
  }

  /** Resolves once every mark has been placed or given up on, and every note written. */
  async settled(): Promise<{ placed: readonly InkMark[]; missed: readonly MarkRequest[] }> {
    await this.pointing;
    return { placed: this.placed, missed: this.missed };
  }

  /** What was marked, in words, for the models that see this answer afterwards (the SlipPad). */
  summary(): string {
    if (!this.requests.length) return '';
    return `${MARKED_ON_SCREEN} ${this.requests.map((r) => `${r.kind} "${r.target}"${r.note ? ` (${r.note})` : ''}`).join('; ')}.`;
  }

  private take(mark: MarkRequest) {
    const id = `ink-${nextMark++}`;
    if (mark.kind === 'write') {
      // Words to write, in blank space; beside the line the model named, when it named one.
      const line = mark.line === null ? [] : this.look.words.filter((w) => w.line === mark.line);
      const ink = placeWords(id, mark.target, line.length ? boundsOf(line) : null, this.ctx);
      this.placed.push(ink);
      this.requests.push(mark);
      screenInk.add(ink, this.look.screenKey);
      return;
    }
    // A label names a part of a picture: always found by the pointing model, whatever the model said it was.
    if (mark.kind === 'label') {
      this.waiting.push({ id, mark, thing: mark.target });
      return;
    }
    if (!mark.area) {
      const spans = locate(mark.target, mark.line, this.look.words);
      if (spans) return this.put(id, mark, { spans });
    }
    // No words to go by, or the reader did not see these: the pointing model looks for it in the picture.
    this.waiting.push({ id, mark, thing: mark.area ? mark.target : `the text "${mark.target}"` });
  }

  /** Points at what is waiting for it (one request), then writes every note not yet written. */
  private marksOver() {
    if (!this.waiting.length && !this.notes.length) return;
    const batch = this.waiting.splice(0);
    const pointAt = this.pointAt;
    if (batch.length && !pointAt) this.missed.push(...batch.map((b) => b.mark));
    this.pointing = this.pointing.then(async () => {
      if (batch.length && pointAt) {
        // Labels go beside the picture they name, so the picture itself is looked for with its parts.
        const labelled = batch.some((b) => b.mark.kind === 'label');
        const things = batch.map((b) => b.thing);
        if (labelled) things.push('the whole picture or figure that those parts belong to, all of it');
        const boxes = await pointAt(things).catch(() => things.map(() => null));
        const labels: { label: PendingLabel; mark: MarkRequest }[] = [];
        batch.forEach(({ id, mark }, i) => {
          const box = boxes[i];
          if (!box) this.missed.push(mark);
          else if (mark.kind === 'label') labels.push({ label: { id, text: mark.note ?? mark.target.slice(0, 32), part: box }, mark });
          else this.put(id, mark, { box });
        });
        placeLabels(labels.map((l) => l.label), labelled ? boxes[batch.length] : null, this.ctx).forEach((ink, i) => {
          this.placed.push(ink);
          this.requests.push(labels[i].mark);
          screenInk.add(ink, this.look.screenKey);
        });
      }
      const notes = this.notes.splice(0);
      for (const note of notes.length ? placeNotes(notes, this.ctx) : []) screenInk.add(note, this.look.screenKey);
    });
  }

  private put(id: string, mark: MarkRequest, target: MarkTarget) {
    if (mark.kind === 'write' || mark.kind === 'label') return; // placed by take() and placeLabels, never round a target
    const { mark: ink, note } = placeStrokes(id, mark.kind, target, mark.note, this.ctx);
    this.placed.push(ink);
    this.requests.push(mark);
    if (note) this.notes.push(note);
    screenInk.add(ink, this.look.screenKey);
  }
}
