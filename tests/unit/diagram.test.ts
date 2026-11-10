import { describe, it, expect } from 'vitest';
import { DiagramCompiler, CANVAS, type EventBody } from '../../src/lib/diagram/compile.ts';
import { SlipPadEventStream, type StreamIssue } from '../../src/lib/drawing-engine/event-stream.ts';
import type { SlipPadEvent, SceneObject } from '../../src/lib/drawing-engine/protocol.ts';
import { formatScience, textWidth } from '../../src/lib/diagram/text.ts';
import { compileFormula, niceTicks } from '../../src/lib/diagram/layouts/plot.ts';
import { moleculeGeometry } from '../../src/lib/diagram/layouts/chem.ts';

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

function expectCleanLayout(objects: SceneObject[]) {
  const texts = objects.filter((o): o is Extract<SceneObject, { type: 'text' }> => o.type === 'text');
  const rects = objects.filter((o): o is Extract<SceneObject, { type: 'rect' }> => o.type === 'rect');
  const boxes = texts.map(textBox);
  for (const [i, b] of boxes.entries()) {
    expect(b[0], `"${texts[i].text}" left of canvas`).toBeGreaterThanOrEqual(-1);
    expect(b[2], `"${texts[i].text}" right of canvas`).toBeLessThanOrEqual(CANVAS.w + 1);
    expect(b[1], `"${texts[i].text}" above canvas`).toBeGreaterThanOrEqual(-1);
    expect(b[3], `"${texts[i].text}" below canvas`).toBeLessThanOrEqual(CANVAS.h + 1);
    for (let j = i + 1; j < boxes.length; j++) {
      expect(overlap(b, boxes[j]), `"${texts[i].text}" overlaps "${texts[j].text}"`).toBe(false);
    }
    for (const r of rects) {
      const rb: Box = [r.at[0], r.at[1], r.at[0] + r.size[0], r.at[1] + r.size[1]];
      if (overlap(b, rb)) expect(inside(b, rb), `"${texts[i].text}" is half inside a box`).toBe(true);
    }
  }
}

