/**
 * Laava SlipPad 2D: incremental NDJSON event stream.
 *
 * Turns arbitrarily fragmented model output into validated protocol events.
 * The stream stamps each line's envelope (`v`, `seq`, default `scene`),
 * applies meaning-preserving repairs (see model-line-repair.ts), then runs it through Stage A (schema/bounds) and Stage B (ids, references,
 * lifecycle). Rejected lines are reported and dropped; the stream keeps going.
 */

import type { SlipPadEvent } from './protocol.ts';
import { ValidationContext, validateStageA, validateStageB } from './pipeline-validator.ts';
import { repairModelLine } from './model-line-repair.ts';

export interface StreamIssue {
  line: string;
  /** 'repair': the line was kept after a meaning-preserving fix; 'A'/'B': the line was dropped. */
  stage: 'A' | 'B' | 'repair';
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
    if ('error' in stamped) {
      this.handlers.onIssue?.({ line, stage: 'A', errors: [stamped.error] });
      return;
    }
    if (stamped.repairs.length > 0) this.handlers.onIssue?.({ line, stage: 'repair', errors: stamped.repairs });

    const { valid, errors, event } = validateStageA(stamped.json);
    if (!valid || !event) {
      this.handlers.onIssue?.({ line, stage: 'A', errors });
      return;
    }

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
  private stampEnvelope(line: string): { json: string; repairs: string[] } | { error: string } {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (err) {
      return { error: `Invalid JSON: ${(err as Error).message}` };
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { error: 'Event line is not a JSON object' };
    }
    const { fields, repairs } = repairModelLine(parsed as Record<string, unknown>);
    const json = JSON.stringify({
      ...fields,
      v: 1,
      scene: typeof fields.scene === 'string' ? fields.scene : DEFAULT_SCENE,
      seq: this.ctx.lastSeq + 1,
    });
    return { json, repairs };
  }
}
