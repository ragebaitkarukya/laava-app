/**
 * Live 3D: builds a three.js scene from the model's lines (protocol.ts), one line at a time, as they arrive.
 *
 * Every shape is AskLaava's own code: the model only gives sizes, places and names. Parts sit in groups (moved and
 * animated together), labels hang above their part and follow it, arrows show forces, motions run every frame
 * without another word from the model, and flows run particles along a path (air over a wing, blood in a vessel).
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { MaterialName, Part, Place, SceneLine } from './protocol';
import { coil, formula, meander, pathThrough, spiral, tubeAlong } from './paths';

const DEG = Math.PI / 180;

/** How each named surface looks: physically based, so metal reflects and paint has a soft sheen. */
const MATERIAL_LOOK: Record<MaterialName, { color: string; metalness: number; roughness: number; clearcoat?: number; sheen?: number; emissive?: boolean; glass?: boolean }> = {
  paint: { color: '#8b97a5', metalness: 0.1, roughness: 0.48, clearcoat: 0.3 },
  metal: { color: '#b8bec6', metalness: 0.9, roughness: 0.32 },
  dark_metal: { color: '#4a4f57', metalness: 0.85, roughness: 0.45 },
  chrome: { color: '#e8ebef', metalness: 1, roughness: 0.08 },
  glass: { color: '#a9d4f5', metalness: 0, roughness: 0.04, glass: true },
  plastic: { color: '#d8d8d8', metalness: 0, roughness: 0.5, clearcoat: 0.2 },
  rubber: { color: '#2b2b2e', metalness: 0, roughness: 0.92 },
  matte: { color: '#c9c9c9', metalness: 0, roughness: 0.85 },
  tissue: { color: '#c0474f', metalness: 0, roughness: 0.55, sheen: 0.6, clearcoat: 0.25 },
  wood: { color: '#a0703f', metalness: 0, roughness: 0.75 },
  fabric: { color: '#7b8aa0', metalness: 0, roughness: 0.95, sheen: 0.8 },
  glow: { color: '#ffb347', metalness: 0, roughness: 0.4, emissive: true },
};

export function materialFor(name: MaterialName | undefined, color: string | undefined, opacity: number | undefined): THREE.MeshPhysicalMaterial {
  const look = MATERIAL_LOOK[name ?? 'paint'];
  const tint = new THREE.Color(color ?? look.color);
  const material = new THREE.MeshPhysicalMaterial({
    color: tint,
    metalness: look.metalness,
    roughness: look.roughness,
    clearcoat: look.clearcoat ?? 0,
    clearcoatRoughness: 0.3,
    sheen: look.sheen ?? 0,
    sheenColor: tint.clone().lerp(new THREE.Color('#ffffff'), 0.5),
    emissive: look.emissive ? tint : new THREE.Color('#000000'),
    emissiveIntensity: look.emissive ? 1.6 : 0,
    side: THREE.DoubleSide,
  });
  const see = look.glass ? Math.min(opacity ?? 0.35, 0.6) : opacity;
  if (see !== undefined && see < 1) {
    material.transparent = true;
    material.opacity = see;
    material.depthWrite = see > 0.6;
  }
  return material;
}

/** Turns a geometry made along y so that it runs along `axis` instead. */
function alongAxis(geometry: THREE.BufferGeometry, axis: 'x' | 'y' | 'z' | undefined): THREE.BufferGeometry {
  if (axis === 'x') geometry.rotateZ(-Math.PI / 2);
  else if (axis === 'z') geometry.rotateX(Math.PI / 2);
  return geometry;
}

type XYZ = [number, number, number];

/**
 * A part's shape. A tube's points are given already found (named points looked up): `points`; a coil's far end is
 * given from its start (`to`). Null when it cannot be made (a formula that is not allowed).
 */
