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
  cell: [
    { t: 'title', text: 'Inside a human cell' },
    { t: 'card', kind: 'illustration', body: { shape: 'oval', text: 'Cell membrane', tone: 'accent', double: true }, parts: [
      { id: 'nuc', glyph: 'nucleus', text: 'Nucleus', at: [0.36, 0.5] },
      { id: 'er', glyph: 'er', text: 'Rough ER', at: [0.3, 0.24] },
      { id: 'mito', glyph: 'mitochondrion', text: 'Mitochondrion', at: [0.74, 0.34] },
      { id: 'mito2', glyph: 'mitochondrion', at: [0.4, 0.82], size: 0.13 },
      { id: 'golgi', glyph: 'golgi', text: 'Golgi apparatus', at: [0.68, 0.7] },
      { id: 'lys', glyph: 'vesicle', text: 'Lysosome', at: [0.88, 0.55], tone: 'warn' },
      { id: 'ribo', glyph: 'ribosomes', text: 'Ribosomes', at: [0.56, 0.2] },
    ] },
    { t: 'step', show: ['body', 'nuc'], say: 'The membrane encloses the cell; the nucleus holds the DNA.' },
    { t: 'step', show: ['er', 'ribo'], say: 'Ribosomes on the rough ER build proteins.' },
    { t: 'step', show: ['mito', 'mito2'], say: 'Mitochondria supply ATP, the cell’s energy.' },
    { t: 'step', show: ['golgi', 'lys'], say: 'The Golgi packages proteins; lysosomes digest waste.' },
  ],
  atom: [
    { t: 'title', text: 'Bohr model of an atom' },
    { t: 'card', kind: 'illustration', body: { shape: 'none' }, parts: [
      { id: 'n3', glyph: 'circle', text: 'n = 3 shell', at: [0.5, 0.5], size: 0.62 },
      { id: 'n2', glyph: 'circle', text: 'n = 2 shell', at: [0.5, 0.5], size: 0.44 },
      { id: 'n1', glyph: 'circle', text: 'n = 1 shell', at: [0.5, 0.5], size: 0.26 },
      { id: 'nuc', glyph: 'circle', text: 'Nucleus (p+, n0)', at: [0.5, 0.5], size: 0.08, tone: 'warn' },
      { id: 'e1', glyph: 'vesicle', text: 'Electron', at: [0.63, 0.5], size: 0.03 },
      { id: 'e2', glyph: 'vesicle', at: [0.5, 0.13], size: 0.03 },
    ] },
    { t: 'step', show: ['nuc'], say: 'Protons and neutrons sit in the nucleus.' },
    { t: 'step', show: ['n1', 'n2', 'n3'], say: 'Electrons occupy fixed energy shells.' },
    { t: 'step', show: ['e1', 'e2'], say: 'An electron jumps outward when it absorbs energy.' },
  ],
};
