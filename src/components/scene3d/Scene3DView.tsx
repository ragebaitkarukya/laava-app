/**
 * Live 3D: the view. A three.js scene the model's lines are built into as they arrive (SceneBuilder), lit like a
 * studio (soft light from above, reflections from a room, a soft shadow on the floor), framed by the camera as the
 * model grows and turning slowly like a turntable until the user takes it: drag to spin, scroll to zoom. Labels are
 * the SlipPad's handwriting on its paper, set out from the model like a textbook's callouts with a thin line to their
 * part, kept from covering one another, and following the part as it turns. Quality drops by itself on a slow PC
 * (fewer pixels, then no shadows) and comes back when there is room.
 */

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SceneBuilder } from '../../lib/scene3d/build';
import type { SceneLine } from '../../lib/scene3d/protocol';
import { JOB_COLOURS } from '../agents/useAgents';

export interface Scene3DViewProps {
  /** Append-only: every line so far. A different first line starts a new scene. */
  lines: readonly SceneLine[];
  /** Whether it is on screen (it stops drawing when not). */
  active?: boolean;
  /** Each caption as the model writes it. */
  onCaption?: (text: string) => void;
}

const VIEWS: Record<string, [number, number, number]> = {
  iso: [1, 0.5, 1.25],
  front: [0, 0.12, 1],
  back: [0, 0.12, -1],
  side: [1, 0.12, 0],
  top: [0.001, 1, 0.001],
  below: [0.001, -1, 0.001],
};
const FADE_MS = 380;
/** The turntable: radians a second while nobody has the model. */
const TURN_SPEED = 0.12;
/** How much of the picture the model may fill (the rest is room for its labels). */
const FILL = 0.9;
/** How far a label stands out from its part, in pixels. */
const CALLOUT = 44;
/** The least room between two labels, in pixels (owner, 2026-11-15: the labels were cluttered). */
const LABEL_GAP = 10;

/**
 * Puts each label where it wants to be (x, y: its centre) unless that covers one already put: then it slides down
 * past the ones in its way, or up if that runs off the bottom. Top to bottom, one way only (pushed both ways, a label
 * bounced between two neighbours and stayed on one, 2026-11-14). Labels with `vis` false are left out.
 */
export function spreadLabels(wanted: { x: number; y: number; vis: boolean; chip: { w: number; h: number } }[], w: number, h: number, gap: number): void {
  wanted.sort((a, b) => a.y - b.y);
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  for (const want of wanted) {
    if (!want.vis) continue;
    const { w: cw, h: ch } = want.chip;
    want.x = Math.min(w - cw / 2 - 6, Math.max(cw / 2 + 6, want.x));
    // Half a pixel short of touching: a label slid to just clear one lay 35.99999 px from it, still "covering" it by
    // rounding, and kept being slid onto the same place until five labels lay on one another (2026-11-15).
    const covers = (y: number) => placed.find((p) => Math.abs(p.x - want.x) < (p.w + cw) / 2 + gap - 0.5 && Math.abs(p.y - y) < (p.h + ch) / 2 + gap - 0.5);
    const slide = (from: number, way: 1 | -1) => {
      let y = from;
      for (let hit = covers(y), n = 0; hit && n <= placed.length; hit = covers(y), n++) y = hit.y + way * ((hit.h + ch) / 2 + gap);
      return y;
    };
    const start = Math.min(h - ch / 2 - 6, Math.max(ch / 2 + 6, want.y));
    want.y = slide(start, 1);
    if (want.y + ch / 2 > h - 6) want.y = Math.max(ch / 2 + 6, slide(start, -1));
    placed.push({ x: want.x, y: want.y, w: cw, h: ch });
  }
}

interface Chip {
  el: HTMLDivElement;
  w: number;
  h: number;
  x: number;
  y: number;
}

