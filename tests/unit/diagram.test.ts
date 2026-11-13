import { describe, it, expect } from 'vitest';
import { DiagramCompiler, CANVAS, MAX_CANVAS_H, type EventBody } from '../../src/lib/diagram/compile.ts';
import { SlipPadEventStream, type StreamIssue } from '../../src/lib/drawing-engine/event-stream.ts';
import type { SlipPadEvent, SceneObject } from '../../src/lib/drawing-engine/protocol.ts';
import { FONT, formatScience, textWidth } from '../../src/lib/diagram/text.ts';
import { compileFormula, niceTicks, resolveMark } from '../../src/lib/diagram/layouts/plot.ts';
import { moleculeGeometry } from '../../src/lib/diagram/layouts/chem.ts';
import { parseLenient, splitObjects, DiagramStream } from '../../src/lib/diagram/stream.ts';
import { parsePath, drawingView } from '../../src/lib/diagram/layouts/drawing.ts';
import { handPolyline, handPathD } from '../../src/lib/drawing-engine/hand.ts';
import { solveImage } from '../../src/lib/diagram/layouts/optics.ts';
import { Sketch, shapeBoxes } from '../../src/lib/diagram/sketch.ts';
import { DIAGRAM_CARDS } from '../fixtures/diagram-cards.ts';
import { LESSON_SYSTEM_PROMPT } from '../../src/lib/lesson-stream.ts';
import { CardSchema } from '../../src/lib/diagram/spec.ts';

/** Runs model lines through the compiler and the real protocol validator. */
function run(lines: object[]) {
  const events: SlipPadEvent[] = [];
  const issues: StreamIssue[] = [];
  const compileIssues: string[] = [];
  const stream = new SlipPadEventStream({ onEvent: (e) => events.push(e), onIssue: (i) => issues.push(i) });
  const compiler = new DiagramCompiler((e: EventBody) => stream.push(JSON.stringify(e) + '\n'), (i) => compileIssues.push(i.error));
  for (const l of lines) compiler.line(l, JSON.stringify(l));
  compiler.end();
  stream.end();
  const objects = events.filter((e): e is Extract<SlipPadEvent, { t: 'object.add' }> => e.t === 'object.add').map((e) => e.obj);
  return { events, issues, compileIssues, objects };
}

type Box = [number, number, number, number];
function textBox(o: Extract<SceneObject, { type: 'text' }>): Box {
  const px = o.px ?? 16;
  const w = textWidth(o.text, px, o.bold);
  const x0 = o.anchor === 'middle' ? o.at[0] - w / 2 : o.anchor === 'end' ? o.at[0] - w : o.at[0];
  return [x0, o.at[1] - px * 0.75, x0 + w, o.at[1] + px * 0.2];
}
const overlap = (a: Box, b: Box, pad = 0.5) => a[0] < b[2] - pad && b[0] < a[2] - pad && a[1] < b[3] - pad && b[1] < a[3] - pad;
const inside = (a: Box, b: Box) => a[0] >= b[0] - 0.5 && a[2] <= b[2] + 0.5 && a[1] >= b[1] - 0.5 && a[3] <= b[3] + 0.5;

function expectCleanLayout(objects: SceneObject[], canvas: { w: number; h: number } = CANVAS) {
  const texts = objects.filter((o): o is Extract<SceneObject, { type: 'text' }> => o.type === 'text');
  const rects = objects.filter((o): o is Extract<SceneObject, { type: 'rect' }> => o.type === 'rect');
  const boxes = texts.map(textBox);
  for (const [i, b] of boxes.entries()) {
    expect(b[0], `"${texts[i].text}" left of canvas`).toBeGreaterThanOrEqual(-1);
    expect(b[2], `"${texts[i].text}" right of canvas`).toBeLessThanOrEqual(canvas.w + 1);
    expect(b[1], `"${texts[i].text}" above canvas`).toBeGreaterThanOrEqual(-1);
    expect(b[3], `"${texts[i].text}" below canvas`).toBeLessThanOrEqual(canvas.h + 1);
    for (let j = i + 1; j < boxes.length; j++) {
      expect(overlap(b, boxes[j]), `"${texts[i].text}" overlaps "${texts[j].text}"`).toBe(false);
    }
    for (const r of rects) {
      const rb: Box = [r.at[0], r.at[1], r.at[0] + r.size[0], r.at[1] + r.size[1]];
      if (overlap(b, rb)) expect(inside(b, rb), `"${texts[i].text}" is half inside a box`).toBe(true);
    }
  }
}

describe('diagram engine: every card kind compiles to valid, clean drawings', () => {
  for (const [name, lines] of Object.entries(DIAGRAM_CARDS)) {
    it(name, () => {
      const { events, issues, compileIssues, objects } = run(lines);
      expect(compileIssues).toEqual([]);
      expect(issues.filter((i) => i.stage !== 'repair')).toEqual([]);
      // The usual canvas, or a taller one (same width) for a picture too tall to read on it.
      const begin = events[0] as Extract<SlipPadEvent, { t: 'scene.begin' }>;
      expect(begin.t).toBe('scene.begin');
      expect(begin.canvas.w).toBe(CANVAS.w);
      expect(begin.canvas.h).toBeGreaterThanOrEqual(CANVAS.h);
      expect(begin.canvas.h).toBeLessThanOrEqual(MAX_CANVAS_H);
      expect(events.at(-1)?.t).toBe('scene.end');
      expect(objects.length).toBeGreaterThan(3);
      expectCleanLayout(objects, begin.canvas);
      // Every step that showed something has its narration.
      const says = lines.filter((l: any) => l.t === 'step' || (l.t === 'part' && l.say)).length;
      expect(events.filter((e) => e.t === 'narration.add').length).toBe(says);
    });
  }
});

/**
 * The flowchart the owner showed on 2026-11-13 (weight sharing in the Transformer): right, but drawn at about half
 * size on the usual canvas (0.43), so its words could not be read. It now gets a taller canvas, and its words stay
 * at least four fifths of their usual size.
 */