const CARDS: Record<string, object[]> = {
  flow: [
    { t: 'title', text: 'Photosynthesis' },
    { t: 'card', kind: 'flow', dir: 'LR', nodes: [
      { id: 'light', text: 'Sunlight', tone: 'accent', shape: 'round' },
      { id: 'lr', text: 'Light reactions (thylakoid)' },
      { id: 'atp', text: 'ATP + NADPH', tone: 'input' },
      { id: 'calvin', text: 'Calvin cycle (stroma)' },
      { id: 'sugar', text: 'C6H12O6', tone: 'output', shape: 'round' },
      { id: 'o2', text: 'O2 released', tone: 'muted' },
    ], edges: [
      { from: 'light', to: 'lr', text: 'photons' }, { from: 'lr', to: 'atp' }, { from: 'atp', to: 'calvin', text: 'energy' },
      { from: 'calvin', to: 'sugar' }, { from: 'lr', to: 'o2', text: 'splits H2O' },
    ] },
    { t: 'step', show: ['light', 'lr'], say: 'Light hits chlorophyll in the thylakoids.' },
    { t: 'step', show: ['atp', 'o2'], say: 'That makes ATP and NADPH and releases oxygen.' },
    { t: 'step', show: ['calvin', 'sugar'], say: 'The Calvin cycle uses them to build glucose.' },
    { t: 'chips', options: ['Calvin cycle', 'C4 plants'] },
  ],
  cycle: [
    { t: 'title', text: 'Water cycle' },
    { t: 'card', kind: 'cycle', center: 'Sun drives it', nodes: [
      { id: 'evap', text: 'Evaporation' }, { id: 'cond', text: 'Condensation' }, { id: 'prec', text: 'Precipitation' }, { id: 'coll', text: 'Collection' },
    ] },
    { t: 'step', show: ['evap', 'cond'], say: 'Water evaporates and condenses into clouds.' },
    { t: 'step', show: ['prec', 'coll'], say: 'It falls as rain and collects again.' },
  ],
  sequence: [
    { t: 'title', text: 'TCP three-way handshake' },
    { t: 'card', kind: 'sequence', actors: [{ id: 'c', text: 'Client' }, { id: 's', text: 'Server' }], messages: [
      { from: 'c', to: 's', text: 'SYN (seq = x)' }, { from: 's', to: 'c', text: 'SYN-ACK (seq = y, ack = x+1)' }, { from: 'c', to: 's', text: 'ACK (ack = y+1)' },
    ] },
    { t: 'step', show: ['c', 's', 'm1'], say: 'The client opens with SYN.' },
    { t: 'step', show: ['m2'], say: 'The server acknowledges and sends its own SYN.' },
    { t: 'step', show: ['m3'], say: 'The client acknowledges; the connection is open.' },
  ],
  plot: [
    { t: 'title', text: 'Supply and demand' },
    { t: 'card', kind: 'plot', x: { label: 'Quantity', min: 0, max: 10 }, y: { label: 'Price', min: 0, max: 10 }, series: [
      { id: 'd', expr: '9 - 0.8x', text: 'Demand', tone: 'main' }, { id: 's', expr: '1 + 0.8x', text: 'Supply', tone: 'output' },
    ], marks: [{ id: 'eq', x: 5, y: 5, text: 'Equilibrium' }], guides: [{ id: 'p', y: 5, text: 'P* = 5' }] },
    { t: 'step', show: ['d'], say: 'Demand falls as price rises.' },
    { t: 'step', show: ['s'], say: 'Supply rises with price.' },
    { t: 'step', show: ['eq', 'p'], say: 'They meet at the equilibrium price.' },
  ],
  calculus: [
    { t: 'title', text: 'Area under x^2' },
    { t: 'card', kind: 'plot', x: { label: 'x', min: -1, max: 3 }, series: [{ id: 'f', expr: 'x^2', text: 'f(x) = x^2' }], area: { series: 'f', from: 0, to: 2, text: '8/3' }, marks: [{ id: 'm', x: 2, series: 'f', text: '(2, 4)' }] },
    { t: 'step', show: ['f'], say: 'Here is f of x equals x squared.' },
    { t: 'step', show: ['area', 'm'], say: 'The area from 0 to 2 is eight thirds.' },
  ],
  network: [
    { t: 'title', text: 'A small neural network' },
    { t: 'card', kind: 'network', layers: [{ id: 'in', text: 'Input', size: 784 }, { id: 'h', text: 'Hidden', size: 4 }, { id: 'out', text: 'Output', size: 10, tone: 'output' }] },
    { t: 'step', show: ['in'], say: 'Pixels enter the input layer.' },
    { t: 'step', show: ['h'], say: 'Hidden units combine weighted inputs.' },
    { t: 'step', show: ['out'], say: 'Outputs score each digit.' },
  ],
  compare: [
    { t: 'title', text: 'Mitosis vs meiosis' },
    { t: 'card', kind: 'compare', columns: [
      { id: 'mit', title: 'Mitosis', items: ['1 division', '2 identical diploid cells', 'Growth and repair'] },
      { id: 'mei', title: 'Meiosis', items: ['2 divisions', '4 different haploid cells', 'Gametes; crossing over adds variation'], tone: 'alt' },
    ] },
    { t: 'step', show: ['mit'], say: 'Mitosis copies a cell.' },
    { t: 'step', show: ['mei'], say: 'Meiosis makes varied gametes.' },
  ],
  steps: [
    { t: 'title', text: 'Solving a quadratic' },
    { t: 'card', kind: 'steps', items: [
      { id: 's1', text: 'Write x^2 - 5x + 6 = 0', note: 'standard form' },
      { id: 's2', text: 'Factor: (x - 2)(x - 3) = 0' },
      { id: 's3', text: 'So x = 2 or x = 3', note: 'each factor can be zero' },
    ] },
    { t: 'step', show: ['s1'], say: 'Start in standard form.' },
    { t: 'step', show: ['s2', 's3'], say: 'Factor and read off the roots.' },
  ],
  timeline: [
    { t: 'title', text: 'Deep learning milestones' },
    { t: 'card', kind: 'timeline', events: [
      { id: 'a', when: '1986', text: 'Backpropagation popularised' }, { id: 'b', when: '2012', text: 'AlexNet wins ImageNet' },
      { id: 'c', when: '2017', text: 'Transformers: attention is all you need' }, { id: 'd', when: '2022', text: 'Chat models go mainstream' },
    ] },
    { t: 'step', show: ['a', 'b'], say: 'Backprop made training deep nets practical.' },
    { t: 'step', show: ['c', 'd'], say: 'Attention changed language models.' },
  ],
  geometry: [
    { t: 'title', text: 'Pythagoras: 3-4-5' },
    { t: 'card', kind: 'geometry', points: { A: [0, 0], B: [4, 0], C: [0, 3] }, shapes: [
      { id: 'tri', type: 'polygon', pts: ['A', 'B', 'C'], fill: true },
      { id: 'ra', type: 'right', pts: ['B', 'A', 'C'] },
      { id: 'b', type: 'segment', pts: ['A', 'B'], text: 'b = 4' },
      { id: 'a', type: 'segment', pts: ['A', 'C'], text: 'a = 3' },
      { id: 'c', type: 'segment', pts: ['B', 'C'], text: 'c = 5', tone: 'accent' },
    ] },
    { t: 'step', show: ['tri', 'ra'], say: 'A right triangle.' },
    { t: 'step', show: ['a', 'b', 'c'], say: '3 squared plus 4 squared is 5 squared.' },
  ],
  reaction: [
    { t: 'title', text: 'Salicylic acid → aspirin' },
    { t: 'card', kind: 'reaction', reactants: [{ id: 'sa', smiles: 'OC(=O)c1ccccc1O', name: 'Salicylic acid' }], products: [{ id: 'asp', smiles: 'CC(=O)Oc1ccccc1C(=O)O', name: 'Aspirin' }],
      above: '(CH3CO)2O', below: 'H3PO4, heat', notes: [{ id: 'n1', text: 'OH → OCOCH3' }, { id: 'n2', text: '+ CH3COOH', tone: 'muted' }] },
    { t: 'step', show: ['sa'], say: 'Start from salicylic acid.' },
    { t: 'step', show: ['arrow'], say: 'Acetic anhydride with an acid catalyst.' },
    { t: 'step', show: ['asp', 'n1', 'n2'], say: 'The hydroxyl becomes an ester: aspirin.' },
  ],
};

describe('diagram engine: every card kind compiles to valid, clean drawings', () => {
  for (const [name, lines] of Object.entries(CARDS)) {
    it(name, () => {
      const { events, issues, compileIssues, objects } = run(lines);
      expect(compileIssues).toEqual([]);
      expect(issues.filter((i) => i.stage !== 'repair')).toEqual([]);
      expect(events[0]).toMatchObject({ t: 'scene.begin', canvas: CANVAS });
      expect(events.at(-1)?.t).toBe('scene.end');
      expect(objects.length).toBeGreaterThan(3);
      expectCleanLayout(objects);
      // Every step that showed something has its narration.
      const says = lines.filter((l: any) => l.t === 'step').length;
      expect(events.filter((e) => e.t === 'narration.add').length).toBe(says);
    });
  }
});

describe('diagram engine: reveal order', () => {
  it('draws the title first, before the card arrives', () => {
    const { events } = run([{ t: 'title', text: 'Hello' }]);
    expect(events.map((e) => e.t)).toEqual(['scene.begin', 'group.begin', 'object.add', 'group.commit', 'scene.end']);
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

  it('returns null for invalid SMILES', () => {
    expect(moleculeGeometry('c1ccc(')).toBeNull();
  });
});
