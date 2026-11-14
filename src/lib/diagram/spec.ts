/**
 * The lesson model's drawing language. The model describes WHAT to show (the
 * kind of picture and its content); layout code decides WHERE everything
 * goes, so text never overlaps, sizes are consistent, and the output costs
 * far fewer tokens than raw coordinates.
 *
 * One NDJSON line each:
 *   {"t":"title","text":"..."}                      first, so drawing starts at once
 *   {"t":"plan","text":"..."}                       the model thinking aloud; not shown
 *   {"t":"card","kind":"flow", ...content}           one picture
 *   {"t":"part","id":"...","shapes":[...]}           one part of a drawing, drawn as it arrives
 *   {"t":"step","show":["id",...],"say":"..."}       reveal parts, with narration
 *   {"t":"chips","options":["...","..."]}            follow-up topics
 */

import { z } from 'zod';

const id = z.string().min(1).max(40);
/** Display text: an over-long label is shortened rather than rejected (one long label must not cost the card). */
const label = (max: number) => z.string().transform((v) => (v.length > max ? `${v.slice(0, max - 1).trimEnd()}…` : v));
const text = z.string().min(1).pipe(label(120));
const tone = z.enum(['main', 'input', 'output', 'warn', 'muted', 'accent', 'alt']);
export type Tone = z.infer<typeof tone>;

const point = z.tuple([z.number().finite(), z.number().finite()]);

export const FlowSchema = z.object({
  kind: z.literal('flow'),
  dir: z.enum(['LR', 'TB']).default('LR'),
  nodes: z.array(z.object({ id, text, shape: z.enum(['box', 'round', 'diamond', 'circle']).default('box'), tone: tone.default('main') })).min(1).max(14),
  edges: z.array(z.object({ from: id, to: id, text: label(40).optional(), dashed: z.boolean().optional() })).max(24).default([]),
});

export const CycleSchema = z.object({
  kind: z.literal('cycle'),
  nodes: z.array(z.object({ id, text, tone: tone.default('main') })).min(2).max(8),
  center: label(40).optional(),
});

export const SequenceSchema = z.object({
  kind: z.literal('sequence'),
  actors: z.array(z.object({ id, text })).min(2).max(5),
  messages: z.array(z.object({ id: id.optional(), from: id, to: id, text: label(48), dashed: z.boolean().optional() })).min(1).max(10),
});

export const PlotSchema = z.object({
  kind: z.literal('plot'),
  x: z.object({ label: label(30).default('x'), min: z.number().finite(), max: z.number().finite() }),
  y: z.object({ label: label(30).default('y'), min: z.number().finite().optional(), max: z.number().finite().optional() }).default({ label: 'y' }),
  series: z
    .array(z.object({ id, expr: z.string().max(120).optional(), points: z.array(point).max(60).optional(), text: label(30).optional(), tone: tone.default('main') }))
    .min(1)
    .max(4),
  /** A mark sits at (x, y), on `series` at x, or where `series` crosses `cross` (solved by the engine). */
  marks: z
    .array(z.object({ id, x: z.number().finite().optional(), y: z.number().finite().optional(), series: id.optional(), cross: id.optional(), text: label(30) }))
    .max(6)
    .default([]),
  guides: z.array(z.object({ id, x: z.number().finite().optional(), y: z.number().finite().optional(), text: label(30).optional() })).max(4).default([]),
  area: z.object({ id: id.default('area'), series: id, from: z.number().finite(), to: z.number().finite(), text: label(30).optional() }).optional(),
});

export const NetworkSchema = z.object({
  kind: z.literal('network'),
  layers: z.array(z.object({ id, text: label(24), size: z.number().int().min(1).max(1_000_000), tone: tone.default('main') })).min(2).max(6),
});

export const CompareSchema = z.object({
  kind: z.literal('compare'),
  columns: z.array(z.object({ id, title: label(30), items: z.array(label(60)).min(1).max(5), tone: tone.default('main') })).min(2).max(4),
});

export const StepsSchema = z.object({
  kind: z.literal('steps'),
  items: z.array(z.object({ id, text: label(90), note: label(70).optional() })).min(1).max(7),
});

export const TimelineSchema = z.object({
  kind: z.literal('timeline'),
  events: z.array(z.object({ id, when: label(16), text: label(40) })).min(2).max(7),
});

export const GeometrySchema = z.object({
  kind: z.literal('geometry'),
  points: z.record(z.string().max(16), point),
  shapes: z
    .array(
      z.object({
        id,
        type: z.enum(['segment', 'polygon', 'circle', 'arrow', 'angle', 'right', 'box', 'curve', 'lens']),
        /** Point names; a coordinate written in place ([5, 1.8]) is accepted and becomes "5,1.8". */
        pts: z.array(z.union([z.string().max(16), point.transform(([x, y]) => `${x},${y}`)])).min(1).max(8),
        r: z.number().positive().optional(),
        /** box: width and height in the same units as the points (centred on pts[0]); lens: h is its height. */
        w: z.number().positive().optional(),
        h: z.number().positive().optional(),
        text: label(30).optional(),
        tone: tone.default('main'),
        fill: z.boolean().optional(),
        /** segment, arrow, curve: a dashed stroke (a principal axis, a path not yet taken, a construction line). */
        dashed: z.boolean().optional(),
        /** lens: concave instead of convex. */
        concave: z.boolean().optional(),
      })
    )
    .min(1)
    .max(14),
});

