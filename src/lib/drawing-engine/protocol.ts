/**
 * Laava SlipPad 2D: Section 2 Event Protocol & Zod Schemas
 * 
 * Defines the strict streaming NDJSON event contract between the
 * generator model/streamer and the renderer application.
 */

import { z } from 'zod';
import { SLIPPAD_CONFIG } from './config.ts';

// ----------------------------------------------------
// Ref Grammar & Parser
// ----------------------------------------------------
export const RefRegex = /^[a-z][a-z0-9_-]{0,39}(?:\.(?:n|s|e|w|ne|nw|se|sw|c|v\d+)|@(?:0(?:\.\d+)?|1(?:\.0+)?))?$/;

export interface ParsedRef {
  id: string;
  subType: 'center' | 'compass' | 'vertex' | 'edge' | 'param';
  compass?: 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw' | 'c';
  vertexIndex?: number;
  edgeIndex?: number;
  paramT?: number;
}

export function parseRef(refStr: string): ParsedRef | null {
  if (typeof refStr !== 'string') return null;
  const match = refStr.match(/^([a-z][a-z0-9_-]{0,39})(?:\.([a-z0-9]+)|@([\d.]+))?$/);
  if (!match) return null;
  const id = match[1];
  const dotPart = match[2];
  const atPart = match[3];

  if (atPart !== undefined) {
    const t = parseFloat(atPart);
    if (isNaN(t) || t < 0 || t > 1) return null;
    return { id, subType: 'param', paramT: t };
  }

  if (dotPart !== undefined) {
    if (['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw', 'c'].includes(dotPart)) {
      return { id, subType: 'compass', compass: dotPart as any };
    }
    if (/^v\d+$/.test(dotPart)) {
      return { id, subType: 'vertex', vertexIndex: parseInt(dotPart.slice(1), 10) };
    }
    if (/^e\d+$/.test(dotPart)) {
      return { id, subType: 'edge', edgeIndex: parseInt(dotPart.slice(1), 10) };
    }
    if (dotPart === 'mid') {
      return { id, subType: 'edge', edgeIndex: 0 };
    }
    return null;
  }

  return { id, subType: 'center' };
}

// ----------------------------------------------------
// Basic Primitives
// ----------------------------------------------------
export const PointSchema = z.tuple([z.number().finite(), z.number().finite()]);
export type Point = z.infer<typeof PointSchema>;

export const ObjectIdSchema = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);

export const RoleSchema = z.enum([
  'primary',
  'secondary',
  'output',
  'error',
  'structure',
  'context',
  'emphasis',
  'ink'
]);
export type Role = z.infer<typeof RoleSchema>;

// ----------------------------------------------------
// Object Schemas (Section 2)
// ----------------------------------------------------
export const TextObjectSchema = z.object({
  type: z.literal('text'),
  id: ObjectIdSchema,
  role: RoleSchema,
  at: PointSchema,
  text: z.string().max(SLIPPAD_CONFIG.limits.maxTextChars),
  size: z.enum(['h1', 'h2', 'label', 'note']).default('label'),
  anchor: z.enum(['start', 'middle', 'end']).default('start'),
  write: z.boolean().default(true),
  /** Explicit font size in canvas units (overrides `size`); set by the layout engine. */
  px: z.number().min(8).max(48).optional(),
  bold: z.boolean().optional(),
  z: z.number().optional(),
  /** How long the pen takes to write it, in ms, when not the usual pace (a lesson's notes are written as they are said). */
  ms: z.number().min(100).max(20000).optional(),
});

export const LineObjectSchema = z.object({
  type: z.literal('line'),
  id: ObjectIdSchema,
  role: RoleSchema,
  from: z.union([z.string(), PointSchema]),
  to: z.union([z.string(), PointSchema]),
  dash: z.enum(['solid', 'dashed', 'dotted', 'dashdot']).default('solid'),
  arrow: z.enum(['none', 'end', 'start', 'both']).default('none'),
  route: z.enum(['straight', 'orthogonal']).default('straight'),
  width: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).default(2),
  z: z.number().optional(),
});

export const PolylineObjectSchema = z.object({
  type: z.enum(['polyline', 'polygon']),
  id: ObjectIdSchema,
  role: RoleSchema,
  points: z.array(PointSchema).min(2).max(SLIPPAD_CONFIG.limits.maxPolygonPoints),
  fill: z.boolean().default(false),
  /** Trace the outline by hand (vertices stay exact). */
  rough: z.boolean().default(false),
  z: z.number().optional(),
});

export const CurveObjectSchema = z.object({
  type: z.literal('curve'),
  id: ObjectIdSchema,
  role: RoleSchema,
  points: z.array(PointSchema).min(2).max(SLIPPAD_CONFIG.limits.maxCurvePoints),
  smooth: z.boolean().default(true),
  closed: z.boolean().default(false),
  arrow: z.enum(['none', 'end', 'start', 'both']).default('none'),
  width: z.number().default(2),
  z: z.number().optional(),
});

