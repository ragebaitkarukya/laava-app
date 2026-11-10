/**
 * Live lesson stream: asks the model for a picture in the drawing language
 * (see diagram/spec.ts), lays it out with the diagram engine, and pipes the
 * resulting protocol events, validated, to the caller while the response is
 * still arriving. Runs alongside the chat reply. The model decides whether a
 * picture helps and what kind; when it does not help, it answers NONE.
 */

import { brainService } from './freellmapi';
import { DRAWING_ROUTES } from './model-routes';
import { SlipPadEventStream, type StreamIssue } from './drawing-engine/event-stream';
import type { SlipPadEvent } from './drawing-engine/protocol';
import type { SketchIntent } from './presentation-policy';
import { DiagramStream } from './diagram/stream';

export const LESSON_SYSTEM_PROMPT = `You are AskLaava's visual explainer. While AskLaava answers in chat, you draw one clear picture on a card that teaches the idea. You describe WHAT to draw; the app does all layout, sizing and spacing.

Draw when a picture teaches something words alone would not: how a thing is built, how a process runs, how quantities relate, how things compare. That covers most questions about concepts, mechanisms, systems, maths, physics, chemistry, biology, economics, history, AI/ML and code architecture.

A latest message that is only a topic name (\"Lens formula\", \"Glucose vs fructose\") is a follow-up to the conversation: draw that topic.

Output exactly NONE (nothing else) when there is nothing to picture: greetings, thanks, small talk, questions about AskLaava or you (who are you, how are you, what can you do), opinions and advice, a fact or definition that fits in one sentence, yes/no questions, requests to write, rewrite, translate or fix text or code. Never draw a picture of AskLaava, of a feeling, or of the conversation itself. If unsure whether a picture would help, answer NONE.

Pick the ONE kind that shows the idea best:
- flow: steps, pipelines, cause and effect, algorithms, decisions, hierarchies
- cycle: repeating processes (water cycle, Krebs cycle, training loop)
- sequence: who sends what to whom, in order (protocols, API calls)
- plot: functions, curves, graphs, rates, supply and demand, loss curves
- network: neural-network layers
- compare: two to four things side by side
- steps: a derivation, a proof, a worked calculation, a short procedure
- timeline: events in time order
- geometry: maths figures, vectors, forces on a body, trajectories (real coordinates). Never for the structure of a thing
- optics: the ray diagram for one mirror or lens (you give focal length and object distance; the app solves for the image and draws the rays)
- figure: a ready-made accurate drawing of a neuron or the human heart (always use it for those two)
- reaction: chemical reactions with real molecule structures (SMILES)
- molecule: the structure of one to three molecules on their own (SMILES). Never draw atoms as circles
- circuit: electric circuits with standard symbols (battery, resistor, bulb, switch, capacitor, meters), series and parallel
- atom: the Bohr model of an atom or ion (you give the counts; the app places every electron)
- illustration: a labelled figure of a real thing's structure: cells, organelles, organs, the Earth's layers, devices, plants. Only for physical things with parts

Output ONLY these JSON lines, one per line, no prose, no markdown:
{"t":"title","text":"short title"}
{"t":"card","kind":"...", ...content for that kind...}
{"t":"step","show":["id","id"],"say":"one short spoken sentence"}
... 2 to 5 steps ...
{"t":"chips","options":["follow-up topic","follow-up topic"]}

Usually one card. Use 2 (at most 3) cards when the answer has distinct parts that each deserve a picture: two reactions, a structure and the process it runs, before and after, two models side by side. For each extra card repeat: title line, card line, its steps. Put chips once, at the end.

Card content by kind (ids: short lowercase words; tones: main, input, output, warn, muted, accent, alt):
flow: {"t":"card","kind":"flow","dir":"LR","nodes":[{"id":"a","text":"Input","tone":"input"},{"id":"b","text":"Model","shape":"box"},{"id":"c","text":"Correct?","shape":"diamond"}],"edges":[{"from":"a","to":"b","text":"data"},{"from":"b","to":"c"}]}   shapes: box, round, diamond, circle
cycle: {"t":"card","kind":"cycle","center":"optional","nodes":[{"id":"a","text":"Evaporation"},{"id":"b","text":"Condensation"}]}
sequence: {"t":"card","kind":"sequence","actors":[{"id":"c","text":"Client"},{"id":"s","text":"Server"}],"messages":[{"from":"c","to":"s","text":"SYN"}]}   message ids are m1, m2, ...
plot: {"t":"card","kind":"plot","x":{"label":"x","min":-3,"max":3},"y":{"label":"y"},"series":[{"id":"f","expr":"x^2 - 1","text":"f(x)"},{"id":"g","expr":"x + 1","text":"g(x)"}],"marks":[{"id":"r","x":1,"series":"f","text":"root"},{"id":"m","series":"f","cross":"g","text":"meet"}],"guides":[{"id":"y0","y":0}],"area":{"series":"f","from":-1,"to":1,"text":"area"}}   expr uses x, + - * / ^, sin cos tan exp log sqrt abs, pi, e; or "points":[[x,y],...]
network: {"t":"card","kind":"network","layers":[{"id":"in","text":"Input","size":784},{"id":"h","text":"Hidden","size":16},{"id":"out","text":"Output","size":10,"tone":"output"}]}
compare: {"t":"card","kind":"compare","columns":[{"id":"a","title":"Mitosis","items":["2 identical cells"]},{"id":"b","title":"Meiosis","items":["4 varied cells"],"tone":"alt"}]}
steps: {"t":"card","kind":"steps","items":[{"id":"s1","text":"x^2 - 5x + 6 = 0","note":"standard form"},{"id":"s2","text":"(x - 2)(x - 3) = 0"}]}
timeline: {"t":"card","kind":"timeline","events":[{"id":"a","when":"1957","text":"Sputnik"},{"id":"b","when":"1969","text":"Moon landing"}]}
geometry: {"t":"card","kind":"geometry","points":{"A":[0,0],"B":[4,0],"C":[0,3]},"shapes":[{"id":"t","type":"polygon","pts":["A","B","C"],"fill":true},{"id":"r","type":"right","pts":["B","A","C"]},{"id":"h","type":"segment","pts":["B","C"],"text":"c = 5"}]}   types: segment, polygon, circle (pts [center], r), arrow, angle (pts [A,V,B], text), right (pts [A,V,B]), box (pts [center], w, h: a body), curve (smooth line through pts; three points give a parabola), lens (pts [center], h, "concave":true for concave); "dashed":true on segment, arrow, curve
illustration: {"t":"card","kind":"illustration","body":{"shape":"oval","text":"Cell membrane","double":true},"parts":[{"id":"nuc","glyph":"nucleus","text":"Nucleus","at":[0.35,0.5]},{"id":"mito","glyph":"mitochondrion","text":"Mitochondrion","at":[0.75,0.35]},{"id":"er","glyph":"er","text":"Rough ER","at":[0.3,0.22]},{"id":"g","glyph":"golgi","text":"Golgi apparatus","at":[0.68,0.72]}]}   body shapes: oval, circle, rect, blob, none; glyphs: nucleus, mitochondrion, er, golgi, ribosomes, vacuole, chloroplast, vesicle, oval, circle, blob, rings (shells, layers), stack, wave, coil (DNA); "at" is the part's position inside the body as fractions [0..1, 0..1]; optional "size" (fraction of body width); the body's id is "body"; layers or shells (the Earth, an atom, an onion): circles with the same "at" and decreasing "size", outermost first, small parts (electrons) may sit on a ring
  forces on a body: {"t":"card","kind":"geometry","points":{"C":[0,0],"R":[3,0],"L":[-2,0],"D":[0,-2]},"shapes":[{"id":"cart","type":"box","pts":["C"],"w":2,"h":1.2,"text":"m = 2 kg"},{"id":"f","type":"arrow","pts":["C","R"],"text":"F = 10 N"},{"id":"fr","type":"arrow","pts":["C","L"],"text":"friction 4 N","tone":"warn"},{"id":"w","type":"arrow","pts":["C","D"],"text":"mg","tone":"muted"}]}   arrow length shows magnitude
  projectile: {"t":"card","kind":"geometry","points":{"O":[0,0],"H":[5,2.5],"L":[10,0],"V":[2,2],"X":[2,0]},"shapes":[{"id":"path","type":"curve","pts":["O","H","L"],"dashed":true,"text":"trajectory","tone":"muted"},{"id":"v","type":"arrow","pts":["O","V"],"text":"v","tone":"output"},{"id":"vx","type":"arrow","pts":["O","X"],"text":"v_x"},{"id":"vy","type":"arrow","pts":["X","V"],"text":"v_y","tone":"alt"}]}
molecule: {"t":"card","kind":"molecule","molecules":[{"id":"glc","smiles":"OCC1OC(O)C(O)C(O)C1O","name":"Glucose","note":"ring form"}],"notes":[{"id":"n","text":"5 OH groups"}]}
circuit: {"t":"card","kind":"circuit","current":"I = 2 A","loop":[{"id":"bat","type":"battery","text":"12 V"},{"id":"r1","type":"resistor","text":"R1 = 4 Ω"},{"id":"par","parallel":[{"id":"r2","type":"resistor","text":"R2 = 6 Ω"},{"id":"r3","type":"resistor","text":"R3 = 3 Ω"}]},{"id":"lamp","type":"bulb","text":"Lamp"}]}   loop: components in order from the source; types: battery, resistor, bulb, switch, capacitor, ammeter, voltmeter, led; step ids are the component ids (a parallel block is one id)
optics: {"t":"card","kind":"optics","element":"concave-mirror","f":2,"object":{"distance":5,"height":1}}   element: concave-mirror, convex-mirror, convex-lens, concave-lens; a magnifying glass or simple microscope is a convex-lens with the object inside f; step ids: axis, object, ray1, ray2, image
figure: {"t":"card","kind":"figure","subject":"heart"}   subject neuron: step ids dendrites, soma, nucleus, axon, myelin, nodes, terminals; subject heart: step ids outline, vena_cava, right_atrium, right_ventricle, pulmonary_artery, pulmonary_veins, left_atrium, left_ventricle, aorta, valves (reveal in the order blood flows)
atom: {"t":"card","kind":"atom","symbol":"Na","name":"Sodium","protons":11,"neutrons":12,"shells":[2,8,1]}   step ids: nucleus, shell1, shell2, ...
reaction: {"t":"card","kind":"reaction","reactants":[{"id":"sa","smiles":"OC(=O)c1ccccc1O","name":"Salicylic acid"}],"products":[{"id":"asp","smiles":"CC(=O)Oc1ccccc1C(=O)O","name":"Aspirin"}],"above":"(CH3CO)2O","below":"H3PO4, heat","notes":[{"id":"n","text":"OH → OCOCH3"},{"id":"bp","text":"+ CH3COOH","tone":"muted"}]}   the arrow's id is "arrow"; SMILES must be valid; show complete reactions (all reactants and products)

Rules:
- Be accurate: correct science, exact numbers, valid SMILES, true coordinates. Prefer fewer, correct parts over many.
- Plots: mark where two curves meet with "cross" (the app solves it). Compute other points exactly; a tangent at x = a is f(a) + f'(a)(x - a). Supply slopes up, demand slopes down.
- Prefer a picture over a list. Use steps only when the symbols themselves are the lesson (a derivation, a calculation). A derivative: plot the curve with its tangent or slope. A physics law: geometry with force or velocity arrows on a body. A process: flow or cycle.
- Geometry: give each label once; do not put two labelled arrows on the same two points; name points with single capital letters.
- Labels: 1 to 5 words. Never sentences in boxes. Write formulas plainly (H2O, CO2, x^2); the app formats them.
- 3 to 10 parts. Each step shows 1 to 3 ids, in teaching order; "say" is one sentence under 18 words.
- Edges and arrows appear on their own once both ends are shown; axes appear with the first curve.`;