export function geometryFor(part: Part, points: XYZ[] = [], to?: XYZ): THREE.BufferGeometry | null {
  switch (part.shape) {
    case 'box':
      return part.round && part.round > 0
        ? new RoundedBoxGeometry(part.size[0], part.size[1], part.size[2], 4, Math.min(part.round, Math.min(...part.size) / 2))
        : new THREE.BoxGeometry(...part.size);
    case 'sphere':
      return new THREE.SphereGeometry(part.r, 48, 32);
    case 'cylinder':
      return alongAxis(new THREE.CylinderGeometry(part.r2 ?? part.r ?? 0.1, part.r1 ?? part.r ?? 0.1, part.h, 48, 1), part.axis);
    case 'cone':
      return alongAxis(new THREE.ConeGeometry(part.r, part.h, 48), part.axis);
    case 'capsule':
      return alongAxis(new THREE.CapsuleGeometry(part.r, part.len, 10, 24), part.axis);
    case 'torus': {
      const torus = new THREE.TorusGeometry(part.R, part.r, 24, 72, (part.arc ?? 360) * DEG);
      // A ring facing z; along y it lies flat, along x it faces sideways.
      if (part.axis === 'y') torus.rotateX(Math.PI / 2);
      else if (part.axis === 'x') torus.rotateY(Math.PI / 2);
      return torus;
    }
    case 'tube': {
      const ends = points.map((p) => new THREE.Vector3(...p));
      if (ends.length === 2 && typeof part.r === 'number') {
        // A straight bar from one point to the other (a frame tube, a strut, an axle), closed at both ends.
        const length = Math.max(ends[0].distanceTo(ends[1]), 1e-4);
        const bar = new THREE.CylinderGeometry(part.r, part.r, length, 32, 1);
        bar.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), ends[1].clone().sub(ends[0]).normalize()));
        const middle = ends[0].clone().add(ends[1]).multiplyScalar(0.5);
        return bar.translate(middle.x, middle.y, middle.z);
      }
      // A bent tube, or one whose radius changes along it (radii given evenly from one end to the other).
      return tubeAlong(ends.length === 2 ? new THREE.LineCurve3(ends[0], ends[1]) : pathThrough(ends, part.closed), part.r, part.closed);
    }
    case 'coil':
      return coil(new THREE.Vector3(), new THREE.Vector3(...(to ?? [0, 1, 0])), part.R, part.turns, part.r, part.strands, part.rungs);
    case 'spiral':
      return tubeAlong(pathThrough(spiral(part.axis ?? 'y', part.R[0], part.R[1], part.turns, part.rise ?? 0)), part.r);
    case 'meander':
      // Its tube no thicker than its runs allow, so neighbouring runs never pass through each other.
      return tubeAlong(pathThrough(meander(part.size[0], part.size[1], part.rows, part.plane)), Math.min(part.r, (part.size[1] / Math.round(part.rows)) * 0.38));
    case 'curve': {
      const path = formula(part.x, part.y, part.z, part.range?.[0], part.range?.[1]);
      return path ? tubeAlong(pathThrough(path), part.r) : null;
    }
    case 'lathe': {
      // [radius, position along the axis]: three turns a profile round y.
      const points = part.profile.map(([r, along]) => new THREE.Vector2(Math.max(0, r), along));
      return alongAxis(new THREE.LatheGeometry(points, 64), part.axis);
    }
    case 'extrude': {
      const shape = new THREE.Shape(part.outline.map(([u, v]) => new THREE.Vector2(u, v)));
      const bevel = part.bevel ?? 0;
      const geometry = new THREE.ExtrudeGeometry(shape, {
        depth: part.depth,
        bevelEnabled: bevel > 0,
        bevelSize: bevel,
        bevelThickness: bevel,
        bevelSegments: 3,
        curveSegments: 24,
      });
      geometry.translate(0, 0, -part.depth / 2);
      // The outline is drawn in a plane: xy (upright, facing z), xz (lying flat, like a wing), yz (upright, facing x).
      if (part.plane === 'xz') geometry.rotateX(Math.PI / 2);
      else if (part.plane === 'yz') geometry.rotateY(-Math.PI / 2);
      geometry.computeVertexNormals();
      return geometry;
    }
  }
}

