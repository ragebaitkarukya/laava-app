/**
 * Live lesson stream: asks the model for SlipPad protocol NDJSON and pipes it,
 * line by line and validated, to the caller while the response is still
 * arriving. Runs alongside the chat reply. The model itself decides whether
 * a drawing helps; when it does not, it answers NONE and no event is emitted.
 */

import { brainService } from './freellmapi';
import { SLIPPAD_CONFIG } from './drawing-engine/config';
import { SlipPadEventStream, type StreamIssue } from './drawing-engine/event-stream';
import type { SlipPadEvent } from './drawing-engine/protocol';
import type { SketchIntent } from './presentation-policy';

const { canvas, limits } = SLIPPAD_CONFIG;

export const LESSON_SYSTEM_PROMPT = `You are Laava SlipPad's lesson drawer. You draw short visual lessons on a ${canvas.w}x${canvas.h} card while Laava explains in chat.

First decide: would a diagram make the user's latest message clearer (a concept, mechanism, structure, process, comparison, proof, graph, or anything they ask to see drawn)? If not (greetings, small talk, opinions, plain facts, code-only edits), output exactly the single word NONE and stop.

Otherwise output ONLY newline-delimited JSON, one event per line, no markdown fences, no prose.

Events, in this order:
{"t":"scene.begin","title":"<= ${limits.maxTitleLength} chars"}
{"t":"group.begin","group":"g1","beat":1}
{"t":"object.add","group":"g1","obj":{...}}
{"t":"constraint.add","group":"g1","c":{"type":"label","target":"<object id or anchor>","text":"<= 4 words","side":"auto"}}
{"t":"narration.add","beat":1,"text":"one spoken sentence, <= ${limits.maxNarrationLength} chars"}
{"t":"group.commit","group":"g1","ids":["<every object id added in g1>"]}
... 3 to 6 beats, one group per beat, each group committed before the next group.begin ...
{"t":"chips.add","options":["2 or 3 follow-up topics, <= 40 chars each"]}
{"t":"scene.end"}

Objects (ids: lowercase snake_case like in_1 or hidden_box, unique in the scene; role is one of primary, secondary, output, error, structure, context, emphasis):
{"type":"text","id":"t1","role":"primary","at":[x,y],"text":"<= ${limits.maxTextChars} chars","size":"h1"|"h2"|"label"|"note","anchor":"start"|"middle"|"end"}
{"type":"rect","id":"r1","role":"primary","at":[x,y],"size":[w,h],"radius":8,"fill":false,"text":"optional centered text"}
{"type":"ellipse","id":"e1","role":"primary","center":[x,y],"rx":20,"ry":20,"fill":true}
{"type":"line","id":"l1","role":"context","from":[x,y] or "r1.e","to":[x,y] or "e1.w","arrow":"none"|"end","width":2}
{"type":"polygon","id":"p1","role":"structure","points":[[x,y],[x,y],[x,y]],"fill":false}
{"type":"polyline","id":"pl1","role":"primary","points":[[x,y],[x,y]]}
{"type":"path","id":"c1","role":"primary","d":"M x y L x y Q x y x y","width":2}

Anchors for line endpoints and label targets: "<id>" (center), "<id>.n/.s/.e/.w" (rect and ellipse sides), "<id>.v<i>" (polygon vertex), "<id>.e<i>" (polygon edge midpoint), "<line id>.mid".

Layout rules:
- Keep every coordinate inside x 40..${canvas.w - 40}, y 70..${canvas.h - 40}. The top 60 px hold the card title; start the h1 heading at y >= 80.
- At most ${limits.maxObjectsPerGroup} objects per group and 60 in the scene. Lay groups out left to right or top to bottom so nothing overlaps.
- Geometry must be exact: compute right angles, equal lengths and plotted points; do not eyeball them.
- Labels are short (<= 4 words). Put longer explanations in narration, not on the card.`;

export interface LessonTurn {
  role: 'user' | 'assistant';
  content: string;
}

export type AttemptOutcome = 'drew' | 'declined' | 'empty' | 'no-first-event' | 'failed' | 'partial';

export interface LessonAttempt {
  model: string;
  outcome: AttemptOutcome;
  ms: number;
  error?: string;
}

export interface LessonResult {
  /** True when at least one group was committed (the card has something to show). */
  drew: boolean;
  events: number;
  issues: StreamIssue[];
  /** Every model tried, in order, and how each attempt ended. */
  attempts: LessonAttempt[];
  /** performance.now() deltas from request start, in ms; null when the milestone never happened. */
  timings: { firstEventMs: number | null; firstCommitMs: number | null; totalMs: number };
}

/**
 * Tried in order. Measured 2026-11-10 through the local proxy with this
 * prompt: qwen3.8-27b streamed its first token at 321 ms (but the free Groq
 * tier allows ~1,000 output tokens/min and the proxy's OVH route sometimes
 * returns empty completions); "auto" produced a good lesson in 2.8 s once,
 * and once was routed to a provider that returned nothing for 36.2 s.
 */
