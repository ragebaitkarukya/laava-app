/**
 * Live 3D: the paths and tubes the engine works out from a few numbers (owner, 2026-11-14: "introduce new formulas,
 * new instructions ... picture perfect, accurate models"), as the 2D engine's curves.ts does on paper:
 *
 *   tubeAlong   a tube along any path whose radius may change along it (a vessel narrowing, a horn, a gut, a tail)
 *   helix       a helix between two points: a spring, a coil, DNA's strands
 *   spiral      a flat or rising spiral round an axis: a cochlea, a shell, a galaxy's arm
 *   meander     a tube's path packed back and forth in a patch: the small intestine, a convoluted tubule
 *   formula     a path from x = f(t), y = g(t), z = h(t), through the graphs' allow-list (nothing else runs)
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { compileFormula } from '../diagram/layouts/plot';
import { meander as meander2d } from '../diagram/curves';

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The radius at a fraction u along a tube: one radius, or a spline (Catmull-Rom) through radii given evenly. */
export function radiusAt(r: number | readonly number[], u: number): number {
  if (typeof r === 'number') return r;
  const n = r.length;
  if (n === 1) return r[0];
  const x = clamp(u, 0, 1) * (n - 1);
  const i = Math.min(Math.floor(x), n - 2);
  const t = x - i;
  const at = (k: number) => r[clamp(k, 0, n - 1)];
  const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  return Math.max(0, 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t));
}

/**
 * A tube along `curve`, `r` thick at each place along it (one radius, or radii given evenly from end to end), its
 * ends closed with flat caps unless the path closes on itself. Rings follow the path's own frames, so it never twists.
 */
