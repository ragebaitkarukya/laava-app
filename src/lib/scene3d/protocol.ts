/**
 * Live 3D: the language a model writes a 3D model in, one JSON object per line, built as each line arrives.
 *
 * Declarative on purpose. HeyClicky's model writes JavaScript that its app runs; here the model only names parts,
 * their exact sizes and places, materials, labels, forces and motions, and AskLaava's own code builds them. A model
 * (or a page it read) can never make AskLaava run code: the worst a bad line can do is be skipped.
 *
 * Units are metres, with real dimensions; x is to the right, y up, z towards the viewer. Angles are in degrees.
 *
 *   {"t":"scene","title":"F-16 Fighting Falcon","size":[15,4.8,9.5]}
 *   {"t":"plan","text":"..."}                                   the model's own plan (not drawn)
 *   {"t":"points","p":{"rear_axle":[-0.5,0.34,0],"seat":[-0.2,0.8,0]}}   named joints: wherever a place is wanted, a
 *                                                               name will do, and parts given the same name meet exactly
 *   {"t":"group","id":"wing_l","at":[0,1.4,-1],"rot":[0,0,0]}  parts can sit in a group (moved and animated together)
 *   {"t":"part","id":"fuselage","shape":"lathe","axis":"x","profile":[[0,7.5],[0.45,5.5],...],"mat":"paint","color":"#8a97a6"}
 *   {"t":"label","text":"Air intake","on":"intake"}             or "at":[x,y,z]
 *   {"t":"arrow","from":[0,2,0],"to":[0,5,0],"color":"#16a34a","label":"Lift"}
 *   {"t":"motion","target":"fan","kind":"spin","axis":"x","speed":2}   "phase" (degrees) sets moving parts apart
 *   {"t":"flow","path":[[...],[...]],"color":"#60a5fa","speed":1.5}   particles running along a path (air, blood)
 *   {"t":"caption","text":"Air comes in through the intakes..."}
 *   {"t":"camera","view":"iso"}
 *   {"t":"done","chips":["How the engine works","Why the wings sweep back"]}
 */

import { z } from 'zod';