describe('diagram engine: a tall flowchart stays readable', () => {
  const transformer = [
    { t: 'title', text: 'Weight sharing in the Transformer' },
    {
      t: 'card',
      kind: 'flow',
      dir: 'TB',
      nodes: [
        { id: 'in', text: 'Input token ID', tone: 'input' },
        { id: 'emb', text: 'Embedding Layer W = [Vocab × d_model]', shape: 'box' },
        { id: 'vec', text: 'Dense vector d_model', shape: 'round' },
        { id: 'tf', text: 'Transformer Layers', shape: 'box', tone: 'muted' },
        { id: 'hid', text: 'Hidden state d_model', shape: 'round' },
        { id: 'proj', text: 'Linear Projection Wᵀ = [d_model × Vocab]', shape: 'box' },
        { id: 'soft', text: 'Softmax', tone: 'output' },
        { id: 'out', text: 'Word probabilities', tone: 'output' },
      ],
      edges: [
        { from: 'in', to: 'emb' },
        { from: 'emb', to: 'vec' },
        { from: 'vec', to: 'tf' },
        { from: 'tf', to: 'hid' },
        { from: 'hid', to: 'proj' },
        { from: 'emb', to: 'proj', text: 'Shared weight matrix W' },
        { from: 'proj', to: 'soft' },
        { from: 'soft', to: 'out' },
      ],
    },
    { t: 'step', show: ['in', 'emb'], say: 'A token is looked up in W.' },
    { t: 'step', show: ['proj', 'soft', 'out'], say: 'The same W, transposed, turns states back into words.' },
  ];

  it('is drawn on a taller canvas with its words at least four fifths of their usual size, and nothing overlaps', () => {
    const { events, objects, compileIssues } = run(transformer);
    expect(compileIssues).toEqual([]);
    const begin = events[0] as Extract<SlipPadEvent, { t: 'scene.begin' }>;
    expect(begin.canvas.h).toBeGreaterThan(CANVAS.h);
    const words = objects.filter((o): o is Extract<SceneObject, { type: 'text' }> => o.type === 'text' && o.px !== FONT.title);
    expect(words.length).toBeGreaterThanOrEqual(9);
    for (const t of words) expect(t.px ?? 16, t.text).toBeGreaterThanOrEqual(0.8 * (t.role === 'context' ? FONT.note : FONT.label));
    expectCleanLayout(objects, begin.canvas);
  });

  it('a short flowchart keeps the usual card', () => {
    const { events } = run([{ t: 'card', kind: 'flow', nodes: [{ id: 'a', text: 'Rain' }, { id: 'b', text: 'River' }], edges: [{ from: 'a', to: 'b' }] }]);
    expect((events[0] as Extract<SlipPadEvent, { t: 'scene.begin' }>).canvas).toEqual(CANVAS);
  });
});

describe('diagram engine: reveal order', () => {
  it('draws the title as soon as a valid card arrives, first', () => {
    const { events } = run([{ t: 'title', text: 'Hello' }, { t: 'card', kind: 'steps', items: [{ id: 'a', text: 'One' }] }]);
    expect(events.slice(0, 4).map((e) => e.t)).toEqual(['scene.begin', 'group.begin', 'object.add', 'group.commit']);
    expect(events[2]).toMatchObject({ obj: { type: 'text', text: 'Hello' } });
  });

  it('emits nothing at all when the card is broken, so the next model is tried', () => {
    const { events } = run([{ t: 'title', text: 'Hello' }, { t: 'card', kind: 'flow', nodes: [] }, { t: 'step', show: ['a'], say: 'x' }]);
    expect(events).toEqual([]);
  });

  it('draws an edge only once both of its nodes are drawn, and draws unnamed parts at the end', () => {
    const { events } = run([
      { t: 'title', text: 'T' },
      { t: 'card', kind: 'flow', nodes: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }, { id: 'c', text: 'C' }], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }] },
      { t: 'step', show: ['a'], say: 'one' },
      { t: 'step', show: ['b'], say: 'two' },
    ]);
    const perBeat = new Map<number, string[]>();
    let beat = 0;
    for (const e of events) {
      if (e.t === 'group.begin') beat = e.beat;
      if (e.t === 'object.add') perBeat.set(beat, [...(perBeat.get(beat) ?? []), e.obj.type]);
    }
    expect(perBeat.get(1)).toEqual(['text', 'rect', 'text']); // title (beat 1 group), node a
    expect(perBeat.get(2)).toEqual(['rect', 'text', 'path']); // node b, then edge a>b
    expect(perBeat.get(3)).toEqual(['rect', 'text', 'path']); // unnamed node c + edge b>c at the end
  });

  it('draws a curve’s axes before the curve even if the step only names the curve', () => {
    const { events } = run([
      { t: 'title', text: 'T' },
      { t: 'card', kind: 'plot', x: { min: 0, max: 1 }, series: [{ id: 'f', expr: 'x' }] },
      { t: 'step', show: ['f'], say: 'line' },
    ]);
    const types = events.filter((e) => e.t === 'object.add').map((e: any) => e.obj.type);
    const firstCurve = types.lastIndexOf('path');
    expect(types.indexOf('path')).toBeLessThan(firstCurve);
  });

  it('accepts edge ids written as a->b or a → b', () => {
    const { events } = run([
      { t: 'title', text: 'T' },
      { t: 'card', kind: 'flow', nodes: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }], edges: [{ from: 'a', to: 'b', text: 'go' }] },
      { t: 'step', show: ['a', 'b', 'a -> b'], say: 'all' },
    ]);
    expect(events.filter((e) => e.t === 'group.commit').length).toBe(2);
  });

  it('wraps a long chain into rows so its text stays full size', async () => {
    const { layoutCard } = await import('../../src/lib/diagram/compile.ts');
    const { CardSchema } = await import('../../src/lib/diagram/spec.ts');
    const laid = layoutCard(CardSchema.parse((DIAGRAM_CARDS.chain as any[])[1]));
    expect(laid.k).toBeGreaterThan(0.95);
    const rects = laid.sketch.parts.flatMap((p) => p.shapes).filter((s) => s.kind === 'rect') as { y: number }[];
    expect(new Set(rects.map((r) => Math.round(r.y / 10))).size).toBeGreaterThanOrEqual(2); // more than one row
  });

  it('compiles several cards, each its own scene with its own title, and ends them all', () => {
    const { events } = run([
      { t: 'title', text: 'First' },
      { t: 'card', kind: 'steps', items: [{ id: 'a', text: 'One' }] },
      { t: 'step', show: ['a'], say: 'one' },
      { t: 'title', text: 'Second' },
      { t: 'card', kind: 'steps', items: [{ id: 'a', text: 'Two' }] },
      { t: 'step', show: ['a'], say: 'two' },
      { t: 'chips', options: ['x', 'y'] },
    ]);
    const begins = events.filter((e) => e.t === 'scene.begin') as any[];
    expect(begins.map((e) => [e.scene, e.title])).toEqual([['card-1', 'First'], ['card-2', 'Second']]);
    expect(events.filter((e) => e.t === 'scene.end').map((e) => e.scene)).toEqual(['card-1', 'card-2']);
    expect(events.find((e) => e.t === 'chips.add')?.scene).toBe('card-2');
    const narration = events.filter((e) => e.t === 'narration.add') as any[];
    expect(narration.map((e) => [e.scene, e.text])).toEqual([['card-1', 'one'], ['card-2', 'two']]);
  });

  it('reports an invalid card instead of drawing garbage', () => {
    const { compileIssues } = run([{ t: 'title', text: 'T' }, { t: 'card', kind: 'flow', nodes: [] }]);
    expect(compileIssues[0]).toMatch(/card: nodes/);
  });
});