export function tubeAlong(curve: THREE.Curve<THREE.Vector3>, r: number | readonly number[], closed = false): THREE.BufferGeometry {
  const length = curve.getLength();
  const widest = typeof r === 'number' ? r : Math.max(...r, 1e-6);
  const segments = Math.round(clamp(length / Math.max(widest * 0.5, length / 400), 24, 400));
  const radial = 20;
  const frames = curve.computeFrenetFrames(segments, closed);
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    curve.getPointAt(u, p);
    const radius = radiusAt(r, u);
    for (let j = 0; j <= radial; j++) {
      const v = (j / radial) * TAU;
      n.copy(frames.normals[i]).multiplyScalar(Math.cos(v)).addScaledVector(frames.binormals[i], Math.sin(v)).normalize();
      position.push(p.x + n.x * radius, p.y + n.y * radius, p.z + n.z * radius);
      normal.push(n.x, n.y, n.z);
      uv.push(u, j / radial);
    }
  }
  for (let i = 0; i < segments; i++)
    for (let j = 0; j < radial; j++) {
      const [a, b] = [i * (radial + 1) + j, (i + 1) * (radial + 1) + j];
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  if (!closed)
    for (const [u, sign] of [[0, -1], [1, 1]] as const) {
      // A flat cap: a centre and a ring of its own, facing out along the path.
      const radius = radiusAt(r, u);
      if (radius <= 0) continue;
      const frame = u === 0 ? 0 : segments;
      curve.getPointAt(u, p);
      const facing = curve.getTangentAt(u).multiplyScalar(sign);
      const centre = position.length / 3;
      position.push(p.x, p.y, p.z);
      normal.push(facing.x, facing.y, facing.z);
      uv.push(0.5, 0.5);
      for (let j = 0; j <= radial; j++) {
        const v = (j / radial) * TAU;
        n.copy(frames.normals[frame]).multiplyScalar(Math.cos(v)).addScaledVector(frames.binormals[frame], Math.sin(v));
        position.push(p.x + n.x * radius, p.y + n.y * radius, p.z + n.z * radius);
        normal.push(facing.x, facing.y, facing.z);
        uv.push(0.5 + Math.cos(v) / 2, 0.5 + Math.sin(v) / 2);
      }
      for (let j = 0; j < radial; j++) index.push(...(sign > 0 ? [centre, centre + 1 + j, centre + 2 + j] : [centre, centre + 2 + j, centre + 1 + j]));
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

/** A smooth path through points. */
export const pathThrough = (points: readonly THREE.Vector3[], closed = false) => new THREE.CatmullRomCurve3([...points], closed, 'centripetal');

/** Two unit vectors square to `axis` and to each other. */
function across(axis: THREE.Vector3): [THREE.Vector3, THREE.Vector3] {
  const helper = Math.abs(axis.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const u = new THREE.Vector3().crossVectors(axis, helper).normalize();
  return [u, new THREE.Vector3().crossVectors(axis, u).normalize()];
}

/** Points of a helix from `from` to `to`, radius R, `turns` turns, starting `phase` radians round. */
export function helix(from: THREE.Vector3, to: THREE.Vector3, R: number, turns: number, phase = 0): THREE.Vector3[] {
  const axis = to.clone().sub(from);
  const [u, v] = across(axis.clone().normalize());
  const steps = Math.round(clamp(turns * 32, 16, 1600));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const a = phase + t * turns * TAU;
    return from.clone().addScaledVector(axis, t).addScaledVector(u, R * Math.cos(a)).addScaledVector(v, R * Math.sin(a));
  });
}

/**
 * A coil from `from` to `to` as one mesh: one strand, or two half a turn apart with `rungs` bars per turn between
 * them (DNA's base pairs), each bar a little thinner than the strands.
 */
export function coil(from: THREE.Vector3, to: THREE.Vector3, R: number, turns: number, r: number, strands = 1, rungs = 0): THREE.BufferGeometry {
  const first = helix(from, to, R, turns);
  const parts = [tubeAlong(pathThrough(first), r)];
  if (strands < 2) return parts[0];
  const second = helix(from, to, R, turns, Math.PI);
  parts.push(tubeAlong(pathThrough(second), r));
  const count = Math.round(clamp(turns * rungs, 0, 400));
  for (let k = 1; k < count; k++) {
    const i = Math.round((k / count) * (first.length - 1));
    parts.push(tubeAlong(new THREE.LineCurve3(first[i], second[i]), r * 0.55));
  }
  return mergeGeometries(parts) ?? parts[0];
}

/** Points of a spiral round `axis` (through the origin): radius R0 out to R1 in `turns`, rising `rise` along it. */
export function spiral(axis: 'x' | 'y' | 'z', R0: number, R1: number, turns: number, rise = 0): THREE.Vector3[] {
  const along = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) }[axis];
  const [u, v] = across(along);
  const steps = Math.round(clamp(turns * 48, 24, 1200));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const a = t * turns * TAU;
    const R = R0 + (R1 - R0) * t;
    return new THREE.Vector3().addScaledVector(u, R * Math.cos(a)).addScaledVector(v, R * Math.sin(a)).addScaledVector(along, rise * t);
  });
}

/** Points of a path packed back and forth in a w by h patch of `plane` round the origin, `rows` runs (y up in it). */
export function meander(w: number, h: number, rows: number, plane: 'xy' | 'xz' | 'yz' = 'xy'): THREE.Vector3[] {
  const flat = meander2d([-w / 2, -h / 2, w, h], rows, 0.35);
  return flat.map(([a, b]) => (plane === 'xy' ? new THREE.Vector3(a, -b, 0) : plane === 'xz' ? new THREE.Vector3(a, 0, b) : new THREE.Vector3(0, -b, a)));
}

/** Points of the path x = f(t), y = g(t), z = h(t), t from t0 to t1; null when a formula is not allowed. */
export function formula(fx: string, fy: string, fz: string, t0 = 0, t1 = TAU): THREE.Vector3[] | null {
  const [x, y, z] = [compileFormula(fx, 't'), compileFormula(fy, 't'), compileFormula(fz, 't')];
  if (!x || !y || !z) return null;
  const points = Array.from({ length: 401 }, (_, i) => {
    const t = t0 + ((t1 - t0) * i) / 400;
    return new THREE.Vector3(x(t), y(t), z(t));
  });
  return points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)) ? points : null;
}
