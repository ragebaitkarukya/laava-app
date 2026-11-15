/**
 * Live 3D: asks a model for a scene (prompt.ts) and hands each line over, checked (protocol.ts), while the answer is
 * still arriving, so the model builds part by part on the card. Models are tried in order: one that has written
 * nothing in time is passed over for the next; one cut off part-way is asked for the rest (a provider sometimes ends
 * a long stream early); what is built is never mixed with a second model's scene.
 */

import { brainService } from '../freellmapi';
import type { ModelRoute } from '../model-routes';
import { screenNote } from '../lesson-stream';
import { SceneStream, type LineIssue, type SceneLine } from './protocol';
import { scene3dPrompt } from './prompt';
import { offSubjectNote, onSubject } from '../on-subject';

/**
 * Gemini first: it writes long, exact JSON fast with reasoning off (the SlipPad's drawings, model-routes.ts). A scene
 * is 20 to 60 lines of 100 to 200 characters: about 2,000 to 4,000 tokens.
 */
// 2026-11-15: 3.6 and 3.5 took 12.7 s to write their first word, past FIRST_WORD_MS, so a build first lost 18 s to
// them ("it took time", owner); 3 Flash starts in under 2 s.
export const SCENE3D_ROUTES: readonly ModelRoute[] = [
  { model: 'gemini-3-flash-preview', maxTokens: 8000, reasoningEffort: 'none' },
  { model: 'gemini-3.6-flash', maxTokens: 8000, reasoningEffort: 'none' },
  { model: 'gemini-3.5-flash', maxTokens: 8000, reasoningEffort: 'none' },
  { model: 'gpt-oss-120b', maxTokens: 6000 },
];

/** A model that has written nothing by then is passed over. */
const FIRST_WORD_MS = 9000;
/** How many times a scene cut off part-way is asked to go on. */
const MAX_CONTINUATIONS = 2;
const CONTINUE_NOTE = 'You were cut off. Go on from the next line: write the lines that are still missing, ending with the done line. Do not repeat a line you have already written, and write nothing else.';
/** How many earlier turns of the conversation the builder hears. */
const CONTEXT_TURNS = 4;

export interface SceneTurn {
  role: 'user' | 'assistant';
  content: string;
}

type Complete = (request: Parameters<typeof brainService.streamCompletion>[0]) => Promise<string>;

export interface SceneResult {
  /** At least one part was built. */
  built: boolean;
  model: string | null;
  issues: LineIssue[];
  attempts: { model: string; outcome: 'built' | 'silent' | 'empty' | 'failed' | 'off-subject'; ms: number; error?: string }[];
}

const BUILD_NOTE = '\n\n(Build it in 3D.)';

export function sceneMessages(history: readonly SceneTurn[], seen?: string) {
  const recent = history.slice(-CONTEXT_TURNS);
  const latest = recent[recent.length - 1]?.content ?? '';
  const context = recent
    .slice(0, -1)
    .map((turn) => `${turn.role}: ${turn.content}`)
    .join('\n');
  const asked = (context ? `Conversation so far:\n${context}\n\nLatest message: ${latest}` : latest) + (seen ? screenNote(seen) : '');
  return [
    { role: 'system' as const, content: scene3dPrompt(asked) },
    { role: 'user' as const, content: asked + BUILD_NOTE },
  ];
}

export async function streamScene(
  history: readonly SceneTurn[],
  options: { onLine: (line: SceneLine) => void; signal?: AbortSignal; seen?: string; turn?: string; complete?: Complete }
): Promise<SceneResult> {
  const complete: Complete = options.complete ?? ((request) => brainService.streamCompletion(request));
  let messages = sceneMessages(history, options.seen);
  // What the model must be of (on-subject.ts), in the user's words only: a scene titled otherwise is stopped and asked
  // for again once.
  const asked = messages[1].content.replace(BUILD_NOTE, '');
  let corrected = false;
  const result: SceneResult = { built: false, model: null, issues: [], attempts: [] };

  for (let r = 0; r < SCENE3D_ROUTES.length; r++) {
    const route = SCENE3D_ROUTES[r];
    if (options.signal?.aborted) break;
    const started = performance.now();
    const controller = new AbortController();
    const stop = () => controller.abort();
    options.signal?.addEventListener('abort', stop);
    let text = '';
    let parts = 0;
    let ended = false;
    let offSubject = false;
    const stream = new SceneStream((line) => {
      if (offSubject) return;
      if (line.t === 'scene' && !corrected && !onSubject(line.title, asked)) {
        offSubject = true;
        controller.abort(new Error(`off subject: ${line.title}`));
        return;
      }
      if (line.t === 'part') parts++;
      if (line.t === 'done') ended = true;
      options.onLine(line);
    });
    const silent = setTimeout(() => !text && controller.abort(), FIRST_WORD_MS);
    const record = (outcome: SceneResult['attempts'][number]['outcome'], error?: string) =>
      result.attempts.push({ model: route.model, outcome, ms: Math.round(performance.now() - started), ...(error ? { error } : {}) });
    try {
      for (let round = 0; ; round++) {
        try {
          await complete({
            model: route.model,
            // Building is one agent task, like a sketch (the route decides from the answer), tied to what was asked.
            sketch: true,
            turn: options.turn,
            temperature: 0.6,
            maxTokens: route.maxTokens,
            reasoningEffort: route.reasoningEffort,
            signal: controller.signal,
            messages: round === 0 ? messages : [...messages, { role: 'assistant' as const, content: text }, { role: 'user' as const, content: CONTINUE_NOTE }],
            onDelta: (delta) => {
              text += delta;
              stream.push(delta);
            },
          });
        } catch (err) {
          // Before anything was built this attempt failed (the next model is tried); after, it was cut short.
          if (controller.signal.aborted || parts === 0 || round >= MAX_CONTINUATIONS) throw err;
        }
        // Stopped for building the wrong subject, even if the stream ran on to its end regardless.
        if (offSubject) throw new Error('off subject');
        stream.end();
        if (ended || parts === 0 || round >= MAX_CONTINUATIONS) break;
        text = text.slice(0, text.lastIndexOf('\n') + 1); // whole lines only: the half-written one is asked for again
      }
      result.issues.push(...stream.issues);
      if (parts > 0) {
        record('built');
        result.built = true;
        result.model = route.model;
        break;
      }
      record('empty');
    } catch (err) {
      if (options.signal?.aborted) throw err;
      if (offSubject) {
        record('off-subject', (controller.signal.reason as Error)?.message);
        corrected = true;
        const latest = history[history.length - 1]?.content ?? '';
        messages = [messages[0], { ...messages[1], content: messages[1].content + offSubjectNote(latest) }];
        r--; // the same model, told what was asked
        continue;
      }
      result.issues.push(...stream.issues);
      if (parts > 0) {
        // What was built stays; a second model's scene is never added to it.
        record('built', (err as Error).message);
        result.built = true;
        result.model = route.model;
        break;
      }
      record(text ? 'failed' : 'silent', (err as Error).message);
    } finally {
      clearTimeout(silent);
      options.signal?.removeEventListener('abort', stop);
    }
  }
  return result;
}
