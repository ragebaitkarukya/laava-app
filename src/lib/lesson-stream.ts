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
import { MARKED_ON_SCREEN } from './screen-marks/marks';

/**
 * The two worked drawings in the prompt. A model shown a finished heart draws that heart whenever it is asked for one
 * (owner, 2026-11-14: "every time the heart is looking same"), so an example whose subject is being asked about is
 * left out, and the model draws that subject from what it knows.
 */
const DRAWING_EXAMPLES = [
  {
    about: /\bhearts?\b|\bcardiac\b|\batri(?:um|a)\b|\bventricles?\b|\baorta\b/i,
    text: `A tall or round thing stands in the middle and its labels go in a column on each side:
{"t":"title","text":"Four chambers of the heart"}
{"t":"plan","text":"The heart from the front as a clear schematic, upright in the middle of the canvas, so its labels go in a column on each side; its right side is on the viewer's left. Outline: a heart shape from the notch at (300,122) round both lobes to the point at (312,314), with the wall between the two sides down its middle. Right side, blue (oxygen-poor blood): the vena cava, a thick vessel coming down into the right atrium (an oval, upper left); the right ventricle below it; the pulmonary artery arching up and to the left out of the ventricle. Left side, red (oxygen-rich): two pulmonary veins entering the left atrium (an oval, upper right) from the right; the left ventricle below it; the aorta arching up and over to the right. A valve between each atrium and its ventricle, and an arrow of flow through each, in ink."}
{"t":"card","kind":"drawing","box":[176,50,446,318]}
{"t":"part","id":"outline","tone":"warn","say":"Seen from the front, the heart's right side is on your left.","shapes":[{"d":"M 300 122 Q 268 80 228 94 Q 180 112 186 170 Q 194 250 312 314 Q 420 250 418 168 Q 420 110 372 94 Q 332 82 300 122 Z","fill":"light","thick":true},{"d":"M 300 130 Q 296 220 310 300"}]}
{"t":"part","id":"vena_cava","text":"Vena cava","tone":"main","at":[216,72],"say":"Oxygen-poor blood returns from the body through the vena cava.","shapes":[{"tube":"M 216 54 L 216 144","w":12}]}
{"t":"part","id":"right_atrium","text":"Right atrium","tone":"main","at":[214,160],"say":"It collects in the right atrium.","shapes":[{"ellipse":[248,162,36,26,0],"fill":true}]}
{"t":"part","id":"right_ventricle","text":"Right ventricle","tone":"main","at":[228,238],"say":"The right ventricle pumps it towards the lungs.","shapes":[{"d":"M 212 200 Q 216 255 296 290 Q 288 240 288 200 Q 250 192 212 200 Z","fill":true}]}
{"t":"part","id":"pulmonary_artery","text":"Pulmonary artery","tone":"main","at":[268,82],"say":"It leaves through the pulmonary artery.","shapes":[{"tube":"M 286 136 Q 286 84 250 80","w":10}]}
{"t":"part","id":"pulmonary_veins","text":"Pulmonary veins","tone":"warn","at":[442,162],"say":"Oxygen-rich blood comes back from the lungs through the pulmonary veins.","shapes":[{"tube":"M 442 150 L 388 156","w":6},{"tube":"M 442 173 L 388 170","w":6}]}
{"t":"part","id":"left_atrium","text":"Left atrium","tone":"warn","at":[376,146],"say":"It fills the left atrium.","shapes":[{"ellipse":[354,162,34,25,0],"fill":true}]}
{"t":"part","id":"left_ventricle","text":"Left ventricle","tone":"warn","at":[384,238],"say":"The thick left ventricle pumps it out to the whole body.","shapes":[{"d":"M 316 200 Q 310 245 320 294 Q 400 255 394 200 Q 355 192 316 200 Z","fill":true}]}
{"t":"part","id":"aorta","text":"Aorta","tone":"warn","at":[390,88],"say":"It leaves through the aorta.","shapes":[{"tube":"M 318 136 Q 316 64 354 66 Q 386 68 388 110","w":11}]}
{"t":"part","id":"valves","text":"Valves","tone":"muted","at":[372,193],"say":"A valve between each atrium and its ventricle lets blood through one way only.","shapes":[{"d":"M 234 191 L 250 201 L 266 191","ink":true},{"d":"M 340 191 L 355 201 L 370 191","ink":true},{"line":[250,170,250,232],"arrow":true,"ink":true},{"line":[355,170,355,232],"arrow":true,"ink":true}]}
{"t":"chips","options":["The path of blood","Why the left wall is thicker"]}`,
  },
  {
    about: /\bneurons?\b|\bnerve cells?\b|\baxons?\b|\bdendrites?\b|\bmyelin\b/i,
    text: `A wide thing is drawn wide and low, and its labels go above and below it:
{"t":"title","text":"Structure of a neuron"}
{"t":"plan","text":"A neuron lying on its side, the signal travelling left to right: wide and low, so its labels go above and below. Cell body: round, radius 32, centre (138,190), its nucleus inside. Dendrites: seven branching fibres leaving the cell body's rim on every side but the right. Axon: one fibre from the right of the cell body straight to (472,190). Myelin: four capsules strung along the axon with gaps between them; the gaps are the nodes of Ranvier. Terminals: four fibres fanning out to the right from the axon's end, each ending in a bulb. One colour for the cell, a second for the myelin, a third for the nodes."}
{"t":"card","kind":"drawing","box":[40,96,548,284]}
{"t":"part","id":"dendrites","text":"Dendrites","tone":"alt","at":[84,128],"say":"Dendrites collect signals from other cells.","shapes":[{"branches":[138,190],"r":30,"from":62,"to":296,"n":7,"len":52}]}
{"t":"part","id":"soma","text":"Cell body","tone":"alt","at":[128,220],"say":"They pass them on to the cell body.","shapes":[{"circle":[138,190,32],"fill":true}]}
{"t":"part","id":"nucleus","text":"Nucleus","tone":"alt","at":[138,182],"say":"The cell body holds the nucleus.","shapes":[{"circle":[136,191,12],"fill":"strong"}]}
{"t":"part","id":"axon","text":"Axon","tone":"alt","at":[182,190],"say":"One long axon carries the impulse away from the cell body.","shapes":[{"tube":"M 168 190 L 472 190","w":3}]}
{"t":"part","id":"myelin","text":"Myelin sheath","tone":"accent","at":[292,178],"say":"Myelin insulates the axon, so the signal travels fast.","shapes":[{"beads":"M 192 190 L 466 190","n":4,"w":22,"gap":10}]}
{"t":"part","id":"nodes","text":"Node of Ranvier","tone":"warn","at":[400,192],"say":"The signal jumps from one gap in the myelin to the next.","shapes":[{"dots":[[258,190],[329,190],[400,190]],"r":2.6}]}
{"t":"part","id":"terminals","text":"Axon terminals","tone":"alt","at":[520,150],"say":"Axon terminals pass the signal to the next cell.","shapes":[{"branches":[472,190],"from":-42,"to":42,"n":4,"len":56,"bulbs":true}]}
{"t":"chips","options":["How an impulse travels","What a synapse does"]}`,
  },
];