function place(object: THREE.Object3D, at?: XYZ, rot?: XYZ, scale?: number | XYZ) {
  if (at) object.position.set(...at);
  if (rot) object.rotation.set(rot[0] * DEG, rot[1] * DEG, rot[2] * DEG);
  if (scale !== undefined) typeof scale === 'number' ? object.scale.setScalar(scale) : object.scale.set(...scale);
}

interface Motion {
  object: THREE.Object3D;
  line: Extract<SceneLine, { t: 'motion' }>;
  /** What an orbit goes round, in the space of the object's parent. */
  center: THREE.Vector3;
  position: THREE.Vector3;
  rotation: THREE.Euler;
  scale: THREE.Vector3;
}

interface Flow {
  curve: THREE.CatmullRomCurve3;
  mesh: THREE.InstancedMesh;
  speed: number;
  length: number;
}

/** What a label is: where it hangs (in its object's space) and its words. The view draws it. */
export interface Label {
  object: THREE.Object3D;
  offset: THREE.Vector3;
  text: string;
}

/** More labels than this crowd the model: the first ones written (the model is told to give at most ten) are kept. */
const MAX_LABELS = 10;

const AXES = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };

export class SceneBuilder {
  readonly root = new THREE.Group();
  readonly objects = new Map<string, THREE.Object3D>();
  readonly labels: Label[] = [];
  readonly captions: string[] = [];
  title = '';
  size: [number, number, number] | null = null;
  view: Extract<SceneLine, { t: 'camera' }> | null = null;
  chips: string[] = [];
  done = false;
  /** Meshes added since the view last looked, for it to fade them in. */
  readonly fresh: THREE.Mesh[] = [];
  /** Names of points asked for but never given: the lines that used them were skipped. */
  readonly unknownPoints: string[] = [];
  private motions: Motion[] = [];
  private flows: Flow[] = [];
  /** The model's named points (joints), in the scene's own space. */
  private readonly points = new Map<string, THREE.Vector3>();
  /** Each straight bar's two ends, in its parent's space (looseParts checks that both meet something). */
  private readonly barEnds = new WeakMap<THREE.Object3D, THREE.Vector3[]>();
  /** Each ring (torus): its box is a whole disc, so how near a point is to it is measured from the ring itself. */
  private readonly rings = new WeakMap<THREE.Object3D, { R: number; r: number; axis: 'x' | 'y' | 'z' }>();

  /**
   * Where a place is, in the space of `parent`: as given, or a named point looked up (named points are in the
   * scene's space, so a part in a group still lands on the very point). Undefined when none was given; null when
   * the name is not known.
   */
  private where(place: Place | undefined, parent: THREE.Object3D): XYZ | undefined | null {
    if (place === undefined || typeof place !== 'string') return place;
    const point = this.points.get(place);
    if (!point) {
      if (!this.unknownPoints.includes(place)) this.unknownPoints.push(place);
      return null;
    }
    this.root.updateWorldMatrix(false, false);
    parent.updateWorldMatrix(true, false);
    return parent.worldToLocal(this.root.localToWorld(point.clone())).toArray() as XYZ;
  }

  /** Every place in a list, or null if any is not known. */
  private allWhere(places: readonly Place[], parent: THREE.Object3D): XYZ[] | null {
    const found = places.map((p) => this.where(p, parent));
    return found.every((p): p is XYZ => Array.isArray(p)) ? found : null;
  }

  /** The group named `id`, made where it is first needed (at the origin) if it has not been given. */
  private parentOf(id: string | undefined): THREE.Object3D {
    if (!id) return this.root;
    let group = this.objects.get(id);
    if (!group) {
      group = new THREE.Group();
      group.name = id;
      this.objects.set(id, group);
      this.root.add(group);
    }
    return group;
  }

