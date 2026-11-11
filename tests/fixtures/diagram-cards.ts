import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The lines of a saved drawing (one JSON object per line, as the model streamed them). */
function drawing(name: string): object[] {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), 'drawings', `${name}.ndjson`);
  return readFileSync(file, 'utf8').split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line));
}

/** Realistic drawing-language lessons, one per card kind (shared by unit tests and the e2e gallery). */
export const DIAGRAM_CARDS: Record<string, object[]> = {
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
    ], marks: [{ id: 'eq', series: 'd', cross: 's', text: 'Equilibrium' }], guides: [{ id: 'p', y: 5, text: 'P* = 5' }] },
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
  chain: [
    { t: 'title', text: 'CPU instruction cycle' },
    { t: 'card', kind: 'flow', dir: 'LR', nodes: [
      { id: 'pc', text: 'Program counter', tone: 'input' }, { id: 'fetch', text: 'Fetch' }, { id: 'decode', text: 'Decode' },
      { id: 'exec', text: 'Execute (ALU)' }, { id: 'mem', text: 'Memory access' }, { id: 'wb', text: 'Write back', tone: 'output' }, { id: 'next', text: 'PC + 1', tone: 'muted' },
    ], edges: [
      { from: 'pc', to: 'fetch', text: 'address' }, { from: 'fetch', to: 'decode', text: 'instruction' }, { from: 'decode', to: 'exec', text: 'opcode' },
      { from: 'exec', to: 'mem' }, { from: 'mem', to: 'wb', text: 'result' }, { from: 'wb', to: 'next' },
    ] },
    { t: 'step', show: ['pc', 'fetch'], say: 'The program counter points at the next instruction.' },
    { t: 'step', show: ['decode', 'exec'], say: 'It is decoded and executed.' },
    { t: 'step', show: ['mem', 'wb', 'next'], say: 'Results are written back and the counter moves on.' },
  ],
  forces: [
    { t: 'title', text: "Newton's second law" },
    { t: 'card', kind: 'geometry', points: { C: [0, 0], R: [3, 0], L: [-2, 0], D: [0, -2], U: [0, 2] }, shapes: [
      { id: 'cart', type: 'box', pts: ['C'], w: 2, h: 1.2, text: 'm = 2 kg' },
      { id: 'f', type: 'arrow', pts: ['C', 'R'], text: 'F = 10 N' },
      { id: 'fr', type: 'arrow', pts: ['C', 'L'], text: 'friction 4 N', tone: 'warn' },
      { id: 'w', type: 'arrow', pts: ['C', 'D'], text: 'mg', tone: 'muted' },
      { id: 'n', type: 'arrow', pts: ['C', 'U'], text: 'N', tone: 'muted' },
    ] },
    { t: 'step', show: ['cart'], say: 'A 2 kilogram cart.' },
    { t: 'step', show: ['f', 'fr'], say: 'Net force is 10 minus 4, so 6 newtons.' },
    { t: 'step', show: ['w', 'n'], say: 'Vertical forces cancel, so a is 6 over 2: 3 metres per second squared.' },
  ],
  tangent: [
    { t: 'title', text: 'Derivative of x^2' },
    { t: 'card', kind: 'plot', x: { label: 'x', min: -2, max: 3 }, y: { label: 'y', min: -2, max: 6 }, series: [
      { id: 'f', expr: 'x^2', text: 'f(x) = x^2' }, { id: 't', expr: '2*x - 1', text: 'tangent, slope 2' },
    ], marks: [{ id: 'p', x: 1, series: 'f', text: '(1, 1)' }] },
    { t: 'step', show: ['f'], say: 'The parabola f of x equals x squared.' },
    { t: 'step', show: ['p', 't'], say: 'At x equals 1 the tangent has slope 2, which is 2x.' },
  ],
  projectile: [
    { t: 'title', text: 'Projectile motion' },
    { t: 'card', kind: 'geometry', points: { O: [0, 0], H: [5, 2.5], L: [10, 0], V: [2.4, 2.4], X: [2.4, 0], G: [5, 1] }, shapes: [
      { id: 'path', type: 'curve', pts: ['O', 'H', 'L'], text: 'trajectory', dashed: true, tone: 'muted' },
      { id: 'v', type: 'arrow', pts: ['O', 'V'], text: 'v (launch)', tone: 'output' },
      { id: 'vx', type: 'arrow', pts: ['O', 'X'], text: 'v_x (constant)' },
      { id: 'vy', type: 'arrow', pts: ['X', 'V'], text: 'v_y (changes)', tone: 'alt' },
      { id: 'g', type: 'arrow', pts: ['H', 'G'], text: 'g', tone: 'warn' },
      { id: 'range', type: 'segment', pts: ['O', 'L'], text: 'range R', tone: 'muted' },
    ] },
    { t: 'step', show: ['path'], say: 'The path is a parabola.' },
    { t: 'step', show: ['v', 'vx', 'vy'], say: 'Launch velocity splits into a constant horizontal part and a changing vertical part.' },
    { t: 'step', show: ['g', 'range'], say: 'Gravity pulls down the whole way; the range is where it lands.' },
  ],
  lens: [
    { t: 'title', text: 'Convex lens: real image' },
    { t: 'card', kind: 'geometry', points: { L: [0, 0], A: [-7, 0], B: [7, 0], O: [-5, 0], T: [-5, 2], M: [0, 2], F: [2, 0], I: [3.33, 0], J: [3.33, -1.33], F1: [-2, 0] }, shapes: [
      { id: 'axis', type: 'segment', pts: ['A', 'B'], dashed: true, tone: 'muted' },
      { id: 'lens', type: 'lens', pts: ['L'], h: 5, text: 'Convex lens' },
      { id: 'obj', type: 'arrow', pts: ['O', 'T'], text: 'Object', tone: 'output' },
      { id: 'r1', type: 'segment', pts: ['T', 'M'], text: 'Parallel ray', tone: 'accent' },
      { id: 'r1b', type: 'arrow', pts: ['M', 'J'], text: 'Through focus', tone: 'accent' },
      { id: 'r2', type: 'arrow', pts: ['T', 'J'], text: 'Through centre', tone: 'alt' },
      { id: 'img', type: 'arrow', pts: ['I', 'J'], text: 'Image', tone: 'warn' },
      { id: 'f', type: 'circle', pts: ['F'], r: 0.08, fill: true, text: 'F' },
      { id: 'f1', type: 'circle', pts: ['F1'], r: 0.08, fill: true, text: 'F' },
    ] },
    { t: 'step', show: ['axis', 'lens', 'f', 'f1'], say: 'A convex lens with focal points on each side.' },
    { t: 'step', show: ['obj', 'r1', 'r1b'], say: 'A ray parallel to the axis bends through the focus.' },
    { t: 'step', show: ['r2', 'img'], say: 'A ray through the centre goes straight; where they meet is the image.' },
  ],
  molecule: [
    { t: 'title', text: 'Glucose' },
    { t: 'card', kind: 'molecule', molecules: [{ id: 'glc', smiles: 'OCC1OC(O)C(O)C(O)C1O', name: 'Glucose (C6H12O6)', note: 'ring form' }], notes: [{ id: 'n', text: '5 OH groups make it water-soluble' }] },
    { t: 'step', show: ['glc'], say: 'Glucose is a six-membered ring with one oxygen in it.' },
    { t: 'step', show: ['n'], say: 'Its five hydroxyl groups make it dissolve in water.' },
  ],
  circuit: [
    { t: 'title', text: 'Series and parallel resistors' },
    { t: 'card', kind: 'circuit', current: 'I = 2 A', loop: [
      { id: 'bat', type: 'battery', text: '12 V' },
      { id: 'sw', type: 'switch', text: 'S' },
      { id: 'r1', type: 'resistor', text: 'R1 = 4 Ω' },
      { id: 'par', parallel: [{ id: 'r2', type: 'resistor', text: 'R2 = 6 Ω' }, { id: 'r3', type: 'resistor', text: 'R3 = 3 Ω' }] },
      { id: 'lamp', type: 'bulb', text: 'Lamp', tone: 'accent' },
      { id: 'am', type: 'ammeter', text: 'reads 2 A' },
    ] },
    { t: 'step', show: ['bat', 'current'], say: 'The battery drives current around the loop.' },
    { t: 'step', show: ['sw', 'r1'], say: 'With the switch closed, all the current passes through R1.' },
    { t: 'step', show: ['par'], say: 'It then splits between R2 and R3, which together act as 2 ohms.' },
    { t: 'step', show: ['lamp', 'am'], say: 'The lamp and ammeter carry the full current back to the battery.' },
  ],
  bohr: [
    { t: 'title', text: 'Sodium atom' },
    { t: 'card', kind: 'atom', symbol: 'Na', name: 'Sodium', protons: 11, neutrons: 12, shells: [2, 8, 1] },
    { t: 'step', show: ['nucleus'], say: 'Eleven protons and twelve neutrons sit in the nucleus.' },
    { t: 'step', show: ['shell1', 'shell2'], say: 'The first two shells are full with two and eight electrons.' },
    { t: 'step', show: ['shell3'], say: 'One lone electron in the third shell makes sodium very reactive.' },
  ],
  mirror: [
    { t: 'title', text: 'Concave mirror: object beyond C' },
    { t: 'card', kind: 'optics', element: 'concave-mirror', f: 2, object: { distance: 5, height: 1 } },
    { t: 'step', show: ['axis', 'object'], say: 'A concave mirror with its focus F and centre of curvature C; the object stands beyond C.' },
    { t: 'step', show: ['ray1'], say: 'A ray parallel to the axis reflects through the focus.' },
    { t: 'step', show: ['ray2', 'image'], say: 'A ray to the pole reflects at an equal angle; where they meet is a real, inverted, smaller image.' },
  ],
  magnifier: [
    { t: 'title', text: 'Magnifying glass' },
    { t: 'card', kind: 'optics', element: 'convex-lens', f: 3, object: { distance: 1.8, height: 0.9 } },
    { t: 'step', show: ['axis', 'object'], say: 'The object sits inside the focal length of a convex lens.' },
    { t: 'step', show: ['ray1', 'ray2'], say: 'The refracted rays spread apart, so they never meet on the far side.' },
    { t: 'step', show: ['image'], say: 'Traced backward they meet at an upright, magnified, virtual image.' },
  ],
  // Drawings, exactly as gemini-3.6-flash wrote them on 2026-11-12 with the instructions as they are now (tests/live/drawing.live.ts): nothing here was drawn by hand.
  ...Object.fromEntries(['nephron', 'guard-cells', 'neuron', 'heart', 'cell', 'chlorophyll'].map((name) => [name, drawing(name)])),
};