describe('diagram text', () => {
  it.each([
    ['H2O', 'H₂O'],
    ['(CH3CO)2O', '(CH₃CO)₂O'],
    ['H3O+ forms', 'H₃O⁺ forms'],
    ['x^2 + y^2 = r^2', 'x² + y² = r²'],
    ['e^-x', 'e⁻ˣ'],
    ['Step 2: add 3 apples', 'Step 2: add 3 apples'],
    ['CO2 and O2', 'CO₂ and O₂'],
    ['F = m*a', 'F = m·a'],
    ['2*x^(2-1)', '2·x⁽²⁻¹⁾'],
    ['v_x (constant)', 'vₓ (constant)'],
    ['a_0 and x_i', 'a₀ and xᵢ'],
    ['user_id and max_depth', 'user_id and max_depth'],
    ['F_g and v_y', 'Fg and vy'],
  ])('formatScience(%s) = %s', (input, output) => {
    expect(formatScience(input)).toBe(output);
  });
});

describe('plot formulas', () => {
  it('evaluates allowed formulas', () => {
    expect(compileFormula('x^2')!(3)).toBe(9);
    expect(compileFormula('y = 2*sin(pi*x)')!(0.5)).toBeCloseTo(2);
    expect(compileFormula('exp(-x)')!(0)).toBe(1);
  });

  it.each(['import({})', 'x.constructor', 'evaluate("1")', 'f(x)', 'a + x', '[1,2]'])('rejects %s', (expr) => {
    expect(compileFormula(expr)).toBeNull();
  });

  it('solves where two curves cross, so marks are exact whatever the model computed', () => {
    const sample = (f: (x: number) => number) => Array.from({ length: 161 }, (_, i) => [i / 16, f(i / 16)] as [number, number]);
    const samples = new Map([['d', sample((x) => 9 - 0.8 * x)], ['s', sample((x) => 1 + 0.8 * x)], ['q', sample((x) => x * x)]]);
    const eq = resolveMark({ series: 'd', cross: 's' }, samples, 'd')!;
    expect(eq[0]).toBeCloseTo(5, 6);
    expect(eq[1]).toBeCloseTo(5, 6);
    const root = resolveMark({ series: 'q', cross: 's', x: 2 }, samples, 'q')!; // x^2 = 1 + 0.8x -> x = 1.5136...
    expect(root[0]).toBeCloseTo((0.8 + Math.sqrt(0.64 + 4)) / 2, 2); // within a thousandth: far below a pixel
    expect(resolveMark({ series: 'd', x: 2 }, samples, 'd')![1]).toBeCloseTo(7.4, 6);
  });

  it('picks round ticks', () => {
    expect(niceTicks(0, 10)).toEqual([0, 2, 4, 6, 8, 10]);
    expect(niceTicks(-1, 3, 4)).toEqual([-1, 0, 1, 2, 3]);
  });
});

describe('molecules', () => {
  it('lays out salicylic acid with an aromatic ring and labelled oxygens', () => {
    const mol = moleculeGeometry('OC(=O)c1ccccc1O')!;
    expect(mol.rings).toHaveLength(1);
    expect(mol.rings[0].aromatic).toBe(true);
    expect(mol.atoms.filter((a) => a.label).map((a) => a.label!.replace(/H/g, '')).sort()).toEqual(['O', 'O', 'O']);
    expect(mol.atoms.filter((a) => a.label?.includes('H'))).toHaveLength(2); // two OH groups
    expect(mol.bonds.filter((b) => b.order === 2)).toHaveLength(1); // C=O
  });

  it('draws stereo SMILES as a skeletal formula, without hydrogens on the ring carbons', () => {
    const plain = moleculeGeometry('OCC1OC(O)C(O)C(O)C1O')!;
    const stereo = moleculeGeometry('OC[C@H]1O[C@@H](O)[C@H](O)[C@@H](O)[C@H]1O')!;
    expect(stereo.atoms.length).toBe(plain.atoms.length);
    expect(stereo.atoms.filter((a) => a.el === 'H')).toEqual([]);
  });

  it('keeps notes under a molecule apart, however long they are', () => {
    const { compileIssues, objects } = run([
      { t: 'card', kind: 'molecule', molecules: [{ id: 'glc', smiles: 'OCC1OC(O)C(O)C(O)C1O', name: 'D-Glucose', note: 'Alpha-D-glucopyranose ring' }], notes: [
        { id: 'a', text: 'Anomeric carbon (C1)' }, { id: 'b', text: 'Hydroxyl group (-OH)' }, { id: 'c', text: 'CH2OH on carbon 5' },
      ] },
    ]);
    expect(compileIssues).toEqual([]);
    expectCleanLayout(objects);
  });

  it('returns null for invalid SMILES', () => {
    expect(moleculeGeometry('c1ccc(')).toBeNull();
  });
});

describe('lenient JSON', () => {
  it('repairs trailing commas and curly quotes, and still rejects real garbage', () => {
    expect(parseLenient('{"a":[1,2,],}')).toEqual({ a: [1, 2] });
    expect(parseLenient('{“a”:1}')).toEqual({ a: 1 });
    expect(parseLenient('{"p":{"D":[0,-2]"},"s":[1]}')).toEqual({ p: { D: [0, -2] }, s: [1] });
    expect(() => parseLenient('{"a":')).toThrow();
  });

  it('splits objects run together on one line and drops trailing chatter', () => {
    expect(splitObjects('{"t":"title","text":"a {b}"}{"t":"chips"}')).toEqual(['{"t":"title","text":"a {b}"}', '{"t":"chips"}']);
    expect(splitObjects('{"t":"chips"} hope this helps')).toEqual(['{"t":"chips"}']);
    expect(splitObjects('{"a":')).toEqual(['{"a":']);

    const out: string[] = [];
    const issues: string[] = [];
    const stream = new DiagramStream((l) => out.push(l), (i) => issues.push(i.error));
    stream.push('{"t":"title","text":"Layers of the Earth"}{"t":"card","kind":"steps","items":[{"id":"s1","text":"Crust"}]}\n');
    stream.push('{"t":"step","show":["s1"],"say":"The crust is thin."} {"t":"chips","options":["Plates","Core"]}\n');
    stream.end();
    expect(issues).toEqual([]);
    expect(out.some((l) => l.includes('"Layers of the Earth"'))).toBe(true);
    expect(out.some((l) => l.includes('chips.add'))).toBe(true);
  });
});