  add(line: SceneLine): void {
    switch (line.t) {
      case 'scene':
        this.title = line.title;
        this.size = line.size ?? null;
        return;
      case 'plan':
        return;
      case 'points':
        for (const [name, at] of Object.entries(line.p)) this.points.set(name, new THREE.Vector3(...at));
        return;
      case 'group': {
        const existing = this.objects.get(line.id);
        const group = existing ?? new THREE.Group();
        group.name = line.id;
        const parent = this.parentOf(line.group === line.id ? undefined : line.group);
        const at = this.where(line.at, parent);
        if (at === null) return;
        place(group, at, line.rot, line.scale);
        if (!existing) this.objects.set(line.id, group);
        if (group.parent !== parent) parent.add(group);
        return;
      }
      case 'part': {
        const parent = this.parentOf(line.group);
        const at = this.where(line.at, parent);
        const points = line.shape === 'tube' ? this.allWhere(line.points, parent) : [];
        // A coil runs from its "at" to its "to": its shape is made from the start, out to the far end.
        const end = line.shape === 'coil' ? this.where(line.to, parent) : undefined;
        if (at === null || points === null || end === null) return;
        const to = end && ([end[0] - (at?.[0] ?? 0), end[1] - (at?.[1] ?? 0), end[2] - (at?.[2] ?? 0)] as XYZ);
        const geometry = geometryFor(line, points, to);
        if (!geometry) return;
        const mesh = new THREE.Mesh(geometry, materialFor(line.mat, line.color, line.opacity));
        mesh.name = line.id;
        if (line.cut) this.cutOpen(mesh, line.cut);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        place(mesh, at, line.rot, line.scale);
        if (points.length === 2 && !at && !line.rot && line.scale === undefined) this.barEnds.set(mesh, points.map((p) => new THREE.Vector3(...p)));
        if (line.shape === 'torus') this.rings.set(mesh, { R: line.R, r: line.r, axis: line.axis ?? 'z' });
        // The same id again is the part written anew: the new one takes its place.
        this.remove(line.id);
        parent.add(mesh);
        this.objects.set(line.id, mesh);
        this.fresh.push(mesh);
        if (line.label) this.labelOn(mesh, line.label);
        return;
      }
      case 'label': {
        const target = line.on ? this.objects.get(line.on) : undefined;
        if (target) this.labelOn(target, line.text);
        else {
          const at = this.where(line.at, this.root);
          if (!at) return;
          const anchor = new THREE.Object3D();
          anchor.position.set(...at);
          this.root.add(anchor);
          if (this.labels.length < MAX_LABELS) this.labels.push({ object: anchor, offset: new THREE.Vector3(), text: line.text });
        }
        return;
      }
      case 'arrow': {
        const parent = this.parentOf(line.group);
        const ends = this.allWhere([line.from, line.to], parent);
        if (!ends) return;
        const [from, to] = ends.map((p) => new THREE.Vector3(...p));
        const arrow = makeArrow(from, to, line.color ?? '#2563eb', (this.size ? Math.max(...this.size) : from.distanceTo(to) * 2.5) / 200);
        parent.add(arrow);
        if (line.id) this.objects.set(line.id, arrow);
        arrow.traverse((o) => o instanceof THREE.Mesh && this.fresh.push(o));
        // The arrow is made along its own y: its label is at the tip.
        if (line.label && this.labels.length < MAX_LABELS) this.labels.push({ object: arrow, offset: new THREE.Vector3(0, from.distanceTo(to) * 1.02, 0), text: line.label });
        return;
      }
      case 'motion': {
        const object = this.objects.get(line.target);
        if (!object) return;
        const center = this.where(line.center, object.parent ?? this.root);
        if (center === null) return;
        // A label on something that spins, swings, slides or beats stays where it is (on a wheel it went round with the
        // wheel, and a piston's kept shoving its neighbours); only on something that travels (an orbit) it goes along.
        if (line.kind !== 'orbit') this.holdLabels(object);
        this.motions.push({ object, line, center: new THREE.Vector3(...(center ?? [0, 0, 0])), position: object.position.clone(), rotation: object.rotation.clone(), scale: object.scale.clone() });
        return;
      }
      case 'flow': {
        const parent = this.parentOf(line.group);
        const path = this.allWhere(line.path, parent);
        if (!path) return;
        const curve = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
        const length = curve.getLength();
        // As many as the path is long against the model: a path across the whole model gets about two dozen.
        const count = line.count ?? Math.min(40, Math.max(8, Math.round((length / Math.max(this.size ? Math.max(...this.size) : length, 1e-6)) * 24)));
        // Streaks, not balls: small for the model's size, stretched along the way they go. Sized from the model alone:
        // a floor in metres made each one 4 mm across on an eye 24 mm wide, and the rays came out as fans (2026-11-15).
        const across = this.size ? Math.max(...this.size) : length;
        const dot = new THREE.SphereGeometry(across / 260, 10, 6);
        const material = new THREE.MeshBasicMaterial({ color: line.color ?? '#60a5fa', transparent: true, opacity: 0.75, depthWrite: false });
        const mesh = new THREE.InstancedMesh(dot, material, count);
        parent.add(mesh);
        this.flows.push({ curve, mesh, speed: line.speed ?? 1, length });
        return;
      }
      case 'caption':
        this.captions.push(line.text);
        return;
      case 'camera':
        this.view = line;
        return;
      case 'done':
        this.chips = line.chips ?? [];
        this.done = true;
        return;
    }
  }

