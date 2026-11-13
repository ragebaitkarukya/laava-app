/**
 * One answer's marks on the screen, from the model's streaming reply to the pen.
 *
 * The reply goes through `push` piece by piece: mark lines are taken out (MarkStream) and each mark is found
 * on the screen and drawn as soon as its line is complete, while the rest of the reply streams into the chat.
 * Quoted words are found among the screen's words (exact boxes); a thing without words, or words the reader
 * did not see, is pointed at by a pointing model once the mark lines are over (ground.ts), all in one request.
 */

import { screenInk } from './ink';
import { locate } from './locate';
import type { Look } from './look';
import { MARKED_ON_SCREEN, MarkStream, type MarkRequest } from './marks';
import { placeMark, type Box, type InkMark, type PlaceContext } from './place';

export type PointAt = (things: readonly string[]) => Promise<(Box | null)[]>;

export class MarkSession {
  private readonly stream: MarkStream;
  private readonly sheet: number;
  private readonly ctx: PlaceContext;
  private readonly waiting: { id: string; mark: MarkRequest; thing: string }[] = [];
  private readonly placed: InkMark[] = [];
  /** What each placed mark was asked as, in the same order. */
  private readonly requests: MarkRequest[] = [];
  private readonly missed: MarkRequest[] = [];
  private pointing: Promise<void> = Promise.resolve();
  private count = 0;

  constructor(
    private readonly look: Look,
    private readonly pointAt: PointAt | null
  ) {
    this.sheet = screenInk.fresh();
    this.ctx = { words: look.words, taken: [], screen: look.screen };
    this.stream = new MarkStream((mark) => this.take(mark));
  }

  /** The screen's text as listed to the model. */
  get listing(): string {
    return this.look.listing;
  }

  /** A piece of the reply; returns what of it is to be shown in the chat. */
  push(delta: string): string {
    const shown = this.stream.push(delta);
    // The reply proper has begun: the mark lines are over, so what needs pointing at can be asked for now.
    if (shown) this.pointWaiting();
    return shown;
  }

  /** The reply has ended; returns the last of it to show. */
  end(): string {
    const shown = this.stream.end();
    this.pointWaiting();
    return shown;
  }

  /** Resolves once every mark has been placed or given up on. */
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
    const id = `ink-${this.sheet}-${this.count++}`;
    if (!mark.area) {
      const spans = locate(mark.target, mark.line, this.look.words);
      if (spans) return this.put(placeMark(id, mark.kind, { spans }, mark.note, this.ctx), mark);
    }
    // No words to go by, or the reader did not see these: the pointing model looks for it in the picture.
    this.waiting.push({ id, mark, thing: mark.area ? mark.target : `the text "${mark.target}"` });
  }

  private pointWaiting() {
    if (!this.waiting.length) return;
    const batch = this.waiting.splice(0);
    if (!this.pointAt) {
      this.missed.push(...batch.map((b) => b.mark));
      return;
    }
    const pointAt = this.pointAt;
    this.pointing = this.pointing.then(async () => {
      const boxes = await pointAt(batch.map((b) => b.thing)).catch(() => batch.map(() => null));
      batch.forEach(({ id, mark }, i) => {
        const box = boxes[i];
        if (box) this.put(placeMark(id, mark.kind, { box }, mark.note, this.ctx), mark);
        else this.missed.push(mark);
      });
    });
  }

  private put(ink: InkMark, mark: MarkRequest) {
    this.placed.push(ink);
    this.requests.push(mark);
    screenInk.add(this.sheet, ink);
  }
}