describe('geometry labels', () => {
  it('keeps labels apart when arrows share a tip, and writes a repeated label at most twice', () => {
    // The shape of a live failure: a ray diagram whose rays all end at two points, each ray labelled.
    const { objects, compileIssues } = run([
      { t: 'card', kind: 'geometry', points: { L: [-6, 0], R: [6, 0], C: [0, 1], D: [0, -1], E: [-0.5, 0.4], P: [2, 1], Q: [-2, 1], S: [2, -1.2] }, shapes: [
        { id: 'lens', type: 'box', pts: ['C'], w: 0.3, h: 2, text: 'Convex Lens' },
        { id: 'eye', type: 'box', pts: ['E'], w: 0.3, h: 0.3, text: 'Eye' },
        { id: 'a1', type: 'arrow', pts: ['C', 'L'], text: 'Parallel ray' },
        { id: 'a2', type: 'arrow', pts: ['D', 'L'], text: 'Parallel ray' },
        { id: 'a3', type: 'arrow', pts: ['E', 'L'], text: 'Parallel ray' },
        { id: 'b1', type: 'arrow', pts: ['C', 'R'], text: 'Parallel ray' },
        { id: 'b2', type: 'arrow', pts: ['D', 'R'], text: 'Parallel ray' },
        { id: 'c1', type: 'arrow', pts: ['L', 'P'], text: 'Through focus' },
        { id: 'c2', type: 'arrow', pts: ['L', 'Q'], text: 'Through focus' },
        { id: 'c3', type: 'arrow', pts: ['R', 'S'], text: 'Through focus' },
        { id: 'c4', type: 'arrow', pts: ['E', 'P'], text: 'Through focus' },
        { id: 'v', type: 'arrow', pts: ['L', 'R'], text: 'v (resultant)' },
        { id: 'vy', type: 'arrow', pts: ['D', 'R'], text: 'v_y (vertical)' },
      ] },
    ]);
    expect(compileIssues).toEqual([]);
    expectCleanLayout(objects);
    const texts = objects.filter((o) => o.type === 'text').map((o) => (o as { text: string }).text);
    expect(texts.filter((t) => t === 'Parallel ray').length).toBeLessThanOrEqual(2);
    expect(texts.filter((t) => t === 'Through focus').length).toBeLessThanOrEqual(2);
    expect(texts).toContain('v (resultant)');
    expect(texts).toContain('vy (vertical)');
  });

  it('accepts descriptive point names and a coordinate written where a point name belongs', () => {
    const { compileIssues, objects } = run([
      { t: 'card', kind: 'geometry', points: { launch: [0, 0], apex: [5, 3] }, shapes: [
        { id: 'v', type: 'arrow', pts: ['launch', 'apex'], text: 'v0' },
        { id: 'g', type: 'arrow', pts: ['apex', '5,1.8'], text: 'g' },
      ] },
    ]);
    expect(compileIssues).toEqual([]);
    expect(objects.filter((o) => o.type === 'path')).toHaveLength(2);
    // Working names are not written on the figure.
    expect(objects.filter((o) => o.type === 'text').map((o) => (o as { text: string }).text).sort()).toEqual(['g', 'v0']);
  });

  it('names the points of a figure, but not the construction points of a physical diagram', () => {
    const texts = (lines: object[]) => run(lines).objects.filter((o) => o.type === 'text').map((o) => (o as { text: string }).text);
    expect(texts(DIAGRAM_CARDS.geometry)).toEqual(expect.arrayContaining(['A', 'B', 'C']));
    const rays = texts(DIAGRAM_CARDS.lens);
    for (const name of ['A', 'B', 'T', 'M']) expect(rays).not.toContain(name);
    expect(rays.filter((t) => t === 'F')).toHaveLength(2); // both focal points keep their symbol
  });

  it('labels a trajectory away from its apex, clear of what is marked there', () => {
    const { objects } = run([
      { t: 'card', kind: 'geometry', points: { O: [0, 0], H: [5, 2.5], L: [10, 0], G: [5, 1.2] }, shapes: [
        { id: 'path', type: 'curve', pts: ['O', 'H', 'L'], text: 'parabolic trajectory', dashed: true },
        { id: 'g', type: 'arrow', pts: ['H', 'G'], text: 'g (downward)' },
        { id: 'peak', type: 'circle', pts: ['H'], r: 0.08, fill: true, text: 'peak (vy = 0)' },
      ] },
    ]);
    expectCleanLayout(objects);
  });

  it('moves a force arrow shorter than its body out to the body edge', () => {
    const { objects } = run([
      { t: 'card', kind: 'geometry', points: { C: [0, 0], F: [-0.5, 0], R: [4, 0] }, shapes: [
        { id: 'block', type: 'box', pts: ['C'], w: 2, h: 1.2, text: 'm' },
        { id: 'fr', type: 'arrow', pts: ['C', 'F'], text: 'friction', tone: 'warn' },
        { id: 'f', type: 'arrow', pts: ['C', 'R'], text: 'F' },
      ] },
    ]);
    const box = objects.find((o) => o.type === 'rect') as Extract<SceneObject, { type: 'rect' }>;
    const friction = objects.filter((o) => o.type === 'path')[0] as Extract<SceneObject, { type: 'path' }>;
    const xs = [...friction.d.matchAll(/[ML] ([\d.-]+) /g)].map((m) => +m[1]);
    // Starts on the left edge and points away from the block; none of it is inside.
    expect(xs[0]).toBeCloseTo(box.at[0], 0);
    expect(xs[1]).toBeLessThan(xs[0]);
    expectCleanLayout(objects);
  });

  it('takes coordinates written inside pts, and leaves the ends of a dashed line unnamed', () => {
    const { compileIssues, objects } = run([
      { t: 'card', kind: 'geometry', points: { O: [0, 0], P: [3, 4], L: [-5, 0], R: [5, 0] }, shapes: [
        { id: 'axis', type: 'segment', pts: ['L', 'R'], dashed: true },
        { id: 'r', type: 'segment', pts: ['O', 'P'], text: 'r = 5' },
        { id: 'drop', type: 'segment', pts: ['P', [3, 0]] },
      ] },
    ]);
    expect(compileIssues).toEqual([]);
    expect(objects.filter((o) => o.type === 'path')).toHaveLength(3);
    const texts = objects.filter((o) => o.type === 'text').map((o) => (o as { text: string }).text);
    expect(texts).toEqual(expect.arrayContaining(['O', 'P', 'r = 5']));
    expect(texts).not.toContain('L');
    expect(texts).not.toContain('R');
  });

  it('draws a curve through three points as the parabola through them', () => {
    const { objects } = run([
      { t: 'card', kind: 'geometry', points: { O: [0, 0], H: [5, 2.5], L: [10, 0] }, shapes: [{ id: 'path', type: 'curve', pts: ['O', 'H', 'L'], dashed: true }] },
    ]);
    const path = objects.find((o) => o.type === 'path') as Extract<SceneObject, { type: 'path' }>;
    expect(path.dash).toBe('dashed');
    const pts = [...path.d.matchAll(/[ML] ([\d.-]+) ([\d.-]+)/g)].map((m) => [+m[1], +m[2]]);
    const [x0, x1] = [pts[0][0], pts[pts.length - 1][0]];
    const [yBase, yApex] = [pts[0][1], Math.min(...pts.map((p) => p[1]))];
    // y = 4h * t(1 - t) for a parabola through (0,0), (1/2, h), (1,0); canvas y grows downward.
    for (const [x, y] of pts) {
      const t = (x - x0) / (x1 - x0);
      expect(yBase - y).toBeCloseTo(4 * (yBase - yApex) * t * (1 - t), 0);
    }
  });
});

