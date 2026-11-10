/**
 * Laava SlipPad 2D: incremental NDJSON event stream.
 *
 * Turns arbitrarily fragmented model output into validated protocol events.
 * Every complete line runs through Stage A (schema/bounds) and Stage B
 * (sequence, ids, references, lifecycle). Rejected lines are reported and
 * dropped; the stream keeps going.
 */

import type { SlipPadEvent } from './protocol.ts';
import { ValidationContext, validateStageA, validateStageB } from './pipeline-validator.ts';

export interface StreamIssue {
  line: string;
  stage: 'A' | 'B';
  errors: string[];
}

export interface EventStreamHandlers {
  onEvent: (event: SlipPadEvent) => void;
  onIssue?: (issue: StreamIssue) => void;
}

/** Models occasionally wrap NDJSON in markdown fences; those lines carry no events. */
const FENCE_LINE = /^```/;

export class SlipPadEventStream {
  private buffer = '';
  private readonly ctx = new ValidationContext();

  constructor(private readonly handlers: EventStreamHandlers) {}

  push(chunk: string): void {
    this.buffer += chunk;
    let newline = this.buffer.indexOf('\n');
    while (newline !== -1) {
      this.processLine(this.buffer.slice(0, newline));
      this.buffer = this.buffer.slice(newline + 1);
      newline = this.buffer.indexOf('\n');
    }
  }

  /** Flushes a trailing line that arrived without a final newline. */
  end(): void {
    const rest = this.buffer;
    this.buffer = '';
    this.processLine(rest);
  }

  private processLine(raw: string): void {
    const line = raw.trim();
    if (!line || FENCE_LINE.test(line)) return;

    const stageA = validateStageA(line);
    if (!stageA.valid) {
      // The line still occupied a sequence slot; consume it so one bad line
      // does not make Stage B reject every event after it as out of order.
      this.consumeSeqOf(line);
      this.handlers.onIssue?.({ line, stage: 'A', errors: stageA.errors });
      return;
    }

    const event = stageA.event!;
    const stageB = validateStageB(event, this.ctx);
    if (!stageB.valid) {
      this.handlers.onIssue?.({ line, stage: 'B', errors: stageB.errors });
      return;
    }

    this.handlers.onEvent(event);
  }

  private consumeSeqOf(line: string): void {
    const match = line.match(/"seq"\s*:\s*(\d+)/);
    if (!match) return;
    const seq = Number(match[1]);
    if (seq === this.ctx.lastSeq + 1) this.ctx.lastSeq = seq;
  }
}