export const PathObjectSchema = z.object({
  type: z.literal('path'),
  id: ObjectIdSchema,
  role: RoleSchema,
  d: z.string().refine(val => {
    // Only allowed SVG path commands: M L H V C S Q T A Z and finite numbers
    return /^[MLHVCSQTAZmlhvcsqtaz0-9\s.,-]+$/.test(val);
  }, 'Path d contains invalid SVG commands'),
  fill: z.boolean().default(false),
  /** Strength of the fill tint (0..1); default 0.15. */
  fillOpacity: z.number().min(0).max(1).optional(),
  width: z.number().default(2),
  arrow: z.enum(['none', 'end', 'start', 'both']).default('none'),
  dash: z.enum(['solid', 'dashed', 'dotted']).default('solid'),
  /** Trace straight strokes by hand (end points stay exact); paths with curves are drawn as given. */
  rough: z.boolean().default(false),
  z: z.number().optional(),
});

export const RectObjectSchema = z.object({
  type: z.literal('rect'),
  id: ObjectIdSchema,
  role: RoleSchema,
  at: PointSchema,
  size: PointSchema,
  radius: z.number().default(0),
  fill: z.boolean().default(false),
  rough: z.boolean().default(false),
  text: z.string().optional(),
  z: z.number().optional(),
});

export const EllipseObjectSchema = z.object({
  type: z.literal('ellipse'),
  id: ObjectIdSchema,
  role: RoleSchema,
  center: PointSchema,
  rx: z.number().positive(),
  ry: z.number().positive(),
  fill: z.boolean().default(false),
  rough: z.boolean().default(false),
  z: z.number().optional(),
});

export const TubeObjectSchema = z.object({
  type: z.literal('tube'),
  id: ObjectIdSchema,
  role: RoleSchema,
  points: z.array(PointSchema).min(2),
  width: z.number().min(6).max(40).default(12),
  segments: z.object({
    count: z.number().int().positive(),
    gapPx: z.number().positive(),
  }).optional(),
  arrow: z.boolean().default(false),
  z: z.number().optional(),
});

export const BlobObjectSchema = z.object({
  type: z.literal('blob'),
  id: ObjectIdSchema,
  role: RoleSchema,
  center: PointSchema,
  size: PointSchema,
  irregularity: z.number().min(0).max(1).default(0.3),
  seed: z.number().int().default(42),
  z: z.number().optional(),
});

export const PlotObjectSchema = z.object({
  type: z.literal('plot'),
  id: ObjectIdSchema,
  role: RoleSchema,
  expr: z.string().min(1),
  domain: z.tuple([z.number(), z.number()]),
  origin: PointSchema,
  scale: PointSchema,
  samples: z.number().int().min(20).max(400).default(100),
  axes: z.boolean().default(true),
  xLabel: z.string().optional(),
  yLabel: z.string().optional(),
  shadeAreaUnderCurve: z.boolean().default(false),
  integralLimits: z.tuple([z.number(), z.number()]).optional(),
  z: z.number().optional(),
});

export const AngleObjectSchema = z.object({
  type: z.literal('angle'),
  id: ObjectIdSchema,
  role: RoleSchema,
  vertex: z.string(),
  from: z.string(),
  to: z.string(),
  radius: z.number().default(20),
  label: z.string().optional(),
  z: z.number().optional(),
});

export const RightAngleObjectSchema = z.object({
  type: z.literal('rightAngle'),
  id: ObjectIdSchema,
  role: RoleSchema,
  vertex: z.string(),
  from: z.string(),
  to: z.string(),
  size: z.number().default(14),
  z: z.number().optional(),
});

export const CheckObjectSchema = z.object({
  type: z.literal('check'),
  id: ObjectIdSchema,
  role: RoleSchema,
  at: PointSchema,
  size: z.number().default(18),
  z: z.number().optional(),
});

export const BadgeObjectSchema = z.object({
  type: z.literal('badge'),
  id: ObjectIdSchema,
  role: RoleSchema,
  at: PointSchema,
  number: z.number().int(),
  label: z.string().optional(),
  z: z.number().optional(),
});

export const MarkerObjectSchema = z.object({
  type: z.literal('marker'),
  id: ObjectIdSchema,
  role: RoleSchema,
  at: PointSchema,
  label: z.string().optional(),
  z: z.number().optional(),
});

export const SceneObjectSchema = z.discriminatedUnion('type', [
  TextObjectSchema,
  LineObjectSchema,
  PolylineObjectSchema,
  CurveObjectSchema,
  PathObjectSchema,
  RectObjectSchema,
  EllipseObjectSchema,
  TubeObjectSchema,
  BlobObjectSchema,
  PlotObjectSchema,
  AngleObjectSchema,
  RightAngleObjectSchema,
  CheckObjectSchema,
  BadgeObjectSchema,
  MarkerObjectSchema,
]);
export type SceneObject = z.infer<typeof SceneObjectSchema>;