describe('lenient card values', () => {
  it('shortens an over-long label instead of rejecting the card', () => {
    const long = 'Ray refracted through the principal focus F on the far side';
    const { compileIssues, objects } = run([
      { t: 'card', kind: 'geometry', points: { A: [0, 0], B: [4, 2] }, shapes: [{ id: 'r', type: 'arrow', pts: ['A', 'B'], text: long }] },
    ]);
    expect(compileIssues).toEqual([]);
    const label = objects.find((o) => o.type === 'text') as { text: string };
    expect(label.text.length).toBeLessThanOrEqual(30);
    expect(label.text.endsWith('…')).toBe(true);
  });

  it('gives an untitled reaction card a title from its content', () => {
    const { events } = run([
      { t: 'card', kind: 'reaction', reactants: [{ id: 'p', name: 'Phenol' }], products: [{ id: 's', name: 'Salicylaldehyde' }] },
    ]);
    expect(events[0]).toMatchObject({ t: 'scene.begin', title: 'Phenol → Salicylaldehyde' });
  });

  it('titles an untitled flow from its first and last nodes', () => {
    const { events } = run([
      { t: 'card', kind: 'flow', nodes: [{ id: 'g', text: 'Ground state' }, { id: 'e', text: 'Excited state' }, { id: 'p', text: 'Photon emitted' }], edges: [{ from: 'g', to: 'e' }, { from: 'e', to: 'p' }] },
    ]);
    expect(events[0]).toMatchObject({ t: 'scene.begin', title: 'Ground state → Photon emitted' });
  });
});

describe('lesson prompt', () => {
  it('teaches only examples the engine accepts and draws cleanly', () => {
    const examples = LESSON_SYSTEM_PROMPT.split('\n')
      .filter((l) => l.includes('{"t":"card","kind":"') && !l.includes('"kind":"..."'))
      .map((l) => splitObjects(l.slice(l.indexOf('{"t":"card"')))[0]);
    expect(examples.length).toBeGreaterThanOrEqual(15);
    const kinds = new Set<string>();
    for (const example of examples) {
      const card = JSON.parse(example);
      expect(CardSchema.safeParse(card).success, example.slice(0, 70)).toBe(true);
      kinds.add(card.kind);
      const { compileIssues, objects } = run([card]);
      expect(compileIssues, example.slice(0, 70)).toEqual([]);
      expectCleanLayout(objects);
    }
    // Every kind the engine draws has an example.
    expect([...kinds].sort()).toEqual(CardSchema.options.map((o) => o.shape.kind.value).sort());
  });
});

describe('hand-drawn strokes', () => {
  const dist = (p: number[], a: number[], b: number[]) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / len;
  };

  it('keeps every vertex exact and strays from the true line by at most a few pixels', () => {
    const tri: [number, number][] = [[0, 0], [300, 0], [0, 220]];
    const drawn = handPolyline(tri, 'tri', true);
    for (const v of tri) expect(drawn.some((p) => p[0] === v[0] && p[1] === v[1])).toBe(true);
    const off = drawn.map((p) => Math.min(dist(p, tri[0], tri[1]), dist(p, tri[1], tri[2]), dist(p, tri[2], tri[0])));
    // Every drawn point lies within 3 px of one of the three true sides...
    expect(Math.max(...off)).toBeLessThan(3);
    // ...but it is not the ruled line: somewhere it visibly leaves it.
    expect(Math.max(...off)).toBeGreaterThan(0.3);
    // And it is the same every time.
    expect(handPolyline(tri, 'tri', true)).toEqual(drawn);
  });

  it('leaves short strokes and anything with curves exactly as given', () => {
    expect(handPolyline([[0, 0], [10, 0]], 'tick')).toEqual([[0, 0], [10, 0]]);
    expect(handPathD('M 0 0 Q 5 5 10 0', 'q')).toBeNull();
    expect(handPathD('M 0 0 A 5 5 0 0 1 10 0', 'a')).toBeNull();
    const d = handPathD('M 0 0 L 200 0', 'line')!;
    expect(d.startsWith('M 0.0 0.0')).toBe(true);
    expect(d.endsWith('L 200.0 0.0')).toBe(true);
  });

  it('marks ruled lines as hand-drawn and sampled curves as exact', () => {
    const { objects } = run(DIAGRAM_CARDS.tangent);
    const paths = objects.filter((o): o is Extract<SceneObject, { type: 'path' }> => o.type === 'path');
    const curve = paths.reduce((a, b) => (a.d.length > b.d.length ? a : b));
    expect(curve.rough).toBe(false); // the plotted function
    expect(paths.some((p) => p.rough)).toBe(true); // axes
  });
});

