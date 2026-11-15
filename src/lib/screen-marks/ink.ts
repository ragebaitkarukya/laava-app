/**
 * The marks on the screen right now, for ScreenInk to draw, and the Vanish button that takes them away.
 *
 * Marks stay until the user clicks Vanish (owner, 2026-11-14: "only then"; not when the page scrolls, not on Esc,
 * not when another answer marks the screen: a new answer's marks join the ones already there). Vanish smudges and
 * fades them one after another, then the sheet is empty. A mark that arrives while they are vanishing waits and
 * starts the next sheet.
 *
 * Marks are about what is on the monitor they were made on. While AskLaava is on another monitor they are hidden, not
 * gone, and show again when it is back; an answer that marks another monitor starts a clean sheet there.
 */

import { placeVanishButton, type Box, type InkMark } from './place';

export interface InkState {
  /** Changes each time the screen is wiped clean. */
  sheet: number;
  /** Which monitor the marks are on (see screenKey in desktop-shell.ts): '' when not known. */
  screenKey: string;
  marks: readonly InkMark[];
  /** Where the Vanish button goes (blank space beside the marks), or null while there is nothing to vanish. */
  button: Box | null;
  /** Vanish was clicked: the marks are smudging away. */
  vanishing: boolean;
}

type Listener = () => void;

class ScreenInkStore {
  private state: InkState = { sheet: 0, screenKey: '', marks: [], button: null, vanishing: false };
  private listeners = new Set<Listener>();
  /** Marks that arrived while the others were vanishing, and the monitor they are on. */
  private waiting: InkMark[] = [];
  private waitingKey = '';
  /** The words on the screen when it was last looked at, and its size: the button keeps off both. */
  private screen: { words: readonly Box[]; w: number; h: number } = { words: [], w: 1920, h: 1080 };

  subscribe = (listener: Listener) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.state;

  /** What the screen looked like when the marks about to come were made (see MarkSession). */
  lookedAt(words: readonly Box[], size: { w: number; h: number }): void {
    this.screen = { words, ...size };
  }

  /** A mark made from a look at the monitor `screenKey` (by default, the one the marks already are on). */
  add(mark: InkMark, screenKey = this.state.screenKey): void {
    if (this.state.vanishing) {
      if (screenKey !== this.waitingKey) this.waiting = [];
      this.waiting.push(mark);
      this.waitingKey = screenKey;
      return;
    }
    // Marks of one monitor at a time: an answer that marks another one starts a clean sheet there.
    const joins = screenKey === this.state.screenKey || !this.state.marks.length;
    this.show(joins ? { ...this.state, screenKey, marks: [...this.state.marks, mark] } : { sheet: this.state.sheet + 1, screenKey, marks: [mark], button: null, vanishing: false });
  }

  /** The Vanish button was clicked. */
  vanish(): void {
    if (!this.state.marks.length || this.state.vanishing) return;
    this.set({ ...this.state, vanishing: true });
  }

  /** The smudge has finished: a clean screen (with anything that arrived meanwhile). */
  vanished(): void {
    if (!this.state.vanishing) return;
    const waiting = this.waiting;
    this.waiting = [];
    this.show({ sheet: this.state.sheet + 1, screenKey: this.waitingKey, marks: waiting, button: null, vanishing: false });
  }

  /** The marks as they now are, with the button moved to fit them. */
  private show(next: InkState) {
    const button = next.marks.length ? placeVanishButton(next.marks, this.screen.words, this.screen) : null;
    this.set({ ...next, button });
  }

  private set(next: InkState) {
    this.state = next;
    for (const listener of this.listeners) listener();
  }
}

export const screenInk = new ScreenInkStore();
