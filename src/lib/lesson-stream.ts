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
- reaction: chemical reactions with real molecule structures (SMILES)
- molecule: the structure of one to three small molecules on their own (SMILES). Never draw atoms as circles. A very large molecule (chlorophyll, haemoglobin, DNA, a protein) is a drawing of its recognised schematic instead
- circuit: electric circuits with standard symbols (battery, resistor, bulb, switch, capacitor, meters), series and parallel
- atom: the Bohr model of an atom or ion (you give the counts; the app places every electron)
- drawing: a picture of a real thing, drawn by you stroke by stroke: anatomy and organs (a heart, a neuron, a nephron, an eye), cells and what is inside them, plants, animals, the Earth, machines, devices, apparatus, cross-sections. Whenever the question is what a thing looks like or how it is built, this is the kind

Output ONLY these JSON lines, one per line, no prose, no markdown:
{"t":"title","text":"short title"}
{"t":"card","kind":"...", ...content for that kind...}
{"t":"step","show":["id","id"],"say":"one short spoken sentence"}
... 2 to 5 steps ...
(a drawing is written differently: title, plan, card, then one "part" line for each part and no step lines; see "drawing" below)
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
drawing: a plan line, the card line, then ONE LINE PER PART, each drawn the moment you write it. You draw on a canvas 600 wide and 380 high (x to the right, y downwards); use most of it. Example, an eye in cross-section:
{"t":"title","text":"The eye in cross-section"}
{"t":"plan","text":"Eye cut through the middle, front facing left. Sclera: a circle, radius 150, centre (300,190). Cornea: a bulge on its left edge from (172,112) to (172,268). Iris: two short spokes just behind the cornea; the gap between them is the pupil. Lens: a tall narrow ellipse behind the iris at (222,190). Retina: an arc lining the inside of the back, on the right. Optic nerve: a tube leaving the back of the eye at lower right."}
{"t":"card","kind":"drawing","box":[128,40,572,340]}
{"t":"part","id":"sclera","text":"Sclera","tone":"muted","at":[300,42],"say":"The tough white sclera holds the eye's shape.","shapes":[{"circle":[300,190,150]}]}
{"t":"part","id":"cornea","text":"Cornea","tone":"input","at":[130,190],"say":"Light enters through the clear cornea, which does most of the bending.","shapes":[{"d":"M 172 112 C 118 140 118 240 172 268"}]}
{"t":"part","id":"iris","text":"Iris","tone":"alt","at":[186,150],"say":"The iris sets how much light passes through the pupil.","shapes":[{"d":"M 176 118 L 196 168","thick":true},{"d":"M 176 262 L 196 212","thick":true}]}
{"t":"part","id":"lens","text":"Lens","tone":"accent","at":[222,150],"say":"The lens fine-tunes the focus.","shapes":[{"ellipse":[222,190,22,46,0],"fill":true}]}
{"t":"part","id":"retina","text":"Retina","tone":"warn","at":[432,130],"say":"The image lands on the retina at the back.","shapes":[{"d":"M 330 52 C 470 70 470 310 330 328","thick":true}]}
{"t":"part","id":"nerve","text":"Optic nerve","tone":"output","at":[520,266],"say":"The optic nerve carries the signal to the brain.","shapes":[{"tube":"M 438 232 C 480 244 520 262 560 290","w":22}]}
{"t":"chips","options":["How the lens focuses","Rods and cones"]}
  "box" on the card line is [left, top, right, bottom] of everything you are about to draw, from your plan; the picture is fitted to it, so nothing may fall outside it. Draw large: the box should be at least 420 wide and 280 high.
  A part is {"t":"part","id","text" (its label),"tone","at":[x,y] (a point on the part where its label's line should end),"say" (one spoken sentence under 18 words),"shapes":[...]}. Each shape is ONE of:
  {"d":"M x y C x1 y1 x2 y2 x y ... Z"}  an outline or a stroke as SVG path data: absolute coordinates, only the commands M L C Q Z
  {"tube":"M x y C ...","w":16}  a tube, vessel, duct, tubule, fibre, stalk or pipe: give its centre line and its width, and both walls are drawn
  {"circle":[cx,cy,r]}   {"ellipse":[cx,cy,rx,ry,degrees turned]}   {"line":[x1,y1,x2,y2]}
  {"dots":[[x,y],[x,y]],"r":3}  granules, ribosomes, pores, electrons
  and any shape may add "fill":true (tint a closed outline), "thick":true, "dashed":true, "arrow":true (which way something flows)
  How to draw well:
  - Draw it as a good textbook figure does: the true shape of every part, in true proportion, in its true place. A kidney is a bean; a guard cell is a curved sausage, and two of them face each other around a pore; a nephron is one long folded tube with a cup at its start. A plain oval or box is right only for a part that really is one. Never show a thing as blobs floating inside a bubble.
  - Write the plan line first: the view and which way it faces, then every part's real shape, where it sits (rough coordinates) and what it joins. Then draw exactly that plan.
  - What is joined in the real thing meets in the drawing: a tube begins at the very point where the one before it ends; a part that lies inside another is wholly inside its outline; paired parts mirror each other.
  - A closed outline is 4 to 10 C curves ending in Z. Anything long and thin is a tube.
  - Many of one small thing (chloroplasts, villi, alveoli, thylakoids, teeth): draw several of them, each its real shape, as the shapes of one part.
  - 4 to 10 parts, in the order you would draw them by hand: the outer body first, then what is inside or attached, in teaching order.
  forces on a body: {"t":"card","kind":"geometry","points":{"C":[0,0],"R":[3,0],"L":[-2,0],"D":[0,-2]},"shapes":[{"id":"cart","type":"box","pts":["C"],"w":2,"h":1.2,"text":"m = 2 kg"},{"id":"f","type":"arrow","pts":["C","R"],"text":"F = 10 N"},{"id":"fr","type":"arrow","pts":["C","L"],"text":"friction 4 N","tone":"warn"},{"id":"w","type":"arrow","pts":["C","D"],"text":"mg","tone":"muted"}]}   arrow length shows magnitude
  projectile: {"t":"card","kind":"geometry","points":{"O":[0,0],"H":[5,2.5],"L":[10,0],"V":[2,2],"X":[2,0]},"shapes":[{"id":"path","type":"curve","pts":["O","H","L"],"dashed":true,"text":"trajectory","tone":"muted"},{"id":"v","type":"arrow","pts":["O","V"],"text":"v","tone":"output"},{"id":"vx","type":"arrow","pts":["O","X"],"text":"v_x"},{"id":"vy","type":"arrow","pts":["X","V"],"text":"v_y","tone":"alt"}]}
molecule: {"t":"card","kind":"molecule","molecules":[{"id":"glc","smiles":"OCC1OC(O)C(O)C(O)C1O","name":"Glucose","note":"ring form"}],"notes":[{"id":"n","text":"5 OH groups"}]}
circuit: {"t":"card","kind":"circuit","current":"I = 2 A","loop":[{"id":"bat","type":"battery","text":"12 V"},{"id":"r1","type":"resistor","text":"R1 = 4 Ω"},{"id":"par","parallel":[{"id":"r2","type":"resistor","text":"R2 = 6 Ω"},{"id":"r3","type":"resistor","text":"R3 = 3 Ω"}]},{"id":"lamp","type":"bulb","text":"Lamp"}]}   loop: components in order from the source; types: battery, resistor, bulb, switch, capacitor, ammeter, voltmeter, led; step ids are the component ids (a parallel block is one id)
optics: {"t":"card","kind":"optics","element":"concave-mirror","f":2,"object":{"distance":5,"height":1}}   element: concave-mirror, convex-mirror, convex-lens, concave-lens; a magnifying glass or simple microscope is a convex-lens with the object inside f; step ids: axis, object, ray1, ray2, image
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
 * An attempt that has written nothing at all by this point is abandoned for
 * the next model. Good attempts start writing within about 2 s (Gemini with
 * reasoning off: first token 1.05-2.10 s); failing ones ran 17-37 s before
 * ending empty.
 */
export const FIRST_EVENT_DEADLINE_MS = 6000;

/**
 * An attempt that is writing but has produced nothing to draw by this point
 * is abandoned. A drawing's card is one long line (its plan, then every
 * part), so its first stroke comes several seconds after its first word:
 * measured 2026-11-12, Gemini 3.5 Flash had not finished a nephron's card at
 * 6 s, and with the old single limit every Gemini model was dropped for a
 * weaker one that happened to write faster.
 */
export const FIRST_STROKE_DEADLINE_MS = 30000;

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
/** How long a model that wrote nothing in time is passed over (measured: a slow spell lasts minutes, and each wait costs a drawing 6 s). */
const SLOW_MODEL_REST_MS = 180_000;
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
      if (!text) controller.abort(new DeadlineExceeded());
    }, FIRST_EVENT_DEADLINE_MS);
    const strokeDeadline = setTimeout(() => {
      if (attemptEvents === 0) controller.abort(new DeadlineExceeded());
    }, FIRST_STROKE_DEADLINE_MS);

    const record = (outcome: AttemptOutcome, error?: string) =>
      attempts.push({ model, outcome, ms: performance.now() - attemptStart, ...(error ? { error } : {}) });

    try {
      // A drawing is written one part per line, and a provider sometimes ends a stream in the middle of one
      // (2026-11-12: two of three drawings stopped after their first parts). What is drawn stays, and the same
      // model is asked for the lines that are missing.
      for (let round = 0; ; round++) {
        try {
          await complete({
            model,
            temperature: 0.2,
            maxTokens: route.maxTokens,
            reasoningEffort: route.reasoningEffort,
            signal: controller.signal,
            messages: round === 0 ? messages : [...messages, { role: 'assistant' as const, content: text }, { role: 'user' as const, content: CONTINUE_NOTE }],
            onDelta: (delta) => {
              text += delta;
              diagram.push(delta);
            },
          });
        } catch (err) {
          // Before anything was drawn this is a failed attempt (the next model is tried); after, it is a cut.
          if (controller.signal.aborted || attemptEvents === 0 || round >= MAX_CONTINUATIONS || !drawingCutShort(text)) throw err;
        }
        if (round >= MAX_CONTINUATIONS || attemptEvents === 0 || !drawingCutShort(text)) break;
        text = text.slice(0, text.lastIndexOf('\n') + 1); // whole lines only: the half-written one is asked for again
        diagram.dropPartialLine();
      }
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
        // A model that is this slow now will be slow for the next drawing too: it sits out a few minutes.
        coolingDown.set(model, Date.now() + SLOW_MODEL_REST_MS);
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
      clearTimeout(strokeDeadline);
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

/** How many times a drawing that was cut off is asked to go on. */
const MAX_CONTINUATIONS = 2;
const CONTINUE_NOTE = 'You were cut off. Go on from the next line: write the part lines that are still missing, then the chips line. Do not repeat a line you have already written, and write nothing else.';

/** A drawing was cut off when what was written ends in the middle of a line (its last line is not whole JSON). */
export function drawingCutShort(text: string): boolean {
  if (!/"t"\s*:\s*"part"|"kind"\s*:\s*"drawing"/.test(text)) return false;
  const last = text.trimEnd().split('\n').pop()?.trim() ?? '';
  if (!last.startsWith('{')) return false;
  try {
    JSON.parse(last);
    return false;
  } catch {
    return true;
  }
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