export function Scene3DView({ lines, active = true, onCaption }: Scene3DViewProps) {
  const host = useRef<HTMLDivElement>(null);
  const labelLayer = useRef<HTMLDivElement>(null);
  const lineLayer = useRef<SVGSVGElement>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const captionRef = useRef(onCaption);
  captionRef.current = onCaption;
  const linesRef = useRef(lines);
  linesRef.current = lines;

  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    // Parts cut open for a cutaway ("cut") are clipped by a plane of their own.
    renderer.localClippingEnabled = true;
    const bestRatio = Math.min(window.devicePixelRatio, 2);
    renderer.setPixelRatio(bestRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.prepend(renderer.domElement);
    renderer.domElement.style.display = 'block';

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    scene.environment = pmrem.fromScene(room, 0.04).texture;
    scene.environmentIntensity = 0.7;
    room.dispose();

    const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 5000);
    camera.position.set(6, 4, 8);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    let userTook = false;
    controls.addEventListener('start', () => {
      userTook = true;
    });

    // Light: a soft sky, a warm key from above with soft shadows, a cool rim from behind.
    scene.add(new THREE.HemisphereLight('#ffffff', '#d9cfc0', 0.55));
    const key = new THREE.DirectionalLight('#fff6ea', 2.4);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.radius = 4;
    key.shadow.bias = -0.0004;
    scene.add(key, key.target);
    const rim = new THREE.DirectionalLight('#dbe8ff', 0.9);
    scene.add(rim);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.16 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    let builder = new SceneBuilder();
    scene.add(builder.root);
    let first: SceneLine | undefined;
    let read = 0;

    // The model's size and place, refreshed as it grows.
    const box = new THREE.Box3();
    const centre = new THREE.Vector3();
    const extent = new THREE.Vector3();
    let radius = 1;
    const reframe = () => {
      box.makeEmpty();
      builder.root.updateMatrixWorld(true);
      builder.root.traverse((o) => {
        if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh)) box.expandByObject(o);
      });
      if (box.isEmpty()) return;
      box.getCenter(centre);
      box.getSize(extent);
      // No floor a real subject goes under: a 0.05 floor framed a 60-micrometre plant cell a thousand times too small to see (2026-11-16).
      radius = Math.max(extent.length() / 2, 1e-7);
      floor.position.set(centre.x, box.min.y - radius * 0.002, centre.z);
      floor.scale.setScalar(radius * 8);
      key.position.copy(centre).add(new THREE.Vector3(radius * 1.6, radius * 3, radius * 1.4));
      key.target.position.copy(centre);
      const cam = key.shadow.camera as THREE.OrthographicCamera;
      cam.left = cam.bottom = -radius * 2;
      cam.right = cam.top = radius * 2;
      cam.near = radius * 0.1;
      cam.far = radius * 10;
      cam.updateProjectionMatrix();
      rim.position.copy(centre).add(new THREE.Vector3(-radius * 2, radius, -radius * 2.5));
      camera.near = radius / 200;
      camera.far = radius * 200;
      camera.updateProjectionMatrix();
    };

    // How far back the camera must stand, looking along `dir`, for every corner of the model to be in the picture.
    const up = new THREE.Vector3(0, 1, 0);
    const corner = new THREE.Vector3();
    const right = new THREE.Vector3();
    const camUp = new THREE.Vector3();
    const fitDistance = (dir: THREE.Vector3) => {
      const tanV = Math.tan((camera.fov * Math.PI) / 360) * FILL;
      const tanH = tanV * camera.aspect;
      right.crossVectors(up, dir);
      if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
      right.normalize();
      camUp.crossVectors(dir, right).normalize();
      let need = radius * 0.5;
      for (let i = 0; i < 8; i++) {
        corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(centre);
        const toward = corner.dot(dir);
        need = Math.max(need, toward + Math.abs(corner.dot(right)) / tanH, toward + Math.abs(corner.dot(camUp)) / tanV);
      }
      return need;
    };
    // Where the camera wants to be: the model's chosen view, turned `angle` radians round it, at the distance that fits.
    let turned = 0;
    const wantedCamera = (angle = turned) => {
      const view = builder.view;
      if (view?.pos) return new THREE.Vector3(...view.pos);
      const dir = new THREE.Vector3(...VIEWS[view?.view ?? 'iso']).normalize().applyAxisAngle(up, angle);
      return centre.clone().addScaledVector(dir, fitDistance(dir));
    };

    // New lines: built, and their parts fade in (a material shared by several parts fades once).
    const fading = new Map<THREE.Material, { born: number; opacity: number; transparent: boolean }>();
    const ingest = (now: number) => {
      const all = linesRef.current;
      if (all[0] !== first) {
        // A different scene: start again with a builder of its own.
        if (read > 0) {
          scene.remove(builder.root);
          builder.dispose();
          builder = new SceneBuilder();
          scene.add(builder.root);
          fading.clear();
          userTook = false;
          turned = 0;
        }
        first = all[0];
        read = 0;
      }
      if (read >= all.length) return;
      for (let i = read; i < all.length; i++) {
        const before = builder.captions.length;
        builder.add(all[i]);
        if (builder.captions.length > before) captionRef.current?.(builder.captions[builder.captions.length - 1]);
      }
      read = all.length;
      for (const mesh of builder.fresh.splice(0)) {
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          if (fading.has(material)) continue;
          fading.set(material, { born: now, opacity: material.opacity, transparent: material.transparent });
          material.transparent = true;
          material.opacity = 0;
        }
      }
      reframe();
    };

    // Labels: paper chips set out from the model, each with a thin line back to its part.
    const chips = new Map<object, Chip>();
    // A chip measured before the handwriting font arrived is narrower than it is drawn: measure again once it has.
    const remeasure = () => chips.forEach((chip) => (chip.w = 0));
    document.fonts?.addEventListener('loadingdone', remeasure);
    void document.fonts?.ready.then(remeasure);
    const leaders = new Map<object, SVGLineElement>();
    const dots = new Map<object, SVGCircleElement>();
    const svgNS = 'http://www.w3.org/2000/svg';
    const anchor = new THREE.Vector3();
    const middle = new THREE.Vector3();
    let lastWanted: { text: string; vis: boolean; ax: number; ay: number; x: number; y: number }[] = [];
    const placeLabels = (w: number, h: number) => {
      const layer = labelLayer.current;
      const svg = lineLayer.current;
      if (!layer || !svg) return;
      middle.copy(centre).project(camera);
      const mx = ((middle.x + 1) / 2) * w;
      const my = ((1 - middle.y) / 2) * h;
      const seen = new Set<object>();
      const wanted: { label: object; chip: Chip; ax: number; ay: number; x: number; y: number; vis: boolean }[] = [];
      for (const label of builder.labels) {
        seen.add(label);
        let chip = chips.get(label);
        if (!chip) {
          const div = document.createElement('div');
          div.className = 'laava-3d-label';
          div.textContent = label.text;
          // Each label on a card of its own pastel, in turn: the six the owner chose for jobs (2026-11-15: "give the labels a colour").
          div.style.setProperty('--chip', JOB_COLOURS[chips.size % JOB_COLOURS.length]);
          layer.appendChild(div);
          chip = { el: div, w: 0, h: 0, x: NaN, y: NaN };
          chips.set(label, chip);
          const leader = document.createElementNS(svgNS, 'line');
          const dot = document.createElementNS(svgNS, 'circle');
          dot.setAttribute('r', '2.6');
          dot.style.fill = div.style.getPropertyValue('--chip');
          svg.append(leader, dot);
          leaders.set(label, leader);
          dots.set(label, dot);
        }
        if (!chip.w) {
          chip.w = chip.el.offsetWidth;
          chip.h = chip.el.offsetHeight;
        }
        label.object.updateWorldMatrix(true, false);
        anchor.copy(label.offset).applyMatrix4(label.object.matrixWorld).project(camera);
        const ax = ((anchor.x + 1) / 2) * w;
        const ay = ((1 - anchor.y) / 2) * h;
        // Out from the middle of the model, and a little up: the label stands clear of what it names.
        let ux = ax - mx;
        let uy = ay - my - 18;
        const len = Math.hypot(ux, uy) || 1;
        ux /= len;
        uy /= len;
        const vis = anchor.z < 1 && Math.abs(anchor.x) < 1.15 && Math.abs(anchor.y) < 1.15 && label.object.visible;
        wanted.push({ label, chip, ax, ay, x: ax + ux * (CALLOUT + chip.w / 2), y: ay + uy * (CALLOUT + chip.h / 2), vis });
      }
      // No label on another: each, top to bottom, slides down past any it would cover (one way only: pushed both
      // ways it bounced between two neighbours and stayed on one, 2026-11-14); if that runs off the card, it slides up.
      spreadLabels(wanted, w, h, LABEL_GAP);
      lastWanted = wanted.map((want) => ({ text: want.chip.el.textContent ?? '', vis: want.vis, ax: Math.round(want.ax), ay: Math.round(want.ay), x: Math.round(want.x), y: Math.round(want.y) }));
      for (const want of wanted) {
        const { chip } = want;
        // Eased, so labels glide rather than jump as the model turns.
        if (Number.isNaN(chip.x)) {
          chip.x = want.x;
          chip.y = want.y;
        } else {
          // Quick enough that two labels never cross on the way while the model turns (at 0.25 they did, 2026-11-15).
          chip.x += (want.x - chip.x) * 0.45;
          chip.y += (want.y - chip.y) * 0.45;
        }
        chip.el.style.opacity = want.vis ? '1' : '0';
        chip.el.style.transform = `translate(${chip.x - chip.w / 2}px, ${chip.y - chip.h / 2}px)`;
        // The line runs from the part to the nearest edge of its label.
        const ex = Math.min(chip.x + chip.w / 2, Math.max(chip.x - chip.w / 2, want.ax));
        const ey = Math.min(chip.y + chip.h / 2, Math.max(chip.y - chip.h / 2, want.ay));
        const leader = leaders.get(want.label)!;
        const dot = dots.get(want.label)!;
        leader.setAttribute('x1', want.ax.toFixed(1));
        leader.setAttribute('y1', want.ay.toFixed(1));
        leader.setAttribute('x2', ex.toFixed(1));
        leader.setAttribute('y2', ey.toFixed(1));
        dot.setAttribute('cx', want.ax.toFixed(1));
        dot.setAttribute('cy', want.ay.toFixed(1));
        leader.style.opacity = dot.style.opacity = want.vis ? '1' : '0';
      }
      for (const [label, chip] of chips)
        if (!seen.has(label)) {
          chip.el.remove();
          leaders.get(label)?.remove();
          dots.get(label)?.remove();
          chips.delete(label);
          leaders.delete(label);
          dots.delete(label);
        }
    };

    let frame = 0;
    let last = performance.now();
    const began = last;
    let slow = 0;
    let fast = 0;
    let ratio = bestRatio;
    const resize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = `${w}px`;
      renderer.domElement.style.height = `${h}px`;
      lineLayer.current?.setAttribute('viewBox', `0 0 ${w} ${h}`);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();

    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      if (!activeRef.current || document.hidden) return;
      const dt = now - last;
      last = now;
      ingest(now);
      for (const [material, f] of fading) {
        const k = Math.min(1, (now - f.born) / FADE_MS);
        material.opacity = f.opacity * k;
        if (k >= 1) {
          material.opacity = f.opacity;
          material.transparent = f.transparent;
          fading.delete(material);
        }
      }
      builder.tick((now - began) / 1000);
      if (!userTook && !box.isEmpty()) {
        turned += (Math.min(dt, 100) / 1000) * TURN_SPEED;
        camera.position.lerp(wantedCamera(), 0.08);
        controls.target.lerp(centre, 0.1);
      }
      controls.update();
      renderer.render(scene, camera);
      placeLabels(el.clientWidth, el.clientHeight);
      // Quality follows the PC: a run of slow frames gives up pixels, then shadows; a run of fast ones takes them back.
      if (dt > 28) slow++;
      else if (dt < 14) fast++;
      if (slow > 30) {
        slow = fast = 0;
        if (ratio > 1) ratio = Math.max(1, ratio - 0.5);
        else if (renderer.shadowMap.enabled) renderer.shadowMap.enabled = false;
        else ratio = Math.max(0.6, ratio - 0.2);
        renderer.setPixelRatio(ratio);
        resize();
      } else if (fast > 240) {
        slow = fast = 0;
        if (!renderer.shadowMap.enabled) renderer.shadowMap.enabled = true;
        else if (ratio < bestRatio) ratio = Math.min(bestRatio, ratio + 0.5);
        renderer.setPixelRatio(ratio);
        resize();
      }
    };
    frame = requestAnimationFrame(loop);

    // For tests and pictures (tests/desktop/shoot_3d_preview.mjs).
    (window as unknown as { __scene3d?: unknown }).__scene3d = {
      get builder() {
        return builder;
      },
      camera,
      renderer,
      box,
      centre,
      wanted: () => lastWanted,
      chips: () => [...chips.values()].map((c) => ({ text: c.el.textContent, w: c.w, h: c.h, x: Math.round(c.x), y: Math.round(c.y) })),
      /** The camera framed as it would be, turned `angle` radians round the model, and held there. */
      turnTo: (angle: number) => {
        userTook = true;
        camera.position.copy(wantedCamera(angle));
        controls.target.copy(centre);
        controls.update();
      },
    };

    return () => {
      cancelAnimationFrame(frame);
      document.fonts?.removeEventListener('loadingdone', remeasure);
      observer.disconnect();
      controls.dispose();
      builder.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      for (const chip of chips.values()) chip.el.remove();
      for (const leader of leaders.values()) leader.remove();
      for (const dot of dots.values()) dot.remove();
    };
  }, []);

  return (
    <div ref={host} className="laava-3d-view relative h-full w-full overflow-hidden">
      <svg ref={lineLayer} className="laava-3d-leaders pointer-events-none absolute inset-0 h-full w-full" aria-hidden />
      <div ref={labelLayer} className="pointer-events-none absolute inset-0" aria-hidden />
    </div>
  );
}
