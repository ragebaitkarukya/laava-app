/**
 * The marks on the screen right now, for ScreenInk to draw. One answer's marks at a time: a new answer that
 * marks the screen starts a fresh sheet, and the marks go when the screen under them moves, Esc is pressed,
 * or the user asks something else.
 */

import type { InkMark } from './place';

export interface InkState {
  /** Changes with every fresh sheet; marks for an older sheet are ignored. */
  sheet: number;
  marks: readonly InkMark[];
  /** The marks are fading away (then the sheet is empty). */
  fading: boolean;
}

/** How long marks take to fade when they are taken away. */
export const FADE_MS = 320;

type Listener = () => void;

class ScreenInkStore {
  private state: InkState = { sheet: 0, marks: [], fading: false };
  private listeners = new Set<Listener>();
  private fadeTimer: ReturnType<typeof setTimeout> | null = null;

  subscribe = (listener: Listener) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.state;

  /** A fresh, empty sheet; anything still on the screen goes at once. Returns the new sheet's number. */
  fresh(): number {
    this.stopFade();
    this.set({ sheet: this.state.sheet + 1, marks: [], fading: false });
    return this.state.sheet;
  }

  add(sheet: number, mark: InkMark): void {
    if (sheet !== this.state.sheet || this.state.fading) return;
    this.set({ ...this.state, marks: [...this.state.marks, mark] });
  }

  /** Fades the marks away (the screen moved, Esc, or a new question). */
  clear(): void {
    if (!this.state.marks.length || this.state.fading) return;
    const sheet = this.state.sheet + 1;
    this.set({ ...this.state, fading: true });
    this.fadeTimer = setTimeout(() => {
      this.fadeTimer = null;
      this.set({ sheet, marks: [], fading: false });
    }, FADE_MS);
  }

  private stopFade() {
    if (this.fadeTimer) clearTimeout(this.fadeTimer);
    this.fadeTimer = null;
  }

  private set(next: InkState) {
    this.state = next;
    for (const listener of this.listeners) listener();
  }
}

export const screenInk = new ScreenInkStore();