export const LESSON_MODELS = ['qwen3.8-27b', 'auto'] as const;

/**
 * An attempt that has produced no valid event by this point is abandoned for
 * the next model. Good attempts produced their first event in 363-524 ms;
 * failing ones ran 17-37 s before ending empty.
 */
export const FIRST_EVENT_DEADLINE_MS = 6000;

/**
 * Groq's free tier allows 1,000 output tokens per minute and rejects any
 * request whose max_tokens exceeds that outright (429 "Requested 3000"), which
 * pushed every lesson onto providers that returned empty completions.
 */
export const LESSON_MAX_TOKENS = 900;

/** How many prior turns give the drawer enough context for follow-ups like "draw that". */
const CONTEXT_TURNS = 4;

type Complete = (request: Parameters<typeof brainService.streamCompletion>[0]) => Promise<string>;

class DeadlineExceeded extends Error {
  name = 'DeadlineExceeded';
}

export async function streamLesson(
  history: readonly LessonTurn[],
  options: {
    signal?: AbortSignal;
    onEvent: (event: SlipPadEvent) => void;
    /** 'must-draw': the user explicitly asked for a drawing, so NONE is not an acceptable answer. */
    intent?: SketchIntent;
    /** The completion transport; defaults to the quota-gated brain service. */
    complete?: Complete;
  }
): Promise<LessonResult> {
  const complete: Complete = options.complete ?? ((request) => brainService.streamCompletion(request));
  const t0 = performance.now();
  const issues: StreamIssue[] = [];
  const attempts: LessonAttempt[] = [];
  let events = 0;
  let firstEventMs: number | null = null;
  let firstCommitMs: number | null = null;

  const mustDraw = options.intent === 'must-draw';
  const messages = lessonMessages(history, mustDraw);

  for (const model of LESSON_MODELS) {
    const attemptStart = performance.now();
    const controller = new AbortController();
    const abortOnOuter = () => controller.abort();
    options.signal?.addEventListener('abort', abortOnOuter);
    let attemptEvents = 0;
    let text = '';

    const stream = new SlipPadEventStream({
      onEvent: (event) => {
        attemptEvents++;
        events++;
        firstEventMs ??= performance.now() - t0;
        if (event.t === 'group.commit') firstCommitMs ??= performance.now() - t0;
        options.onEvent(event);
      },
      onIssue: (issue) => {
        if (issue.line !== 'NONE') issues.push(issue);
      },
    });

    const deadline = setTimeout(() => {
      if (attemptEvents === 0) controller.abort(new DeadlineExceeded());
    }, FIRST_EVENT_DEADLINE_MS);

    const record = (outcome: AttemptOutcome, error?: string) =>
      attempts.push({ model, outcome, ms: performance.now() - attemptStart, ...(error ? { error } : {}) });

    try {
      await complete({
        model,
        temperature: 0.2,
        maxTokens: LESSON_MAX_TOKENS,
        signal: controller.signal,
        messages,
        onDelta: (delta) => {
          text += delta;
          stream.push(delta);
        },
      });
      stream.end();
      if (attemptEvents > 0) {
        record(firstCommitMs !== null ? 'drew' : 'partial');
        break;
      }
      if (text.trim().startsWith('NONE')) {
        record('declined');
        // The model chose not to draw: that is an answer, unless the user asked for a drawing.
        if (!mustDraw) break;
        continue;
      }
      record('empty');
    } catch (err) {
      if (options.signal?.aborted) throw err;
      if (controller.signal.reason instanceof DeadlineExceeded) {
        record('no-first-event');
      } else {
        record(attemptEvents > 0 ? 'partial' : 'failed', (err as Error).message);
        if (attemptEvents > 0) break; // never splice a second model's scene onto a partial one
      }
    } finally {
      clearTimeout(deadline);
      options.signal?.removeEventListener('abort', abortOnOuter);
    }
  }

  return {
    drew: firstCommitMs !== null,
    events,
    issues,
    attempts,
    timings: { firstEventMs, firstCommitMs, totalMs: performance.now() - t0 },
  };
}

const MUST_DRAW_NOTE = '\n\n(The user explicitly asked for a drawing. Draw it; do not answer NONE.)';

function lessonMessages(history: readonly LessonTurn[], mustDraw: boolean) {
  const recent = history.slice(-CONTEXT_TURNS);
  const latest = recent[recent.length - 1];
  const context = recent
    .slice(0, -1)
    .map((turn) => `${turn.role}: ${turn.content}`)
    .join('\n');
  return [
    { role: 'system' as const, content: LESSON_SYSTEM_PROMPT },
    {
      role: 'user' as const,
      content:
        (context ? `Conversation so far:\n${context}\n\nLatest message: ${latest?.content ?? ''}` : latest?.content ?? '') +
        (mustDraw ? MUST_DRAW_NOTE : ''),
    },
  ];
}
