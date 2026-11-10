import type { SlipPadEvent } from '../lib/drawing-engine/protocol';

export const REFERENCE_NEURAL_NET_EVENTS: SlipPadEvent[] = ([
  // Beat 1: Title
  { v: 1, scene: 'neural-net', seq: 0, t: 'scene.begin', title: 'neural network', canvas: { w: 640, h: 400 }, mode: 'card' },
  { v: 1, scene: 'neural-net', seq: 1, t: 'group.begin', group: 'g-title', beat: 1 },
  {
    v: 1, scene: 'neural-net', seq: 2, t: 'object.add', group: 'g-title',
    obj: { type: 'text', id: 'title-heading', role: 'primary', at: [40, 52], text: 'Learn patterns, make predictions', size: 'h1', write: true }
  },
  { v: 1, scene: 'neural-net', seq: 3, t: 'narration.add', text: 'Learn patterns, make predictions with a neural network.', beat: 1 },
  { v: 1, scene: 'neural-net', seq: 4, t: 'group.commit', group: 'g-title', ids: ['title-heading'] },

  // Beat 2: Inputs
  { v: 1, scene: 'neural-net', seq: 5, t: 'group.begin', group: 'g-inputs', beat: 2 },
  {
    v: 1, scene: 'neural-net', seq: 6, t: 'object.add', group: 'g-inputs',
    obj: { type: 'text', id: 'lbl-inputs', role: 'primary', at: [70, 92], text: 'Inputs', size: 'label', anchor: 'middle', write: true }
  },
  {
    v: 1, scene: 'neural-net', seq: 7, t: 'object.add', group: 'g-inputs',
    obj: { type: 'ellipse', id: 'in-1', role: 'primary', center: [70, 135], rx: 10, ry: 10, fill: true, rough: false }
  },
  {
    v: 1, scene: 'neural-net', seq: 8, t: 'object.add', group: 'g-inputs',
    obj: { type: 'ellipse', id: 'in-2', role: 'primary', center: [70, 175], rx: 10, ry: 10, fill: true, rough: false }
  },
  {
    v: 1, scene: 'neural-net', seq: 9, t: 'object.add', group: 'g-inputs',
    obj: { type: 'ellipse', id: 'in-3', role: 'primary', center: [70, 215], rx: 10, ry: 10, fill: true, rough: false }
  },
  { v: 1, scene: 'neural-net', seq: 10, t: 'narration.add', text: 'First we define our input features.', beat: 2 },
  { v: 1, scene: 'neural-net', seq: 11, t: 'group.commit', group: 'g-inputs', ids: ['lbl-inputs', 'in-1', 'in-2', 'in-3'] },

  // Beat 3: Hidden layer
  { v: 1, scene: 'neural-net', seq: 12, t: 'group.begin', group: 'g-hidden', beat: 3 },
  {
    v: 1, scene: 'neural-net', seq: 13, t: 'object.add', group: 'g-hidden',
    obj: { type: 'text', id: 'lbl-hidden', role: 'primary', at: [250, 92], text: 'Hidden layer', size: 'label', anchor: 'middle', write: true }
  },
  {
    v: 1, scene: 'neural-net', seq: 14, t: 'object.add', group: 'g-hidden',
    obj: { type: 'ellipse', id: 'h-1', role: 'primary', center: [250, 115], rx: 10, ry: 10, fill: true, rough: false }
  },
  {
    v: 1, scene: 'neural-net', seq: 15, t: 'object.add', group: 'g-hidden',
    obj: { type: 'ellipse', id: 'h-2', role: 'emphasis', center: [250, 155], rx: 10, ry: 10, fill: true, rough: false }
  },
  {
    v: 1, scene: 'neural-net', seq: 16, t: 'object.add', group: 'g-hidden',
    obj: { type: 'ellipse', id: 'h-3', role: 'primary', center: [250, 195], rx: 10, ry: 10, fill: true, rough: false }
  },
  {
    v: 1, scene: 'neural-net', seq: 17, t: 'object.add', group: 'g-hidden',
    obj: { type: 'ellipse', id: 'h-4', role: 'primary', center: [250, 235], rx: 10, ry: 10, fill: true, rough: false }
  },
  { v: 1, scene: 'neural-net', seq: 18, t: 'narration.add', text: 'Next comes the hidden representation layer.', beat: 3 },
  { v: 1, scene: 'neural-net', seq: 19, t: 'group.commit', group: 'g-hidden', ids: ['lbl-hidden', 'h-1', 'h-2', 'h-3', 'h-4'] },

  // Beat 4: Input-to-Hidden Edges (11 thin gray + 1 bold blue emphasized)
  { v: 1, scene: 'neural-net', seq: 20, t: 'group.begin', group: 'g-edges-in-h', beat: 4 },
  { v: 1, scene: 'neural-net', seq: 21, t: 'object.add', group: 'g-edges-in-h', obj: { type: 'line', id: 'e-in1-h1', role: 'context', from: [80, 135], to: [240, 115], route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 22, t: 'object.add', group: 'g-edges-in-h', obj: { type: 'line', id: 'e-in1-h2', role: 'context', from: [80, 135], to: [240, 155], route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 23, t: 'object.add', group: 'g-edges-in-h', obj: { type: 'line', id: 'e-in1-h3', role: 'context', from: [80, 135], to: [240, 195], route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 24, t: 'object.add', group: 'g-edges-in-h', obj: { type: 'line', id: 'e-in1-h4', role: 'context', from: [80, 135], to: [240, 235], route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 25, t: 'object.add', group: 'g-edges-in-h', obj: { type: 'line', id: 'e-in2-h1', role: 'context', from: [80, 175], to: [240, 115], route: 'straight' } },
  // STANDOUT EMPHASIZED EDGE (Item C7 & Reference storyboard): in-2 to h-2
  { v: 1, scene: 'neural-net', seq: 26, t: 'object.add', group: 'g-edges-in-h', obj: { type: 'line', id: 'e-in2-h2-bold', role: 'emphasis', from: [80, 175], to: [240, 155], width: 2.5, route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 27, t: 'object.add', group: 'g-edges-in-h', obj: { type: 'line', id: 'e-in2-h3', role: 'context', from: [80, 175], to: [240, 195], route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 28, t: 'object.add', group: 'g-edges-in-h', obj: { type: 'line', id: 'e-in2-h4', role: 'context', from: [80, 175], to: [240, 235], route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 29, t: 'object.add', group: 'g-edges-in-h', obj: { type: 'line', id: 'e-in3-h1', role: 'context', from: [80, 215], to: [240, 115], route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 30, t: 'object.add', group: 'g-edges-in-h', obj: { type: 'line', id: 'e-in3-h2', role: 'context', from: [80, 215], to: [240, 155], route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 31, t: 'object.add', group: 'g-edges-in-h', obj: { type: 'line', id: 'e-in3-h3', role: 'context', from: [80, 215], to: [240, 195], route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 32, t: 'object.add', group: 'g-edges-in-h', obj: { type: 'line', id: 'e-in3-h4', role: 'context', from: [80, 215], to: [240, 235], route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 33, t: 'narration.add', text: 'Connections route signals forward with trainable weights.', beat: 4 },
  { v: 1, scene: 'neural-net', seq: 34, t: 'group.commit', group: 'g-edges-in-h', ids: ['e-in1-h1', 'e-in1-h2', 'e-in1-h3', 'e-in1-h4', 'e-in2-h1', 'e-in2-h2-bold', 'e-in2-h3', 'e-in2-h4', 'e-in3-h1', 'e-in3-h2', 'e-in3-h3', 'e-in3-h4'] },

  // Beats 5-8: Hidden to Output edges
  { v: 1, scene: 'neural-net', seq: 35, t: 'group.begin', group: 'g-edges-h-out-1', beat: 5 },
  { v: 1, scene: 'neural-net', seq: 36, t: 'object.add', group: 'g-edges-h-out-1', obj: { type: 'line', id: 'e-h1-out1', role: 'context', from: [260, 115], to: [430, 145], route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 37, t: 'object.add', group: 'g-edges-h-out-1', obj: { type: 'line', id: 'e-h2-out1', role: 'context', from: [260, 155], to: [430, 145], route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 38, t: 'group.commit', group: 'g-edges-h-out-1', ids: ['e-h1-out1', 'e-h2-out1'] },

  { v: 1, scene: 'neural-net', seq: 39, t: 'group.begin', group: 'g-edges-h-out-2', beat: 6 },
  { v: 1, scene: 'neural-net', seq: 40, t: 'object.add', group: 'g-edges-h-out-2', obj: { type: 'line', id: 'e-h3-out1', role: 'context', from: [260, 195], to: [430, 145], route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 41, t: 'object.add', group: 'g-edges-h-out-2', obj: { type: 'line', id: 'e-h4-out1', role: 'context', from: [260, 235], to: [430, 145], route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 42, t: 'group.commit', group: 'g-edges-h-out-2', ids: ['e-h3-out1', 'e-h4-out1'] },

  { v: 1, scene: 'neural-net', seq: 43, t: 'group.begin', group: 'g-edges-h-out-3', beat: 7 },
  { v: 1, scene: 'neural-net', seq: 44, t: 'object.add', group: 'g-edges-h-out-3', obj: { type: 'line', id: 'e-h1-out2', role: 'context', from: [260, 115], to: [430, 205], route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 45, t: 'object.add', group: 'g-edges-h-out-3', obj: { type: 'line', id: 'e-h2-out2', role: 'context', from: [260, 155], to: [430, 205], route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 46, t: 'group.commit', group: 'g-edges-h-out-3', ids: ['e-h1-out2', 'e-h2-out2'] },

  { v: 1, scene: 'neural-net', seq: 47, t: 'group.begin', group: 'g-edges-h-out-4', beat: 8 },
  { v: 1, scene: 'neural-net', seq: 48, t: 'object.add', group: 'g-edges-h-out-4', obj: { type: 'line', id: 'e-h3-out2', role: 'context', from: [260, 195], to: [430, 205], route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 49, t: 'object.add', group: 'g-edges-h-out-4', obj: { type: 'line', id: 'e-h4-out2', role: 'context', from: [260, 235], to: [430, 205], route: 'straight' } },
  { v: 1, scene: 'neural-net', seq: 50, t: 'group.commit', group: 'g-edges-h-out-4', ids: ['e-h3-out2', 'e-h4-out2'] },

  // Beat 9: Outputs label
  { v: 1, scene: 'neural-net', seq: 51, t: 'group.begin', group: 'g-out-lbl', beat: 9 },
  {
    v: 1, scene: 'neural-net', seq: 52, t: 'object.add', group: 'g-out-lbl',
    obj: { type: 'text', id: 'lbl-outputs', role: 'primary', at: [440, 92], text: 'Outputs', size: 'label', anchor: 'middle', write: true }
  },
  { v: 1, scene: 'neural-net', seq: 53, t: 'group.commit', group: 'g-out-lbl', ids: ['lbl-outputs'] },

  // Beat 10: Output node 1 (green)
  { v: 1, scene: 'neural-net', seq: 54, t: 'group.begin', group: 'g-out-1', beat: 10 },
  {
    v: 1, scene: 'neural-net', seq: 55, t: 'object.add', group: 'g-out-1',
    obj: { type: 'ellipse', id: 'out-1', role: 'output', center: [440, 145], rx: 10, ry: 10, fill: true, rough: false }
  },
  { v: 1, scene: 'neural-net', seq: 56, t: 'narration.add', text: 'Outputs yield predictions or classifications.', beat: 10 },
  { v: 1, scene: 'neural-net', seq: 57, t: 'group.commit', group: 'g-out-1', ids: ['out-1'] },

  // Beat 11: Output node 2 (green)
  { v: 1, scene: 'neural-net', seq: 58, t: 'group.begin', group: 'g-out-2', beat: 11 },
  {
    v: 1, scene: 'neural-net', seq: 59, t: 'object.add', group: 'g-out-2',
    obj: { type: 'ellipse', id: 'out-2', role: 'output', center: [440, 205], rx: 10, ry: 10, fill: true, rough: false }
  },
  { v: 1, scene: 'neural-net', seq: 60, t: 'group.commit', group: 'g-out-2', ids: ['out-2'] },

  // Beat 12: Scene complete
  { v: 1, scene: 'neural-net', seq: 61, t: 'scene.end' }
] as unknown as SlipPadEvent[]);