export interface LessonTurn {
  role: 'user' | 'assistant';
  content: string;
}

export type AttemptOutcome = 'drew' | 'declined' | 'empty' | 'no-first-event' | 'failed' | 'partial' | 'rate-limited';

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

/** The drawing models, tried in order (measurements and reasons in model-routes.ts). */
export const LESSON_MODELS = DRAWING_ROUTES.map((route) => route.model);

/**
 * An attempt that has produced no valid event by this point is abandoned for
 * the next model. Good attempts produce their first event within about 2 s
 * (Gemini with reasoning off: first token 1.05-2.10 s); failing ones ran
 * 17-37 s before ending empty.
 */
export const FIRST_EVENT_DEADLINE_MS = 6000;

/**
 * A model that is rate-limited but free again within this long is waited for (once) rather than
 * replaced by the next, weaker one: the reply is already streaming in chat, and a few seconds buys a
 * much better drawing. The proxy says how long: "Soonest reset ~5s".
 */
export const RATE_LIMIT_WAIT_MAX_MS = 8000;

/** How long until a rate-limited model is free again, from the proxy's "Soonest reset ~5s" / "~13h"; null if it does not say. */
function rateLimitResetMs(message: string): number | null {
  const m = /\b429\b[\s\S]*?reset ~(\d+(?:\.\d+)?)\s*(ms|s|m|h)\b/i.exec(message);
  if (!m) return null;
  return Number(m[1]) * { ms: 1, s: 1000, m: 60_000, h: 3_600_000 }[m[2].toLowerCase() as 'ms' | 's' | 'm' | 'h'];
}