  /** Labels on `object` or anything in it are moved onto fixed points where they are now. */
  private holdLabels(object: THREE.Object3D) {
    const inside = (o: THREE.Object3D | null): boolean => !!o && (o === object || inside(o.parent));
    this.root.updateMatrixWorld(true);
    for (const label of this.labels) {
      if (!inside(label.object)) continue;
      const anchor = new THREE.Object3D();
      anchor.position.copy(this.root.worldToLocal(label.offset.clone().applyMatrix4(label.object.matrixWorld)));
      this.root.add(anchor);
      label.object = anchor;
      label.offset = new THREE.Vector3();
    }
  }

  /** Takes a part out (when it is written again), with its label and motions. */
  private remove(id: string) {
    const old = this.objects.get(id);
    if (!(old instanceof THREE.Mesh)) return;
    old.removeFromParent();
    old.geometry.dispose();
    (old.material as THREE.Material).dispose();
    this.objects.delete(id);
    const label = this.labels.findIndex((l) => l.object === old);
    if (label >= 0) this.labels.splice(label, 1);
    this.motions = this.motions.filter((m) => m.object !== old);
    const fresh = this.fresh.indexOf(old);
    if (fresh >= 0) this.fresh.splice(fresh, 1);
  }

  /**
   * Parts that touch no other part: how a scene that is not put together shows (a frame tube that misses its wheel,
   * a fork in mid-air). Things that orbit are free by nature and are not counted. Boxes are compared, grown by
   * `margin` of the model's size, so a part that only nearly meets another still counts as meeting it.
   */
  looseParts(margin = 0.01): string[] {
    const orbiting = new Set(this.motions.filter((m) => m.line.kind === 'orbit').map((m) => m.object));
    const free = (o: THREE.Object3D | null): boolean => !!o && (orbiting.has(o) || free(o.parent));
    this.root.updateMatrixWorld(true);
    // Each part as its own box, turned with it (a tilted bar's box is the bar, not the space around it), and a few
    // hundred points of its surface.
    const parts = [...this.objects]
      .filter((e): e is [string, THREE.Mesh] => e[1] instanceof THREE.Mesh && !free(e[1]))
      .map(([id, mesh]) => {
        mesh.geometry.computeBoundingBox();
        const position = mesh.geometry.getAttribute('position');
        const step = Math.max(1, Math.floor(position.count / 300));
        const surface: THREE.Vector3[] = [];
        for (let i = 0; i < position.count; i += step) surface.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld));
        return { id, mesh, box: mesh.geometry.boundingBox!, inverse: mesh.matrixWorld.clone().invert(), scale: mesh.matrixWorld.getMaxScaleOnAxis(), surface };
      });
    const size = parts.reduce((b, p) => b.union(new THREE.Box3().setFromObject(p.mesh)), new THREE.Box3()).getSize(new THREE.Vector3()).length();
    const reach = size * margin;
    const near = (point: THREE.Vector3, part: (typeof parts)[number]) => {
      const local = point.clone().applyMatrix4(part.inverse);
      const ring = this.rings.get(part.mesh);
      if (!ring) return part.box.distanceToPoint(local) * part.scale <= reach;
      // In the ring's own space: how far round from its axis, and how far along it.
      const along = local[ring.axis];
      const round = Math.hypot(...(['x', 'y', 'z'] as const).filter((k) => k !== ring.axis).map((k) => local[k]));
      return (Math.hypot(round - ring.R, along) - ring.r) * part.scale <= reach;
    };
    const touch = (a: (typeof parts)[number], b: (typeof parts)[number]) => a.surface.some((p) => near(p, b)) || b.surface.some((p) => near(p, a));
    const loose: string[] = [];
    for (const a of parts) {
      if (!parts.some((b) => b !== a && touch(a, b))) loose.push(a.id);
      else
        // A bar must meet something at each end, not only somewhere along it.
        for (const [n, end] of (this.barEnds.get(a.mesh) ?? []).entries()) {
          const world = end.clone().applyMatrix4(a.mesh.parent!.matrixWorld);
          if (!parts.some((b) => b !== a && near(world, b))) loose.push(`${a.id} (${n ? 'second' : 'first'} end)`);
        }
    }
    return loose;
  }

  /** A label hanging just above an object's top, in the object's own space, so it moves with it. */
  private labelOn(object: THREE.Object3D, text: string) {
    if (this.labels.length >= MAX_LABELS) return;
    // A ring is named on the ring itself (at the top of a standing one, the front of a lying one), not in its hole,
    // where an asteroid belt's name landed on the Sun.
    const ring = this.rings.get(object);
    let offset: THREE.Vector3;
    if (ring) offset = new THREE.Vector3(...({ x: [0, ring.R, 0], y: [0, 0, ring.R], z: [0, ring.R, 0] }[ring.axis] as XYZ));
    else {
      const box = new THREE.Box3().setFromObject(object);
      object.updateWorldMatrix(true, false);
      offset = object.worldToLocal(new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2));
    }
    this.labels.push({ object, offset, text });
    // Named after its motion was given (a label line at the end): held still all the same.
    for (const m of this.motions) if (m.line.kind !== 'orbit') this.holdLabels(m.object);
  }

  /** Parts cut open (a cutaway), with the side taken away in the model's own frame (see cutOpen). */
  private cuts: { mesh: THREE.Mesh; normal: THREE.Vector3; plane: THREE.Plane }[] = [];

  /**
   * Cuts a part open: the half of it on the `side` of its centre is not drawn (a clipping plane through its middle,
   * turned with the model every frame), and its inside faces are drawn too, so the cut shows the part's thickness.
   * The renderer must have localClippingEnabled (Scene3DView sets it).
   */
  private cutOpen(mesh: THREE.Mesh, side: 'x' | 'y' | 'z' | '-x' | '-y' | '-z'): void {
    const axis = AXES[side.replace('-', '') as 'x' | 'y' | 'z'];
    // A plane keeps what is on the side its normal points to: the normal points away from the half taken away.
    const normal = axis.clone().multiplyScalar(side.startsWith('-') ? 1 : -1);
    const plane = new THREE.Plane();
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      material.clippingPlanes = [plane];
      material.clipShadows = true;
      material.side = THREE.DoubleSide;
    }
    this.cuts.push({ mesh, normal, plane });
    this.placeCuts();
  }

  /** Each cut's plane where its part is now, in the world (the model turns, moves and pulses). */
  private placeCuts(): void {
    const centre = new THREE.Vector3();
    const turned = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    for (const cut of this.cuts) {
      cut.mesh.updateWorldMatrix(true, false);
      cut.mesh.getWorldPosition(centre);
      this.root.getWorldQuaternion(rotation);
      cut.plane.setFromNormalAndCoplanarPoint(turned.copy(cut.normal).applyQuaternion(rotation), centre);
    }
  }

  /** The motions and flows at `seconds` after the scene began. */
  tick(seconds: number): void {
    this.placeCuts();
    for (const m of this.motions) {
      const { line, object } = m;
      const axis = AXES[line.axis ?? 'y'];
      const period = line.period ?? 2;
      // Where in its cycle it is: parts given different phases move apart (an engine's pistons, a walker's legs).
      const cycle = (seconds / period) * Math.PI * 2 + (line.phase ?? 0) * DEG;
      const wave = Math.sin(cycle);
      object.position.copy(m.position);
      object.rotation.copy(m.rotation);
      object.scale.copy(m.scale);
      switch (line.kind) {
        case 'spin':
          object.rotateOnAxis(axis, seconds * (line.speed ?? 1) * Math.PI * 2);
          break;
        case 'swing':
          object.rotateOnAxis(axis, wave * (line.angle ?? 15) * DEG);
          break;
        case 'slide':
          object.position.addScaledVector(axis, wave * (line.distance ?? 0.1));
          break;
        case 'pulse': {
          const beat = Math.max(0, wave) ** 3;
          object.scale.multiplyScalar(1 + beat * (line.amount ?? 0.05));
          break;
        }
        case 'orbit': {
          const offset = m.position.clone().sub(m.center).applyAxisAngle(axis, (seconds / period) * Math.PI * 2);
          object.position.copy(m.center).add(offset);
          break;
        }
      }
    }
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const stretch = new THREE.Vector3(3.2, 1, 1);
    for (const f of this.flows) {
      for (let i = 0; i < f.mesh.count; i++) {
        const u = (((seconds * f.speed) / Math.max(f.length, 0.001) + i / f.mesh.count) % 1 + 1) % 1;
        turn.setFromUnitVectors(AXES.x, f.curve.getTangentAt(u));
        matrix.compose(f.curve.getPointAt(u), turn, stretch);
        f.mesh.setMatrixAt(i, matrix);
      }
      f.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
      }
    });
  }
}

/** An arrow from `from` to `to`: a shaft and a head, in one colour, slightly glowing so it reads as a force, not a part. */
function makeArrow(from: THREE.Vector3, to: THREE.Vector3, color: string, thickest: number): THREE.Group {
  const group = new THREE.Group();
  const dir = to.clone().sub(from);
  const length = Math.max(dir.length(), 1e-4);
  // Thin for the model's size, however long: a long arrow on a bicycle was as thick as its frame (2026-11-14).
  const radius = Math.min(length * 0.025, thickest);
  const head = Math.min(length * 0.3, radius * 9);
  const material = new THREE.MeshStandardMaterial({ color, emissive: new THREE.Color(color), emissiveIntensity: 0.35, roughness: 0.4 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length - head, 16), material);
  shaft.position.y = (length - head) / 2;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(radius * 2.6, head, 24), material);
  tip.position.y = length - head / 2;
  group.add(shaft, tip);
  group.position.copy(from);
  group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return group;
}