describe('circuit and atom cards', () => {
  it('draws parallel branches as branches, each with its own label', () => {
    const { objects, compileIssues } = run(DIAGRAM_CARDS.circuit);
    expect(compileIssues).toEqual([]);
    const texts = objects.filter((o) => o.type === 'text').map((o) => (o as { text: string }).text);
    expect(texts).toEqual(expect.arrayContaining(['R₁ = 4 Ω', 'R₂ = 6 Ω', 'R₃ = 3 Ω', '12 V', 'Lamp', 'I = 2 A']));
    expectCleanLayout(objects);
  });

  it('places exactly the electrons the shells say, on their rings', () => {
    const { objects } = run(DIAGRAM_CARDS.bohr);
    const ellipses = objects.filter((o): o is Extract<SceneObject, { type: 'ellipse' }> => o.type === 'ellipse');
    const rings = ellipses.filter((e) => !e.fill).sort((a, b) => a.rx - b.rx);
    const electrons = ellipses.filter((e) => e.fill && e.rx < 8);
    expect(rings).toHaveLength(3);
    expect(electrons).toHaveLength(2 + 8 + 1);
    const [cx, cy] = rings[0].center;
    const onRing = (r: number) => electrons.filter((e) => Math.abs(Math.hypot(e.center[0] - cx, e.center[1] - cy) - r) < 1).length;
    expect(rings.map((ring) => onRing(ring.rx))).toEqual([2, 8, 1]);
  });
});

describe('ray diagrams worked out by the engine', () => {
  it('solves the mirror and lens equations', () => {
    // Concave mirror, f = 2, object at 5: 1/v = 1/2 - 1/5, so v = 10/3 (real), m = -2/3 (inverted, smaller).
    expect(solveImage('concave-mirror', 2, 5)!.v).toBeCloseTo(10 / 3, 6);
    expect(solveImage('concave-mirror', 2, 5)!.m).toBeCloseTo(-2 / 3, 6);
    // Convex lens as a magnifier, f = 3, object at 1.8: v = -4.5 (virtual), m = +2.5 (upright, larger).
    expect(solveImage('convex-lens', 3, 1.8)!.v).toBeCloseTo(-4.5, 6);
    expect(solveImage('convex-lens', 3, 1.8)!.m).toBeCloseTo(2.5, 6);
    // Diverging elements always give a virtual, upright, smaller image.
    for (const element of ['convex-mirror', 'concave-lens'] as const) {
      for (const u of [0.5, 2, 10]) {
        const { v, m } = solveImage(element, 2, u)!;
        expect(v).toBeLessThan(0);
        expect(m).toBeGreaterThan(0);
        expect(m).toBeLessThan(1);
      }
    }
    // Object at the focus: no finite image.
    expect(solveImage('concave-mirror', 2, 2)).toBeNull();
  });

  it('draws both rays through the image point and states what kind of image it is', () => {
    const { objects, compileIssues } = run(DIAGRAM_CARDS.mirror);
    expect(compileIssues).toEqual([]);
    expectCleanLayout(objects);
    const texts = objects.filter((o) => o.type === 'text').map((o) => (o as { text: string }).text);
    expect(texts).toEqual(expect.arrayContaining(['F', 'C', 'Object', 'Image', 'Concave mirror']));
    expect(texts.find((t) => t.startsWith('Real'))).toBe('Real, inverted, diminished   (v = 3.33, m = −0.67)');

    // The image arrow's tip is where the two outgoing rays cross: each ray's last stroke passes within a pixel of it.
    const paths = objects.filter((o): o is Extract<SceneObject, { type: 'path' }> => o.type === 'path' && o.arrow === 'end');
    const ends = (p: { d: string }) => [...p.d.matchAll(/[ML] ([\d.-]+) ([\d.-]+)/g)].map((m) => [+m[1], +m[2]]);
    const [objectArrow, ray1, ray2, imageArrow] = paths.map(ends);
    expect(objectArrow).toHaveLength(2);
    const tip = imageArrow[1];
    for (const ray of [ray1, ray2]) {
      const [a, b] = ray;
      const off = Math.abs((b[0] - a[0]) * (a[1] - tip[1]) - (a[0] - tip[0]) * (b[1] - a[1])) / Math.hypot(b[0] - a[0], b[1] - a[1]);
      expect(off).toBeLessThan(1);
    }
  });

  it('handles every element, an object at the focus, and an object far inside it', () => {
    for (const element of ['concave-mirror', 'convex-mirror', 'convex-lens', 'concave-lens'] as const) {
      for (const distance of [0.6, 2, 2.4, 9]) {
        const { compileIssues, objects } = run([{ t: 'card', kind: 'optics', element, f: 2, object: { distance, height: 1 } }]);
        expect(compileIssues, `${element} at ${distance}`).toEqual([]);
        expectCleanLayout(objects);
      }
    }
  });
});

/**
 * The owner's report (2026-11-12): a nephron, guard cells and chlorophyll all
 * came out as "the same oval within an oval", and the neuron and the heart
 * were "exactly the same as last time": the first went through one template
 * of blobs in a bubble, the other two were drawings stored in the app. Every
 * picture of a thing is now drawn by the model itself, part by part.
 */