const num = z.number().finite();
const xyz = z.tuple([num, num, num]);
const vec2 = z.tuple([num, num]);
const id = z.string().regex(/^[A-Za-z][\w-]{0,47}$/);
/** A place: [x, y, z], or the name of a point given in a points line (build.ts looks it up). */
const vec3 = z.union([xyz, id]);
export type Place = z.infer<typeof vec3>;
const axis = z.enum(['x', 'y', 'z']);
const color = z.string().regex(/^#(?:[0-9a-fA-F]{3}){1,2}$/);
const shortText = z.string().trim().min(1).max(60);

/** Surfaces, as a person would name them; each has its own look (see build.ts). */
export const MATERIALS = ['paint', 'metal', 'dark_metal', 'chrome', 'glass', 'plastic', 'rubber', 'matte', 'tissue', 'wood', 'fabric', 'glow'] as const;
export type MaterialName = (typeof MATERIALS)[number];

/**
 * Other names models give surfaces, and the look that suits each. A surface the app does not know is never a reason
 * to drop a part (a bicycle lost its saddle to "leather", 2026-11-14): it gets a plain matte look.
 */
const SURFACES: Record<string, MaterialName> = {
  leather: 'fabric', cloth: 'fabric', textile: 'fabric', foam: 'fabric', felt: 'fabric',
  steel: 'metal', aluminium: 'metal', aluminum: 'metal', iron: 'dark_metal', titanium: 'metal', brass: 'metal', copper: 'metal', silver: 'chrome', gold: 'metal', carbon: 'dark_metal', carbon_fiber: 'dark_metal', cast_iron: 'dark_metal',
  skin: 'tissue', flesh: 'tissue', muscle: 'tissue', organ: 'tissue', bone: 'matte', blood: 'tissue',
  stone: 'matte', rock: 'matte', concrete: 'matte', ceramic: 'plastic', clay: 'matte', paper: 'matte', sand: 'matte', soil: 'matte',
  water: 'glass', ice: 'glass', crystal: 'glass', liquid: 'glass',
  emissive: 'glow', light: 'glow', fire: 'glow', flame: 'glow', lava: 'glow', neon: 'glow', led: 'glow', plasma: 'glow',
  rubber_tire: 'rubber', tyre: 'rubber', tire: 'rubber',
  gloss: 'paint', glossy: 'paint', painted: 'paint', car_paint: 'paint',
};
const material = z.preprocess(
  (m) => (typeof m === 'string' ? ((MATERIALS as readonly string[]).includes(m.toLowerCase()) ? m.toLowerCase() : (SURFACES[m.toLowerCase()] ?? 'matte')) : m),
  z.enum(MATERIALS)
);

const common = {
  id,
  at: vec3.optional(),
  rot: xyz.optional(),
  scale: z.union([num, xyz]).optional(),
  group: id.optional(),
  mat: material.optional(),
  color: color.optional(),
  opacity: num.min(0.05).max(1).optional(),
  /**
   * A cutaway: the half of this part on that side of its centre is taken away, so what is inside shows (an eyeball,
   * a heart, an engine block, a pipe). "z" takes away the half nearest the viewer, "-y" the lower half.
   */
  cut: z.enum(['x', 'y', 'z', '-x', '-y', '-z']).optional(),
  label: shortText.optional(),
};

const pos = num.positive().max(10_000);
/** Radii given evenly along a tube, from one end to the other. */
const radii = z.array(num.min(0).max(10_000)).min(2).max(24);

export const PartSchema = z.discriminatedUnion('shape', [
  z.object({ t: z.literal('part'), shape: z.literal('box'), size: xyz, round: num.min(0).max(1000).optional(), ...common }),
  z.object({ t: z.literal('part'), shape: z.literal('sphere'), r: pos, ...common }),
  z.object({ t: z.literal('part'), shape: z.literal('cylinder'), r: pos.optional(), r1: num.min(0).max(10_000).optional(), r2: num.min(0).max(10_000).optional(), h: pos, axis: axis.optional(), ...common }),
  z.object({ t: z.literal('part'), shape: z.literal('cone'), r: pos, h: pos, axis: axis.optional(), ...common }),
  z.object({ t: z.literal('part'), shape: z.literal('torus'), R: pos, r: pos, axis: axis.optional(), arc: num.min(1).max(360).optional(), ...common }),
  z.object({ t: z.literal('part'), shape: z.literal('capsule'), r: pos, len: num.min(0).max(10_000), axis: axis.optional(), ...common }),
  // A pipe through points: vessels, hoses, wires, exhaust pipes.
  // r may be a list of radii, given evenly from one end to the other: a tube that swells and narrows (a vessel, a horn, a gut).
  z.object({ t: z.literal('part'), shape: z.literal('tube'), points: z.array(vec3).min(2).max(64), r: z.union([pos, radii]), closed: z.boolean().optional(), ...common }),
  // A helix from "at" to "to": R its radius, "turns", r the wire; two strands (half a turn apart) with rungs per turn make DNA.
  z.object({ t: z.literal('part'), shape: z.literal('coil'), to: vec3, R: pos, turns: num.min(0.25).max(200), r: pos, strands: z.number().int().min(1).max(2).optional(), rungs: num.min(0).max(20).optional(), ...common }),
  // A spiral round "axis" through "at": radius from R[0] out to R[1] in "turns", rising "rise" along the axis; r the tube (radii taper): a cochlea, a shell.
  z.object({ t: z.literal('part'), shape: z.literal('spiral'), R: z.tuple([num.min(0), pos]), turns: num.min(0.25).max(40), rise: num.optional(), r: z.union([pos, radii]), axis: axis.optional(), ...common }),
  // A tube packed back and forth in a w by h patch of "plane" centred on "at", "rows" runs: the small intestine, a convoluted tubule.
  z.object({ t: z.literal('part'), shape: z.literal('meander'), size: z.tuple([pos, pos]), rows: num.min(2).max(16), r: pos, plane: z.enum(['xy', 'xz', 'yz']).optional(), ...common }),
  // A tube along x = f(t), y = g(t), z = h(t) from "at", t over "t": any path a formula describes.
  z.object({ t: z.literal('part'), shape: z.literal('curve'), x: z.string().max(200), y: z.string().max(200), z: z.string().max(200), range: z.tuple([num, num]).optional(), r: z.union([pos, radii]), ...common }),
  // A profile turned round an axis, as on a lathe: [radius, position along the axis]. Fuselages, nacelles, bottles.
  z.object({ t: z.literal('part'), shape: z.literal('lathe'), profile: z.array(vec2).min(2).max(64), axis: axis.optional(), ...common }),
  // A flat outline given thickness: wings, fins, plates, brackets. `plane` is the plane the outline is drawn in.
  z.object({ t: z.literal('part'), shape: z.literal('extrude'), outline: z.array(vec2).min(3).max(64), depth: pos, plane: z.enum(['xy', 'xz', 'yz']).optional(), bevel: num.min(0).max(1000).optional(), ...common }),
]);
export type Part = z.infer<typeof PartSchema>;

export const SceneLineSchema = z.union([
  z.object({ t: z.literal('scene'), title: shortText, size: xyz.optional() }),
  z.object({ t: z.literal('plan'), text: z.string().max(4000) }),
  z.object({ t: z.literal('points'), p: z.record(id, xyz).refine((p) => Object.keys(p).length <= 96, 'at most 96 points') }),
  z.object({ t: z.literal('group'), id, at: vec3.optional(), rot: xyz.optional(), scale: z.union([num, xyz]).optional(), group: id.optional() }),
  PartSchema,
  z.object({ t: z.literal('label'), text: shortText, on: id.optional(), at: vec3.optional() }),
  z.object({ t: z.literal('arrow'), from: vec3, to: vec3, color: color.optional(), label: shortText.optional(), id: id.optional(), group: id.optional() }),
  z.object({
    t: z.literal('motion'),
    target: id,
    kind: z.enum(['spin', 'swing', 'slide', 'pulse', 'orbit']),
    axis: axis.optional(),
    // spin: turns a second; swing: degrees either way; slide: distance either way; pulse: how much bigger; orbit: centre.
    // A negative angle or distance moves the other way first (a piston opposite its neighbour), as does a phase.
    speed: num.min(-50).max(50).optional(),
    angle: num.min(-180).max(180).optional(),
    distance: num.min(-10_000).max(10_000).optional(),
    phase: num.min(-360).max(360).optional(),
    amount: num.min(0).max(1).optional(),
    center: vec3.optional(),
    period: num.min(0.1).max(120).optional(),
  }),
  z.object({ t: z.literal('flow'), path: z.array(vec3).min(2).max(64), color: color.optional(), speed: num.min(0.05).max(20).optional(), count: z.number().int().min(1).max(80).optional(), id: id.optional(), group: id.optional() }),
  z.object({ t: z.literal('caption'), text: z.string().trim().min(1).max(200) }),
  z.object({ t: z.literal('camera'), view: z.enum(['iso', 'front', 'back', 'side', 'top', 'below']).optional(), pos: xyz.optional(), look: xyz.optional() }),
  z.object({ t: z.literal('done'), chips: z.array(shortText).max(4).optional() }),
]);
export type SceneLine = z.infer<typeof SceneLineSchema>;

/** Most parts a scene may have: more is clutter, and slow. */
export const MAX_PARTS = 180;

export interface LineIssue {
  line: string;
  why: string;
}

/** A key a model left unquoted or half-quoted (`len":0.4`, `r:0.2`): quoted, so one slip does not lose a part. */
const quoteKeys = (text: string) => text.replace(/([{,]\s*)"?([A-Za-z_]\w*)"?\s*:/g, '$1"$2":');

/**
 * One line of the model's answer as an instruction, or null with what was wrong. Tolerant of what models add: a
 * code fence, a trailing comma, a missing "t" on a part, a key left unquoted.
 */
export function parseSceneLine(raw: string): { line: SceneLine | null; issue: LineIssue | null } {
  const text = raw.trim().replace(/,\s*$/, '');
  if (!text || text.startsWith('```') || text === 'NONE') return { line: null, issue: null };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    try {
      value = JSON.parse(quoteKeys(text));
    } catch {
      return { line: null, issue: { line: text.slice(0, 120), why: 'not JSON' } };
    }
  }
  if (value && typeof value === 'object' && !('t' in value) && 'shape' in value) (value as Record<string, unknown>).t = 'part';
  // A sphere given its size as "scale" alone ("scale":[0.06,0.07,0.06]) is a unit sphere scaled to those radii.
  // Live, 2026-11-16: all five lobes of a model of the lungs were written so, and dropped.
  if (value && typeof value === 'object') {
    const v = value as Record<string, unknown>;
    if (v.t === 'part' && v.shape === 'sphere' && v.r === undefined && v.scale !== undefined) v.r = 1;
  }
  const parsed = SceneLineSchema.safeParse(value);
  if (!parsed.success) return { line: null, issue: { line: text.slice(0, 120), why: parsed.error.issues[0]?.message ?? 'not understood' } };
  return { line: parsed.data, issue: null };
}

/** Reads a streaming answer line by line: each complete line is handed over as it arrives. */
export class SceneStream {
  private carry = '';
  readonly issues: LineIssue[] = [];
  private parts = 0;

  constructor(private readonly onLine: (line: SceneLine) => void) {}

  push(delta: string): void {
    const text = this.carry + delta;
    const lines = text.split('\n');
    this.carry = lines.pop() ?? '';
    for (const line of lines) this.take(line);
  }

  end(): void {
    if (this.carry.trim()) this.take(this.carry);
    this.carry = '';
  }

  private take(raw: string) {
    const { line, issue } = parseSceneLine(raw);
    if (issue) this.issues.push(issue);
    if (!line) return;
    if (line.t === 'part' && ++this.parts > MAX_PARTS) return;
    this.onLine(line);
  }
}
