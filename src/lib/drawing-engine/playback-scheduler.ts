/**
 * Laava SlipPad 2D: playback scheduler (the consumer half of the two-loop engine).
 *
 * Pure timing, no DOM: plays enqueued items one after another and reports the
 * active item's eased progress for a given timestamp. The producer may stall
 * at any point; when the queue runs dry the scheduler idles, and an item
 * enqueued later starts from zero at its arrival time instead of jumping ahead.
 * A late frame never skips items: the next item starts at that frame.
 * Pause freezes the timeline exactly; resume continues from the same progress.
 */

import { SLIPPAD_CONFIG, type SlipPadConfig } from './config.ts';

export interface PlaybackItem {
  durationMs: number;
}

export interface PlaybackFrame<T> {
  /** The item being drawn at this timestamp (and how long since it started), or null when idle. */
  active: { item: T; progress: number; elapsedMs: number } | null;
  /** Items that finished since the previous tick, in order. */
  completed: T[];
}

export type Easing = SlipPadConfig['timing']['easing'];

export const EASINGS: Record<Easing, (t: number) => number> = {
  linear: (t) => t,
  easeOutQuad: (t) => 1 - (1 - t) * (1 - t),
  easeOutCubic: (t) => 1 - (1 - t) ** 3,
  easeInOutQuad: (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
};

export class PlaybackScheduler<T extends PlaybackItem> {
  private queue: T[] = [];
  private activeStart = 0; // timeline ms
  private lastEnd = -Infinity; // timeline ms
  private pausedAt: number | null = null; // wall ms
  private pausedTotal = 0;

  constructor(
    private readonly ease: (t: number) => number = EASINGS[SLIPPAD_CONFIG.timing.easing],
    private readonly gapMs: number = SLIPPAD_CONFIG.timing.gapBetweenOpsMs
  ) {}

  get idle(): boolean {
    return this.queue.length === 0;
  }

  get paused(): boolean {
    return this.pausedAt !== null;
  }

  enqueue(items: readonly T[], now: number): void {
    if (items.length === 0) return;
    if (this.queue.length === 0) {
      // Idle: start at arrival, but never before the previous item's trailing gap.
      this.activeStart = Math.max(this.timeline(now), this.lastEnd + this.gapMs);
    }
    this.queue.push(...items);
  }

  tick(now: number): PlaybackFrame<T> {
    const t = this.timeline(now);
    const completed: T[] = [];

    while (this.queue.length > 0) {
      const item = this.queue[0];
      const end = this.activeStart + item.durationMs;
      if (t < end) {
        const elapsedMs = Math.max(0, t - this.activeStart);
        return { active: { item, progress: this.ease(elapsedMs / item.durationMs), elapsedMs }, completed };
      }
      completed.push(this.queue.shift()!);
      this.lastEnd = end;
      // A late frame delays the next item rather than skipping through it:
      // every stroke is drawn for its full duration.
      this.activeStart = Math.max(end + this.gapMs, t);
    }
    return { active: null, completed };
  }

  pause(now: number): void {
    if (this.pausedAt === null) this.pausedAt = now;
  }

  resume(now: number): void {
    if (this.pausedAt === null) return;
    this.pausedTotal += now - this.pausedAt;
    this.pausedAt = null;
  }

  /** Drops every queued item; the next tick reports nothing. */
  cancel(): void {
    this.queue = [];
    this.lastEnd = -Infinity;
  }

  private timeline(now: number): number {
    return (this.pausedAt ?? now) - this.pausedTotal;
  }
}
