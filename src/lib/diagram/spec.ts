/**
 * The lesson model's drawing language. The model describes WHAT to show (the
 * kind of picture and its content); layout code decides WHERE everything
 * goes, so text never overlaps, sizes are consistent, and the output costs
 * far fewer tokens than raw coordinates.
 *
 * One NDJSON line each:
 *   {"t":"title","text":"..."}                      first, so drawing starts at once
 *   {"t":"card","kind":"flow", ...content}           one picture
 *   {"t":"step","show":["id",...],"say":"..."}       reveal parts, with narration
 *   {"t":"chips","options":["...","..."]}            follow-up topics
 */

import { z } from 'zod';

const id = z.string().min(1).max(40);
const text = z.string().min(1).max(120);
const tone = z.enum(['main', 'input', 'output', 'warn', 'muted', 'accent', 'alt']);
export type Tone = z.infer<typeof tone>;

const point = z.tuple([z.number().finite(), z.number().finite()]);
/** A number clamped into range rather than rejected: one out-of-range value must not cost the whole card. */
const clamped = (min: number, max: number) => z.number().finite().transform((v) => Math.min(max, Math.max(min, v)));

export const FlowSchema = z.object({
  kind: z.literal('flow'),
  dir: z.enum(['LR', 'TB']).default('LR'),
  nodes: z.array(z.object({ id, text, shape: z.enum(['box', 'round', 'diamond', 'circle']).default('box'), tone: tone.default('main') })).min(1).max(14),
  edges: z.array(z.object({ from: id, to: id, text: z.string().max(40).optional(), dashed: z.boolean().optional() })).max(24).default([]),
});

export const CycleSchema = z.object({
  kind: z.literal('cycle'),
  nodes: z.array(z.object({ id, text, tone: tone.default('main') })).min(2).max(8),
  center: z.string().max(40).optional(),
});

export const SequenceSchema = z.object({
  kind: z.literal('sequence'),
  actors: z.array(z.object({ id, text })).min(2).max(5),
  messages: z.array(z.object({ id: id.optional(), from: id, to: id, text: z.string().max(48), dashed: z.boolean().optional() })).min(1).max(10),
});

export const PlotSchema = z.object({
  kind: z.literal('plot'),
  x: z.object({ label: z.string().max(30).default('x'), min: z.number().finite(), max: z.number().finite() }),
  y: z.object({ label: z.string().max(30).default('y'), min: z.number().finite().optional(), max: z.number().finite().optional() }).default({ label: 'y' }),
  series: z
    .array(z.object({ id, expr: z.string().max(120).optional(), points: z.array(point).max(60).optional(), text: z.string().max(30).optional(), tone: tone.default('main') }))
    .min(1)
    .max(4),
  /** A mark sits at (x, y), on `series` at x, or where `series` crosses `cross` (solved by the engine). */
  marks: z
    .array(z.object({ id, x: z.number().finite().optional(), y: z.number().finite().optional(), series: id.optional(), cross: id.optional(), text: z.string().max(30) }))
    .max(6)
    .default([]),
  guides: z.array(z.object({ id, x: z.number().finite().optional(), y: z.number().finite().optional(), text: z.string().max(30).optional() })).max(4).default([]),
  area: z.object({ id: id.default('area'), series: id, from: z.number().finite(), to: z.number().finite(), text: z.string().max(30).optional() }).optional(),
});

export const NetworkSchema = z.object({
  kind: z.literal('network'),
  layers: z.array(z.object({ id, text: z.string().max(24), size: z.number().int().min(1).max(1_000_000), tone: tone.default('main') })).min(2).max(6),
});

export const CompareSchema = z.object({
  kind: z.literal('compare'),
  columns: z.array(z.object({ id, title: z.string().max(30), items: z.array(z.string().max(60)).min(1).max(5), tone: tone.default('main') })).min(2).max(4),
});

export const StepsSchema = z.object({
  kind: z.literal('steps'),
  items: z.array(z.object({ id, text: z.string().max(90), note: z.string().max(70).optional() })).min(1).max(7),
});

export const TimelineSchema = z.object({
  kind: z.literal('timeline'),
  events: z.array(z.object({ id, when: z.string().max(16), text: z.string().max(40) })).min(2).max(7),
});

export const GeometrySchema = z.object({
  kind: z.literal('geometry'),
  points: z.record(z.string().max(16), point),
  shapes: z
    .array(
      z.object({
        id,
        type: z.enum(['segment', 'polygon', 'circle', 'arrow', 'angle', 'right', 'box', 'curve', 'lens']),
        pts: z.array(z.string().max(16)).min(1).max(8),
        r: z.number().positive().optional(),
        /** box: width and height in the same units as the points (centred on pts[0]); lens: h is its height. */
        w: z.number().positive().optional(),
        h: z.number().positive().optional(),
        text: z.string().max(30).optional(),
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
  reactants: z.array(z.object({ id, smiles: z.string().max(120).optional(), name: z.string().max(30) })).min(1).max(3),
  products: z.array(z.object({ id, smiles: z.string().max(120).optional(), name: z.string().max(30) })).min(1).max(3),
  above: z.string().max(40).optional(),
  below: z.string().max(40).optional(),
  notes: z.array(z.object({ id, text: z.string().max(50), tone: tone.default('main') })).max(3).default([]),
});

/** One to three molecular structures on their own (no reaction). */
export const MoleculeSchema = z.object({
  kind: z.literal('molecule'),
  molecules: z.array(z.object({ id, smiles: z.string().max(160).optional(), name: z.string().max(40), note: z.string().max(40).optional() })).min(1).max(3),
  notes: z.array(z.object({ id, text: z.string().max(50), tone: tone.default('main') })).max(3).default([]),
});

export const GLYPHS = ['nucleus', 'mitochondrion', 'er', 'golgi', 'ribosomes', 'vacuole', 'chloroplast', 'vesicle', 'oval', 'circle', 'blob', 'rings', 'stack', 'wave', 'coil'] as const;

/** A labelled figure: parts drawn as recognisable glyphs inside a body, with callout labels. */
export const IllustrationSchema = z.object({
  kind: z.literal('illustration'),
  body: z
    .object({
      shape: z.enum(['oval', 'circle', 'rect', 'blob', 'none']).default('oval'),
      text: z.string().max(40).optional(),
      tone: tone.default('accent'),
      double: z.boolean().default(false),
    })
    .default({ shape: 'oval', tone: 'accent', double: false }),
  parts: z
    .array(
      z.object({
        id,
        glyph: z.enum(GLYPHS).catch('blob'),
        text: z.string().max(40).optional(),
        /** Position inside the body, as fractions of its width and height (0..1). */
        at: z.tuple([clamped(0, 1), clamped(0, 1)]),
        /** Width as a fraction of the body's width. */
        size: clamped(0.03, 0.9).optional(),
        tone: tone.optional(),
      })
    )
    .min(1)
    .max(12),
});

export const CardSchema = z.discriminatedUnion('kind', [
  IllustrationSchema,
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
]);
export type Card = z.infer<typeof CardSchema>;
export type CardKind = Card['kind'];

export const LineSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('title'), text: z.string().min(1).max(80) }),
  z.object({ t: z.literal('card') }).passthrough(),
  z.object({ t: z.literal('step'), show: z.array(z.string()).default([]), say: z.string().max(240).default('') }),
  z.object({ t: z.literal('chips'), options: z.array(z.string().max(60)).min(1).max(3) }),
]);
export type Line = z.infer<typeof LineSchema>;