describe('drawings made by the model', () => {
  const part = (id: string, shapes: object[], extra: object = {}) => ({ t: 'part', id, text: id, shapes, ...extra });
  const open = [{ t: 'title', text: 'A thing' }, { t: 'plan', text: 'not shown' }, { t: 'card', kind: 'drawing', box: [40, 40, 560, 340] }];
  const texts = (objects: SceneObject[]) => objects.filter((o) => o.type === 'text').map((o) => (o as { text: string }).text);
  const paths = (objects: SceneObject[]) => objects.filter((o): o is Extract<SceneObject, { type: 'path' }> => o.type === 'path');

  it('no kind of card is a stored picture or a set of ready-made shapes any more', () => {
    expect(CardSchema.safeParse({ kind: 'figure', subject: 'neuron' }).success).toBe(false);
    expect(CardSchema.safeParse({ kind: 'illustration', parts: [{ id: 'a', glyph: 'nucleus', at: [0.5, 0.5] }] }).success).toBe(false);
    expect(LESSON_SYSTEM_PROMPT).not.toMatch(/ready-made|glyph/);
    expect(LESSON_SYSTEM_PROMPT).toContain('"kind":"drawing"');
  });

  it('draws what real models wrote for the subjects that used to break, each differently and all on the card', () => {
    const drawn = Object.fromEntries(['nephron', 'guard-cells', 'chlorophyll', 'neuron', 'heart', 'cell'].map((name) => [name, run(DIAGRAM_CARDS[name])]));
    for (const [name, r] of Object.entries(drawn)) {
      expect(r.compileIssues, name).toEqual([]);
      expect(r.issues, name).toEqual([]);
      expect(texts(r.objects).length, `${name} labels`).toBeGreaterThanOrEqual(5);
      for (const o of paths(r.objects)) {
        const n = (o.d.match(/-?\d+\.?\d*/g) ?? []).map(Number);
        expect(Math.min(...n), `${name} ${o.id}`).toBeGreaterThanOrEqual(-2);
        expect(Math.max(...n), `${name} ${o.id}`).toBeLessThanOrEqual(CANVAS.w + 2);
      }
    }
    // Different subjects are different drawings: no two share their outlines.
    const outline = (name: string) => paths(drawn[name].objects).filter((o) => o.role !== 'ink').map((o) => o.d).join('|');
    expect(new Set(Object.keys(drawn).map(outline)).size).toBe(6);
    expect(texts(drawn.nephron.objects)).toEqual(expect.arrayContaining(['Glomerulus', 'Loop of Henle', 'Collecting duct']));
    // The model's own plan is never shown.
    expect(texts(drawn.nephron.objects).join(' ')).not.toMatch(/cross-section|flow running/);
  });

  it('draws each part the moment its line arrives, with what is said about it', () => {
    const events: EventBody[] = [];
    const compiler = new DiagramCompiler((e) => events.push(e));
    for (const l of open) compiler.line(l);
    expect(events).toEqual([]); // nothing is shown until there is something to draw
    compiler.line(part('cup', [{ d: 'M 100 100 C 100 40 220 40 220 100 C 220 160 100 160 100 100 Z', fill: true }], { say: 'The cup comes first.' }));
    expect(events.map((e) => e.t)).toEqual(expect.arrayContaining(['scene.begin', 'object.add', 'narration.add', 'group.commit']));
    const before = events.length;
    compiler.line(part('tube', [{ tube: 'M 220 100 C 300 60 380 140 460 100', w: 16 }]));
    expect(events.length).toBeGreaterThan(before);
    expect(events.at(-1)!.t).toBe('group.commit');
  });

  it('reads every form of shape, and draws a vessel as one thick stroke of solid colour', () => {
    const { objects, compileIssues } = run([
      ...open,
      part('all', [
        { d: 'M 100 100 L 200 100 Q 250 150 200 200 Z', fill: true },
        { tube: 'M 60 300 L 540 300', w: 20 },
        { circle: [300, 190, 40], fill: 'strong' },
        { ellipse: [300, 190, 60, 20, 30], fill: 'light' },
        { line: [50, 50, 550, 50], dashed: true, arrow: true, ink: true },
        { dots: [[100, 250], [120, 250], [140, 250]], r: 3 },
      ]),
    ]);
    expect(compileIssues).toEqual([]);
    const drawn = paths(objects);
    // The line asked for in ink is in ink, whatever the part's colour (the label's leader is the other ink line).
    expect(drawn.some((o) => o.dash === 'dashed' && o.arrow === 'end' && o.role === 'ink')).toBe(true);
    // The vessel: not an outline but one stroke, unfilled, as wide on the card as the model drew it (20 units at this drawing's scale).
    const vessel = drawn.find((o) => o.width > 8)!;
    expect(vessel.fill).toBe(false);
    expect(vessel.d.match(/[A-Z]/g)).toEqual(['M', 'L']);
    const [x1, , x2] = (vessel.d.match(/-?\d+\.?\d*/g) ?? []).map(Number);
    expect(vessel.width).toBeCloseTo(20 * ((x2 - x1) / 480), 0);
    // Circles and ellipses are loops drawn by hand (not perfect ellipses), tinted as asked.
    expect(objects.filter((o) => o.type === 'ellipse')).toHaveLength(0);
    expect(drawn.filter((o) => o.fill).map((o) => o.fillOpacity).sort()).toEqual([0.08, 0.3, 0.58]);
    // Outlines are firm.
    expect(Math.min(...drawn.filter((o) => o.role !== 'ink' && o.width < 8).map((o) => o.width))).toBeGreaterThanOrEqual(2);
  });

  it('draws fibres that branch and capsules strung along a line, the same way every time for the same part', () => {
    const lines = [
      ...open,
      part('dendrites', [{ branches: [140, 190], r: 30, from: 60, to: 300, n: 7, len: 50 }]),
      part('terminals', [{ branches: [470, 190], from: -40, to: 40, n: 4, len: 50, bulbs: true }]),
      part('myelin', [{ beads: 'M 190 190 L 460 190', n: 4, w: 22, gap: 10 }]),
    ];
    const { objects, compileIssues } = run(lines);
    expect(compileIssues).toEqual([]);
    const drawn = paths(objects).filter((o) => o.role !== 'ink');
    const curves = drawn.filter((o) => o.d.includes('Q'));
    // Seven fibres with two twigs each, and four fibres that end in a bulb instead.
    expect(curves).toHaveLength(7 * 3 + 4);
    expect(objects.filter((o) => o.type === 'ellipse')).toHaveLength(4);
    // No two fibres are the same stroke.
    expect(new Set(curves.map((o) => o.d)).size).toBe(curves.length);
    // Four capsules: closed, tinted, the same size, one after another along the line with a gap between.
    const capsules = drawn.filter((o) => o.fill && o.d.trim().endsWith('Z'));
    expect(capsules).toHaveLength(4);
    const spans = capsules.map((o) => {
      const n = (o.d.match(/-?\d+\.?\d*/g) ?? []).map(Number);
      const xs = n.filter((_, i) => i % 2 === 0);
      return [Math.min(...xs), Math.max(...xs)];
    });
    for (let i = 1; i < spans.length; i++) {
      expect(spans[i][0]).toBeGreaterThan(spans[i - 1][1]);
      expect(spans[i][1] - spans[i][0]).toBeCloseTo(spans[0][1] - spans[0][0], 0);
    }
    // The same lesson draws the same picture.
    expect(run(lines).objects).toEqual(objects);
  });

  it('labels a wide picture above and below it, and a tall one in a column on each side, whichever lets it be drawn larger', () => {
    expect(drawingView([40, 96, 548, 284]).rows).toBe(true);
    expect(drawingView([176, 50, 446, 318]).rows).toBe(false);
    const wide = run([{ t: 'card', kind: 'drawing', box: [40, 96, 548, 284] }, part('above', [{ circle: [140, 150, 20] }]), part('below', [{ circle: [400, 240, 20] }]), part('vessel', [{ tube: 'M 60 190 L 540 190', w: 4 }])]);
    const labels = wide.objects.filter((o): o is Extract<SceneObject, { type: 'text' }> => o.type === 'text');
    const [above, below] = [labels.find((l) => l.text === 'above')!, labels.find((l) => l.text === 'below')!];
    expect(labels.every((l) => l.anchor === 'middle')).toBe(true);
    const ys = paths(wide.objects).flatMap((o) => (o.d.match(/-?\d+\.?\d*/g) ?? []).map(Number).filter((_, i) => i % 2 === 1));
    // Each label stands outside the picture, on the side its part is on, and over (or under) the part itself.
    expect(above.at[1]).toBeLessThan(Math.min(...ys.filter((y) => y > above.at[1] + 2)));
    expect(below.at[1]).toBeGreaterThan(above.at[1] + 100);
    expect(Math.abs(above.at[0] - below.at[0])).toBeGreaterThan(150);
    // The wide picture fills the card's width: nine tenths of it, where columns of labels would have left it half.
    const vessel = paths(wide.objects).find((o) => o.role !== 'ink' && o.d.match(/[A-Z]/g)?.join('') === 'ML')!;
    const [x1, , x2] = (vessel.d.match(/-?\d+\.?\d*/g) ?? []).map(Number);
    expect((x2 - x1) / CANVAS.w).toBeGreaterThan(0.75);
  });

  it('understands path data as models write it, and stops at what it cannot read', () => {
    expect(parsePath('M 10 10 l 5 0 h 5 v 5 z').map((s) => s.c).join('')).toBe('MLLLZ');
    expect(parsePath('M10,10C20,0 30,0 40,10S60,20 70,10')).toHaveLength(3);
    const smooth = parsePath('M 0 0 C 0 10 10 10 10 0 S 20 -10 20 0')[2] as { c1: number[] };
    expect(smooth.c1).toEqual([10, -10]); // the mirror of the curve before it
    expect(parsePath('M 0 0 Q 5 5 10 0 T 20 0')[2]).toMatchObject({ c: 'Q', ctrl: [15, -5] });
    expect(parsePath('M 0 0 A 5 5 0 0 1 10 0')[1]).toEqual({ c: 'L', p: [10, 0] });
    expect(parsePath('M 0 0 L 10 10 X 5 5 L 20 20')).toHaveLength(2);
    expect(parsePath('L 10 10')).toEqual([]);
    expect(parsePath('hello')).toEqual([]);
  });

  it("ends each label's line on the part itself, wherever the model said it was", () => {
    // The model's "at" is thirty units off the circle it drew (seen with real models: leaders ended in mid-air).
    const { objects } = run([...open, part('ring', [{ circle: [300, 190, 60] }], { at: [420, 100] })]);
    const leader = paths(objects).find((o) => o.role === 'ink')!;
    const [x, y] = (leader.d.match(/-?\d+\.?\d*/g) ?? []).map(Number).slice(-2);
    const ring = (paths(objects).find((o) => o.role !== 'ink')!.d.match(/-?\d+\.?\d*/g) ?? []).map(Number);
    const nearest = Math.min(...Array.from({ length: ring.length / 2 }, (_, i) => Math.hypot(ring[2 * i] - x, ring[2 * i + 1] - y)));
    expect(nearest).toBeLessThan(1);
  });

  it('keeps labels apart as they arrive, and puts a part that lies across the middle on the emptier side', () => {
    const { objects } = run([
      ...open,
      part('one', [{ circle: [120, 190, 30] }]),
      part('two', [{ circle: [120, 200, 20] }]),
      part('three', [{ circle: [130, 195, 10] }]),
      part('pore', [{ ellipse: [300, 190, 40, 90, 0] }]),
    ]);
    const labels = objects.filter((o): o is Extract<SceneObject, { type: 'text' }> => o.type === 'text' && o.size !== 'h1');
    for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) expect(overlap(textBox(labels[i]), textBox(labels[j])), `${labels[i].text} / ${labels[j].text}`).toBe(false);
    expect(labels.find((l) => l.text === 'pore')!.anchor).toBe('start'); // the right-hand column: three labels already stand on the left
  });

  it('fits the picture to the box the model declares, and ignores a box that makes no sense', () => {
    expect(drawingView([200, 150, 400, 260])).toMatchObject({ x0: 192, y0: 142, x1: 408, y1: 268 });
    for (const box of [undefined, [0, 0, 10, 10], [0, 0, 5000, 5000], [1, 2, 3], [0, 0, NaN, 100]]) expect(drawingView(box)).toMatchObject({ x0: 0, y0: 0, x1: 600, y1: 380 });
    // A drawing made small in the middle of the canvas is still large on the card, and its labels are the same size as any other's.
    const drawn = (box: number[]) => {
      const { objects } = run([{ t: 'card', kind: 'drawing', box }, part('a', [{ line: [box[0], box[1], box[2], box[1]] }])]);
      const [x1, , x2] = (paths(objects)[0].d.match(/-?\d+\.?\d*/g) ?? []).map(Number);
      const label = objects.find((o) => o.type === 'text') as Extract<SceneObject, { type: 'text' }>;
      return { width: x2 - x1, px: label.px };
    };
    const small = drawn([200, 150, 400, 260]);
    const full = drawn([40, 40, 560, 326]);
    expect(small.width).toBeGreaterThan(220);
    expect(full.width).toBeGreaterThan(300);
    expect(small.px).toBe(17);
    expect(full.px).toBe(17);
  });

  it('loses only the shape or the part that cannot be read, never the drawing', () => {
    const { objects, compileIssues } = run([
      ...open,
      part('good', [{ circle: [300, 190, 50] }, { d: 'not a path' }, { circle: 'round' }, {}]),
      part('bad', [{ d: 'nonsense' }]),
      { t: 'part', id: 'worse' },
      part('good', [{ circle: [200, 190, 20] }]), // the same id again is another part
    ]);
    expect(paths(objects).filter((o) => o.role !== 'ink')).toHaveLength(2);
    expect(compileIssues).toHaveLength(2);
    expect(compileIssues.join(' ')).toMatch(/part bad: none of its shapes could be drawn/);
  });

  it('shows nothing at all for a drawing none of whose parts could be drawn, so the next model is tried', () => {
    const { events } = run([...open, part('bad', [{ d: 'nonsense' }])]);
    expect(events).toEqual([]);
  });

  it('accepts parts written inside the card line, and parts with no card line before them', () => {
    const inline = run([{ t: 'card', kind: 'drawing', parts: [part('a', [{ circle: [300, 190, 50] }]), part('b', [{ circle: [100, 190, 20] }])] }]);
    expect(texts(inline.objects)).toEqual(expect.arrayContaining(['a', 'b']));
    const bare = run([{ t: 'title', text: 'Bare' }, part('a', [{ circle: [300, 190, 50] }])]);
    expect(texts(bare.objects)).toEqual(expect.arrayContaining(['Bare', 'a']));
  });
});