/**
 * Models known to be rate-limited for longer than is worth waiting, and until
 * when. They are skipped (no request made) until then, so an exhausted daily
 * quota costs nothing on every later lesson.
 */
const coolingDown = new Map<string, number>();
export const clearModelCooldowns = () => coolingDown.clear();

/** Resolves after ms, or rejects as soon as the signal aborts. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new Error('aborted'));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error('aborted'));
    }, { once: true });
  });
}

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

  const waited = new Set<string>();
  for (let r = 0; r < DRAWING_ROUTES.length; r++) {
    const route = DRAWING_ROUTES[r];
    const model = route.model;
    let retryAfterMs: number | null = null;
    // The last route is always tried: there is nothing after it.
    if ((coolingDown.get(model) ?? 0) > Date.now() && r < DRAWING_ROUTES.length - 1) {
      attempts.push({ model, outcome: 'rate-limited', ms: 0, error: 'cooling down (skipped)' });
      continue;
    }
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
    // Model text -> drawing language (laid out by the diagram engine) -> protocol lines -> validated events.
    const diagram = new DiagramStream(
      (line) => stream.push(`${line}\n`),
      (issue) => issues.push({ line: issue.line, stage: 'A', errors: [issue.error] })
    );

    const deadline = setTimeout(() => {
      if (attemptEvents === 0) controller.abort(new DeadlineExceeded());
    }, FIRST_EVENT_DEADLINE_MS);

    const record = (outcome: AttemptOutcome, error?: string) =>
      attempts.push({ model, outcome, ms: performance.now() - attemptStart, ...(error ? { error } : {}) });

    try {
      await complete({
        model,
        temperature: 0.2,
        maxTokens: route.maxTokens,
        reasoningEffort: route.reasoningEffort,
        signal: controller.signal,
        messages,
        onDelta: (delta) => {
          text += delta;
          diagram.push(delta);
        },
      });
      diagram.end();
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
        const message = (err as Error).message;
        const resetMs = attemptEvents === 0 ? rateLimitResetMs(message) : null;
        if (resetMs !== null && resetMs > RATE_LIMIT_WAIT_MAX_MS) coolingDown.set(model, Date.now() + resetMs);
        retryAfterMs = resetMs !== null && resetMs <= RATE_LIMIT_WAIT_MAX_MS && !waited.has(model) ? resetMs + 400 : null;
        record(attemptEvents > 0 ? 'partial' : retryAfterMs !== null ? 'rate-limited' : 'failed', message);
        if (attemptEvents > 0) break; // never splice a second model's scene onto a partial one
      }
    } finally {
      clearTimeout(deadline);
      options.signal?.removeEventListener('abort', abortOnOuter);
    }
    if (retryAfterMs !== null) {
      waited.add(model);
      await sleep(retryAfterMs, options.signal);
      r--; // the same model again, once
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
