/**
 * Laava SlipPad 2D: incremental NDJSON event stream.
 *
 * Turns arbitrarily fragmented model output into validated protocol events.
 * The stream stamps each line's envelope (`v`, `seq`, default `scene`), then
 * runs it through Stage A (schema/bounds) and Stage B (ids, references,
 * lifecycle). Rejected lines are reported and dropped; the stream keeps going.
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
const DEFAULT_SCENE = 'lesson';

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

    const stamped = this.stampEnvelope(line);
    if (typeof stamped !== 'string') {
      this.handlers.onIssue?.({ line, stage: 'A', errors: [stamped.error] });
      return;
    }

    const stageA = validateStageA(stamped);
    if (!stageA.valid) {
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

  /**
   * One stream cannot reorder or drop lines, so `v` and `seq` carry no
   * information from a model, only failure modes (gaps, typos). The stream
   * owns them: each line gets the next sequence number, and a rejected line
   * leaves no gap behind it.
   */
  private stampEnvelope(line: string): string | { error: string } {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (err) {
      return { error: `Invalid JSON: ${(err as Error).message}` };
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { error: 'Event line is not a JSON object' };
    }
    const fields = parsed as Record<string, unknown>;
    return JSON.stringify({
      ...fields,
      v: 1,
      scene: typeof fields.scene === 'string' ? fields.scene : DEFAULT_SCENE,
      seq: this.ctx.lastSeq + 1,
    });
  }
}
