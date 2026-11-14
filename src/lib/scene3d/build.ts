/**
 * Live 3D: builds a three.js scene from the model's lines (protocol.ts), one line at a time, as they arrive.
 *
 * Every shape is AskLaava's own code: the model only gives sizes, places and names. Parts sit in groups (moved and
 * animated together), labels hang above their part and follow it, arrows show forces, motions run every frame
 * without another word from the model, and flows run particles along a path (air over a wing, blood in a vessel).
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { MaterialName, Part, SceneLine } from './protocol';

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

export function geometryFor(part: Part): THREE.BufferGeometry {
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
      const curve = new THREE.CatmullRomCurve3(part.points.map((p) => new THREE.Vector3(...p)), part.closed ?? false, 'centripetal');
      return new THREE.TubeGeometry(curve, Math.max(24, part.points.length * 12), part.r, 16, part.closed ?? false);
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

function place(object: THREE.Object3D, at?: [number, number, number], rot?: [number, number, number], scale?: number | [number, number, number]) {
  if (at) object.position.set(...at);
  if (rot) object.rotation.set(rot[0] * DEG, rot[1] * DEG, rot[2] * DEG);
  if (scale !== undefined) typeof scale === 'number' ? object.scale.setScalar(scale) : object.scale.set(...scale);
}

interface Motion {
  object: THREE.Object3D;
  line: Extract<SceneLine, { t: 'motion' }>;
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
const MAX_LABELS = 12;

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
  private motions: Motion[] = [];
  private flows: Flow[] = [];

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
      case 'group': {
        const existing = this.objects.get(line.id);
        const group = existing ?? new THREE.Group();
        group.name = line.id;
        place(group, line.at, line.rot, line.scale);
        if (!existing) this.objects.set(line.id, group);
        const parent = this.parentOf(line.group === line.id ? undefined : line.group);
        if (group.parent !== parent) parent.add(group);
        return;
      }
      case 'part': {
        const mesh = new THREE.Mesh(geometryFor(line), materialFor(line.mat, line.color, line.opacity));
        mesh.name = line.id;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        place(mesh, line.at, line.rot, line.scale);
        this.parentOf(line.group).add(mesh);
        this.objects.set(line.id, mesh);
        this.fresh.push(mesh);
        if (line.label) this.labelOn(mesh, line.label);
        return;
      }
      case 'label': {
        const target = line.on ? this.objects.get(line.on) : undefined;
        if (target) this.labelOn(target, line.text);
        else if (line.at) {
          const anchor = new THREE.Object3D();
          anchor.position.set(...line.at);
          this.root.add(anchor);
          if (this.labels.length < MAX_LABELS) this.labels.push({ object: anchor, offset: new THREE.Vector3(), text: line.text });
        }
        return;
      }
      case 'arrow': {
        const arrow = makeArrow(new THREE.Vector3(...line.from), new THREE.Vector3(...line.to), line.color ?? '#2563eb');
        this.parentOf(line.group).add(arrow);
        if (line.id) this.objects.set(line.id, arrow);
        arrow.traverse((o) => o instanceof THREE.Mesh && this.fresh.push(o));
        // The arrow is made along its own y: its label is at the tip.
        if (line.label && this.labels.length < MAX_LABELS) this.labels.push({ object: arrow, offset: new THREE.Vector3(0, new THREE.Vector3(...line.from).distanceTo(new THREE.Vector3(...line.to)) * 1.02, 0), text: line.label });
        return;
      }
      case 'motion': {
        const object = this.objects.get(line.target);
        if (!object) return;
        this.motions.push({ object, line, position: object.position.clone(), rotation: object.rotation.clone(), scale: object.scale.clone() });
        return;
      }
      case 'flow': {
        const curve = new THREE.CatmullRomCurve3(line.path.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
        const length = curve.getLength();
        const count = line.count ?? Math.min(40, Math.max(8, Math.round(length * 6)));
        // Streaks, not balls: small for the model's size, stretched along the way they go.
        const across = this.size ? Math.max(...this.size) : length;
        const dot = new THREE.SphereGeometry(Math.max(0.004, across / 260), 10, 6);
        const material = new THREE.MeshBasicMaterial({ color: line.color ?? '#60a5fa', transparent: true, opacity: 0.75, depthWrite: false });
        const mesh = new THREE.InstancedMesh(dot, material, count);
        this.parentOf(line.group).add(mesh);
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

  /** A label hanging just above an object's top, in the object's own space, so it moves with it. */
  private labelOn(object: THREE.Object3D, text: string) {
    if (this.labels.length >= MAX_LABELS) return;
    const box = new THREE.Box3().setFromObject(object);
    const top = new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2);
    object.updateWorldMatrix(true, false);
    const local = object.worldToLocal(top.clone());
    this.labels.push({ object, offset: local, text });
  }

  /** The motions and flows at `seconds` after the scene began. */
  tick(seconds: number): void {
    for (const m of this.motions) {
      const { line, object } = m;
      const axis = AXES[line.axis ?? 'y'];
      const period = line.period ?? 2;
      const wave = Math.sin((seconds / period) * Math.PI * 2);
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
          const beat = Math.max(0, Math.sin((seconds / period) * Math.PI * 2)) ** 3;
          object.scale.multiplyScalar(1 + beat * (line.amount ?? 0.05));
          break;
        }
        case 'orbit': {
          const center = new THREE.Vector3(...(line.center ?? [0, 0, 0]));
          const offset = m.position.clone().sub(center).applyAxisAngle(axis, (seconds / period) * Math.PI * 2);
          object.position.copy(center).add(offset);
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
function makeArrow(from: THREE.Vector3, to: THREE.Vector3, color: string): THREE.Group {
  const group = new THREE.Group();
  const dir = to.clone().sub(from);
  const length = Math.max(dir.length(), 1e-4);
  const head = Math.min(length * 0.28, length * 0.5);
  const radius = Math.max(length * 0.025, 0.01);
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
