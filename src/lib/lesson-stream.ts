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

export interface LessonResult {
  /** True when at least one group was committed (the card has something to show). */
  drew: boolean;
  events: number;
  issues: StreamIssue[];
  /** performance.now() deltas from request start, in ms; null when the milestone never happened. */
  timings: { firstEventMs: number | null; firstCommitMs: number | null; totalMs: number };
}

/**
 * Measured 2026-11-10 through the local proxy, same lesson prompt: "auto" was
 * routed to dots-3-note-preview and returned 0 chars after 36.2 s;
 * qwen3.8-27b gave its first token at 321 ms and finished in 3.05 s.
 */
const LESSON_MODEL = 'qwen3.8-27b';

/** How many prior turns give the drawer enough context for follow-ups like "draw that". */
const CONTEXT_TURNS = 4;

export async function streamLesson(
  history: readonly LessonTurn[],
  options: { signal?: AbortSignal; onEvent: (event: SlipPadEvent) => void }
): Promise<LessonResult> {
  const t0 = performance.now();
  const issues: StreamIssue[] = [];
  let events = 0;
  let firstEventMs: number | null = null;
  let firstCommitMs: number | null = null;

  const stream = new SlipPadEventStream({
    onEvent: (event) => {
      events++;
      firstEventMs ??= performance.now() - t0;
      if (event.t === 'group.commit') firstCommitMs ??= performance.now() - t0;
      options.onEvent(event);
    },
    onIssue: (issue) => {
      if (issue.line !== 'NONE') issues.push(issue); // NONE is the model declining to draw
    },
  });

  const recent = history.slice(-CONTEXT_TURNS);
  const latest = recent[recent.length - 1];
  const context = recent
    .slice(0, -1)
    .map((turn) => `${turn.role}: ${turn.content}`)
    .join('\n');

  await brainService.streamCompletion({
    model: LESSON_MODEL,
    temperature: 0.2,
    maxTokens: 3000,
    signal: options.signal,
    messages: [
      { role: 'system', content: LESSON_SYSTEM_PROMPT },
      {
        role: 'user',
        content: context ? `Conversation so far:\n${context}\n\nLatest message: ${latest?.content ?? ''}` : latest?.content ?? '',
      },
    ],
    onDelta: (delta) => stream.push(delta),
  });
  stream.end();

  return {
    drew: firstCommitMs !== null,
    events,
    issues,
    timings: { firstEventMs, firstCommitMs, totalMs: performance.now() - t0 },
  };
}