// ----------------------------------------------------
// Constraint Schemas (Section 2 & 4)
// ----------------------------------------------------
export const LabelConstraintSchema = z.object({
  type: z.literal('label'),
  target: z.string(),
  text: z.string().max(80),
  side: z.enum(['n', 's', 'e', 'w', 'auto']).default('auto'),
  leader: z.enum(['auto', 'none']).default('auto'),
  role: RoleSchema.default('context'),
  isMath: z.boolean().default(false),
});

export const AlignConstraintSchema = z.object({
  type: z.literal('align'),
  ids: z.array(z.string()).min(2),
  axis: z.enum(['x', 'y']),
});

export const EqualSpacingConstraintSchema = z.object({
  type: z.literal('equalSpacing'),
  ids: z.array(z.string()).min(3),
  axis: z.enum(['x', 'y']),
});

export const AttachConstraintSchema = z.object({
  type: z.literal('attach'),
  end: z.enum(['from', 'to']),
  obj: z.string(),
  ref: z.string(),
});

export const PerpendicularConstraintSchema = z.object({
  type: z.literal('perpendicular'),
  a: z.string(),
  b: z.string(),
});

export const EqualLengthConstraintSchema = z.object({
  type: z.literal('equalLength'),
  ids: z.array(z.string()).min(2),
});

export const TangentConstraintSchema = z.object({
  type: z.literal('tangent'),
  obj: z.string(),
  circle: z.string(),
});

export const OnCircleConstraintSchema = z.object({
  type: z.literal('onCircle'),
  pt: PointSchema,
  circle: z.string(),
});

export const SceneConstraintSchema = z.discriminatedUnion('type', [
  LabelConstraintSchema,
  AlignConstraintSchema,
  EqualSpacingConstraintSchema,
  AttachConstraintSchema,
  PerpendicularConstraintSchema,
  EqualLengthConstraintSchema,
  TangentConstraintSchema,
  OnCircleConstraintSchema,
]);
export type SceneConstraint = z.infer<typeof SceneConstraintSchema>;

// ----------------------------------------------------
// Event Envelope Schemas (Section 2)
// ----------------------------------------------------
const BaseEventSchema = z.object({
  v: z.literal(1),
  scene: z.string(),
  seq: z.number().int().nonnegative(),
});

export const SceneBeginEventSchema = BaseEventSchema.extend({
  t: z.literal('scene.begin'),
  title: z.string().max(SLIPPAD_CONFIG.limits.maxTitleLength),
  canvas: z.object({
    w: z.number().default(1000),
    h: z.number().default(600),
  }).default({ w: 1000, h: 600 }),
  mode: z.enum(['card', 'marker']).default('card'),
});

export const GroupBeginEventSchema = BaseEventSchema.extend({
  t: z.literal('group.begin'),
  group: z.string(),
  beat: z.number().int().positive(),
  hint: z.object({
    region: z.object({
      x: z.number(),
      y: z.number(),
      w: z.number(),
      h: z.number(),
    }).optional(),
    near: z.string().optional(),
    place: z.enum(['auto', 'left', 'right', 'below', 'above']).optional(),
  }).optional(),
});

export const ObjectAddEventSchema = BaseEventSchema.extend({
  t: z.literal('object.add'),
  group: z.string(),
  obj: SceneObjectSchema,
});

export const ConstraintAddEventSchema = BaseEventSchema.extend({
  t: z.literal('constraint.add'),
  group: z.string(),
  c: SceneConstraintSchema,
});

export const NarrationAddEventSchema = BaseEventSchema.extend({
  t: z.literal('narration.add'),
  beat: z.number().int().positive(),
  text: z.string().max(SLIPPAD_CONFIG.limits.maxNarrationLength),
});

export const GroupCommitEventSchema = BaseEventSchema.extend({
  t: z.literal('group.commit'),
  group: z.string(),
  ids: z.array(z.string()),
});

export const ObjectPatchEventSchema = BaseEventSchema.extend({
  t: z.literal('object.patch'),
  id: z.string(),
  set: z.record(z.string(), z.any()),
});

export const ChipsAddEventSchema = BaseEventSchema.extend({
  t: z.literal('chips.add'),
  options: z.array(z.string().max(40)).min(2).max(3),
});

export const SceneEndEventSchema = BaseEventSchema.extend({
  t: z.literal('scene.end'),
});

export const SlipPadEventSchema = z.discriminatedUnion('t', [
  SceneBeginEventSchema,
  GroupBeginEventSchema,
  ObjectAddEventSchema,
  ConstraintAddEventSchema,
  NarrationAddEventSchema,
  GroupCommitEventSchema,
  ObjectPatchEventSchema,
  ChipsAddEventSchema,
  SceneEndEventSchema,
]);
export type SlipPadEvent = z.infer<typeof SlipPadEventSchema>;