export const ReactionSchema = z.object({
  kind: z.literal('reaction'),
  reactants: z.array(z.object({ id, smiles: z.string().max(120).optional(), name: label(30) })).min(1).max(3),
  products: z.array(z.object({ id, smiles: z.string().max(120).optional(), name: label(30) })).min(1).max(3),
  above: label(40).optional(),
  below: label(40).optional(),
  notes: z.array(z.object({ id, text: label(50), tone: tone.default('main') })).max(3).default([]),
});

/** One to three molecular structures on their own (no reaction). */
export const MoleculeSchema = z.object({
  kind: z.literal('molecule'),
  molecules: z.array(z.object({ id, smiles: z.string().max(160).optional(), name: label(40), note: label(40).optional() })).min(1).max(3),
  notes: z.array(z.object({ id, text: label(50), tone: tone.default('main') })).max(3).default([]),
});

const component = z.object({
  id,
  type: z.enum(['battery', 'cell', 'resistor', 'bulb', 'switch', 'capacitor', 'ammeter', 'voltmeter', 'led', 'wire']).catch('resistor'),
  text: label(24).optional(),
  tone: tone.optional(),
});

/** A circuit: components in order around one loop, the source first; an entry may be parallel branches. */
export const CircuitSchema = z.object({
  kind: z.literal('circuit'),
  // The parallel form is tried first: a component's type falls back to a resistor when missing, which would swallow it.
  loop: z.array(z.union([z.object({ id, parallel: z.array(component).min(2).max(3) }), component])).min(2).max(7),
  /** Label for the conventional-current arrow, e.g. "I = 2 A". */
  current: label(20).optional(),
});

/** Bohr model: the engine draws the nucleus, a ring per shell and the electrons on it from these counts. */
export const AtomSchema = z.object({
  kind: z.literal('atom'),
  symbol: z.string().min(1).max(3),
  name: label(24).optional(),
  protons: z.number().int().min(1).max(118),
  neutrons: z.number().int().min(0).max(180).optional(),
  /** Electrons in each shell, innermost first: carbon is [2, 4]. */
  shells: z.array(z.number().int().min(0).max(32)).min(1).max(7),
});

/** A ray diagram the engine works out: it solves for the image and draws the principal rays. */
export const OpticsSchema = z.object({
  kind: z.literal('optics'),
  element: z.enum(['concave-mirror', 'convex-mirror', 'convex-lens', 'concave-lens']),
  /** Focal length, as a positive number in any unit. */
  f: z.number().positive().max(1e6),
  /** Where the object stands (distance from the element, same unit) and how tall it is. */
  object: z.object({ distance: z.number().positive().max(1e7), height: z.number().positive().max(1e6).optional() }),
});

/**
 * A picture of a real thing, drawn by the model itself: each part is a few
 * shapes (curves, tubes, circles, lines, dots) on a canvas about 600 by 380.
 * The shapes are read one by one in layouts/drawing.ts, so one the model got
 * wrong costs that shape and not the card.
 */
export const DrawingPartSchema = z.object({
  id,
  text: label(40).optional(),
  tone: tone.optional(),
  /** A point on the part its label's leader should end at (a hint: the leader is brought onto the part itself). */
  at: point.optional(),
  /** One spoken sentence for the moment this part is drawn. */
  say: label(240).optional(),
  /** None at all for a region of something already drawn (the fundus of a stomach): its label alone, pointing at "at". */
  shapes: z.array(z.unknown()).max(16).default([]),
});
export type DrawingPart = z.infer<typeof DrawingPartSchema>;

/**
 * The card line of a drawing only opens it: its parts follow, one line each
 * ({"t":"part", ...}), and each is drawn as it arrives. Parts written inside
 * the card line are accepted too.
 */
export const DrawingSchema = z.object({
  kind: z.literal('drawing'),
  /** [left, top, right, bottom] of what the model is about to draw, so the picture can fill the card from its first stroke. */
  box: z.array(z.number().finite()).length(4).optional().catch(undefined),
  parts: z.array(z.unknown()).max(16).default([]),
});

export const CardSchema = z.discriminatedUnion('kind', [
  DrawingSchema,
  FlowSchema,
  CycleSchema,
  SequenceSchema,
  PlotSchema,
  NetworkSchema,
  CompareSchema,
  StepsSchema,
  TimelineSchema,
  GeometrySchema,
  ReactionSchema,
  MoleculeSchema,
  CircuitSchema,
  AtomSchema,
  OpticsSchema,
]);
export type Card = z.infer<typeof CardSchema>;
export type CardKind = Card['kind'];

export const LineSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('title'), text: z.string().min(1).pipe(label(80)) }),
  // The model's own note on what it is about to draw (it draws better for having said it); never shown.
  z.object({ t: z.literal('plan') }).passthrough(),
  z.object({ t: z.literal('card') }).passthrough(),
  // A drawing's joints, named once ({"p":{"apex":[312,314]}}), so its parts can meet exactly (layouts/drawing.ts).
  z.object({ t: z.literal('points'), p: z.record(z.string(), z.unknown()) }),
  z.object({ t: z.literal('part') }).passthrough(),
  z.object({ t: z.literal('step'), show: z.array(z.string()).default([]), say: label(240).default('') }),
  z.object({ t: z.literal('chips'), options: z.array(label(60)).min(1).max(8) }), // the first three are shown
]);
export type Line = z.infer<typeof LineSchema>;