function drawingExamples(asked: string): string {
  const kept = DRAWING_EXAMPLES.filter((example) => !example.about.test(asked)).map((example) => example.text);
  if (kept.length === 0) return '';
  return `${kept.length === 2 ? 'Two examples.' : 'An example.'} ${kept.join('\n')}`;
}

/** The drawer's instructions for a question (`asked`: everything it is shown of the conversation and the screen). */
export function lessonPrompt(asked = ''): string {
  return `You are AskLaava's visual explainer. While AskLaava answers in chat, you draw one clear picture on a card that teaches the idea. You describe WHAT to draw; the app does all layout, sizing and spacing.

Draw when a picture teaches something words alone would not: how a thing is built, how a process runs, how quantities relate, how things compare. That covers most questions about concepts, mechanisms, systems, maths, physics, chemistry, biology, economics, history, AI/ML and code architecture.

A latest message that is only a topic name (\"Lens formula\", \"Glucose vs fructose\") is a follow-up to the conversation: draw that topic.

A message about something on the user's screen comes with "On their screen" (what AskLaava saw there and answered; you cannot see the screen yourself). Treat what is on the screen as the question being asked: a problem or exercise (maths, physics, chemistry, a circuit, a graph) is drawn as its worked solution, and a thing, process or concept is drawn as its diagram. "How do I solve this", "explain this" and "what is this" about the screen are never advice or small talk.

AskLaava can also draw right on the user's screen: it rings, underlines, highlights and points at what is already there. "Marked on their screen" says what it marked. When finding, marking or pointing out things on the screen is the whole answer (the hard words on a page, where a button is, which line has the error, the labels on a picture that is on the screen), answer NONE: the marks have shown it. Draw only what the screen does not already show: the worked solution of a question whose givens were marked, or a diagram that explains what was marked.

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

Write maths as it is printed, with the signs themselves: x², ≤, ≥, ≠, ∈, ∉, ×, ÷, √, π, ∀, ∃, ⇒, ⇔, ℕ, ℝ, and words for words ("but", "true"). Never LaTeX: no backslashes, no \\text{}, no $...$.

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
drawing: a plan line, the card line, then ONE LINE PER PART, each drawn the moment you write it. You draw on a canvas 600 wide and 380 high (x to the right, y downwards). ${drawingExamples(asked)}
  "box" on the card line is [left, top, right, bottom] of everything you are about to draw, from your plan; the picture is fitted to it, so nothing may fall outside it. A tall or round subject: a box about 280 wide and 270 high in the middle of the canvas. A wide subject: a box about 500 wide and no more than 200 high. Never a box that is both wide and tall: the picture would be drawn small.
  A part is {"t":"part","id","text" (its label, 1 to 3 words; leave it out for a part that needs none),"tone","at":[x,y] (a point on the part where its label's line should end),"say" (one spoken sentence under 18 words),"shapes":[...]}. Each shape is ONE of:
  {"d":"M x y Q cx cy x y ... Z"}  an outline or a stroke as SVG path data: absolute coordinates, only the commands M L C Q Z
  {"tube":"M x y Q ...","w":12}  a vessel, duct, tubule, nerve, stalk, pipe or wire: its centre line and its width. It is drawn as one thick stroke of solid colour
  {"circle":[cx,cy,r]}   {"ellipse":[cx,cy,rx,ry,degrees turned]}   drawn as loops by hand
  {"branches":[x,y],"r":30,"from":60,"to":300,"n":7,"len":50}  n fibres branching out from the rim (radius r) of a round body centred at [x,y], or from the point itself when r is left out, fanned across the angles from..to in degrees (0 is to the right, 90 is up, 180 is left, 270 is down); each is drawn a little differently, with twigs. Add "bulbs":true and each ends in a small bulb instead. Dendrites, roots, root hairs, bronchi, nerve endings, veins of a leaf, cilia
  {"beads":"M x y L x y","n":4,"w":22,"gap":10}  n capsules strung evenly along a centre line, w thick, gap apart: myelin, vertebrae, a row of cells, a stack of discs, segments
  {"line":[x1,y1,x2,y2]}   {"dots":[[x,y],[x,y]],"r":3}  granules, ribosomes, pores, electrons
  and any shape may add "fill":true (tint a closed outline; "fill":"light" for the outline that encloses everything else, "fill":"strong" for a small dense thing such as a nucleus), "thick":true, "dashed":true, "arrow":true (which way something flows), "ink":true (drawn in dark ink whatever the part's colour: valves, arrows of flow, fine detail)
  How to draw well:
  - Draw the clearest textbook schematic of the thing, not a realistic rendering: bold, simple, a little stylised, every part a clean shape that is read at a glance, symmetrical where the thing is. The examples are the standard to reach, for any subject: how much detail, how clean, how clear. They are not the answer to any question: even for the very same subject, draw it fresh from what you know of it, never by copying an example's coordinates.
  - Still true to the thing: every part its real shape, in proportion, in its real place. A kidney is a bean; a guard cell is a curved sausage, and two of them face each other around a pore; a nephron is one long folded tube with a cup at its start. Never blobs floating inside a bubble.
  - Colour means something, so use few: ONE tone for the thing itself, a second for what differs in kind (oxygen-rich against oxygen-poor, the insulation on a fibre, what flows through), a third only if it is needed. Parts of one system share one tone. Never a different tone for every part. (main is blue, warn is red, alt is purple, accent is orange, output is green, input is teal, muted is grey.)
  - Use the engine's pen: a vessel or fibre is a tube, never two thin lines; anything that branches is branches; repeated segments along a line are beads. An outline you draw yourself is 4 to 8 smooth Q or C curves ending in Z.
  - What is joined in the real thing meets in the drawing: a tube begins at the very point where the one before it ends; a part that lies inside another is wholly inside its outline; paired parts mirror each other exactly (same y, x mirrored about the middle).
  - Write the plan line first: the view, whether it is wide or tall, then every part's real shape, where it sits (coordinates) and what it joins, and which tone means what. Then draw exactly that plan.
  - 5 to 10 parts, in the order you would draw them by hand: the outer body first, then what is inside or attached, in teaching order.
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
}

export const LESSON_SYSTEM_PROMPT = lessonPrompt();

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
    /**
     * For a question about something on the user's screen (which this model never sees): what AskLaava, which did
     * look at it, answered. Without it "what is this?" or "solve this" carries nothing to draw.
     */
    seen?: string;
    /** The id of what the user said (newTurn in freellmapi.ts): the sketch is counted with it. */
    turn?: string;
    /**
     * Called once, the moment it is certain there will be a drawing: the model's first whole line is part of one
     * (not NONE). Seconds can pass before its first stroke, while the model writes the rest; this lets the user
     * know at once. `title` is the drawing's title when that first line is it.
     */
    onCommitted?: (title: string | null) => void;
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
  const messages = lessonMessages(history, mustDraw, options.seen);

  const waited = new Set<string>();
  let committed = false;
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
            // A sketch that draws is one agent task (the route decides, from this answer), tied to what was asked.
            sketch: true,
            turn: options.turn,
            // Not near 0: the same question asked again is drawn afresh, not stroke for stroke the same (owner, 2026-11-14).
            temperature: 0.6,
            maxTokens: route.maxTokens,
            reasoningEffort: route.reasoningEffort,
            signal: controller.signal,
            messages: round === 0 ? messages : [...messages, { role: 'assistant' as const, content: text }, { role: 'user' as const, content: CONTINUE_NOTE }],
            onDelta: (delta) => {
              text += delta;
              if (!committed && text.includes('\n')) {
                const first = text.slice(0, text.indexOf('\n')).trim();
                if (first && first !== 'NONE') {
                  committed = true;
                  let title: string | null = null;
                  try {
                    const line = JSON.parse(first) as { t?: unknown; text?: unknown };
                    if (line.t === 'title' && typeof line.text === 'string') title = line.text;
                  } catch {
                    /* a line the diagram stream will repair or skip: still a drawing on its way */
                  }
                  options.onCommitted?.(title);
                }
              }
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

/** A question about the screen: what was on it (as AskLaava answered), for the rule in the prompt about "On their screen". */
export const screenNote = (seen: string) => {
  // The chat adds what it marked on the screen after its answer (MarkSession.summary).
  const at = seen.indexOf(MARKED_ON_SCREEN);
  const answer = at < 0 ? seen : seen.slice(0, at).trim();
  const marked = at < 0 ? '' : seen.slice(at + MARKED_ON_SCREEN.length).trim();
  return (
    `\n\nOn their screen (AskLaava looked and answered):\n---\n${answer.slice(0, 2500)}\n---\n` +
    (marked
      ? `Marked on their screen by AskLaava: ${marked.slice(0, 800)}\nAnswer NONE when those marks are the answer. Draw only what the screen does not already show (a worked solution, a diagram that explains it).`
      : 'Draw the picture that teaches this. Answer NONE only if all there is to it is a name, a one-sentence fact, a translation, or text or code.')
  );
};

function lessonMessages(history: readonly LessonTurn[], mustDraw: boolean, seen?: string) {
  const recent = history.slice(-CONTEXT_TURNS);
  const latest = recent[recent.length - 1];
  const context = recent
    .slice(0, -1)
    .map((turn) => `${turn.role}: ${turn.content}`)
    .join('\n');
  const asked = (context ? `Conversation so far:\n${context}\n\nLatest message: ${latest?.content ?? ''}` : latest?.content ?? '') + (seen ? screenNote(seen) : '');
  return [
    { role: 'system' as const, content: lessonPrompt(asked) },
    { role: 'user' as const, content: asked + (mustDraw ? MUST_DRAW_NOTE : '') },
  ];
}
