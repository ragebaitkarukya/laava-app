/**
 * Hand-drawn outlines: shapes traced the way a person draws them, with a
 * gently uneven line and an end that runs a little past the start. The
 * unevenness is seeded from a stable key (the object id), so a drawing looks
 * the same every time it is shown.
 *
 * Straight strokes (sides, arrows, bonds, axes) keep their exact end points
 * and stray from the true line by about a pixel in between, so figures read
 * as drawn by hand while lengths, angles and positions stay accurate. Data
 * curves (plotted functions) are never altered.
 */

export type HandPt = [number, number];

/** Small deterministic PRNG (mulberry32) seeded from a string. */
export function seeded(key: string): () => number {
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth wobble along a path: a sum of two slow sine waves of random phase. */
function wobble(rnd: () => number, amplitude: number) {
  const [p1, p2, f1, f2] = [rnd() * Math.PI * 2, rnd() * Math.PI * 2, 0.018 + rnd() * 0.01, 0.045 + rnd() * 0.02];
  return (s: number) => amplitude * (Math.sin(s * f1 + p1) + 0.5 * Math.sin(s * f2 + p2));
}

/**
 * A rounded rectangle traced by hand: points every few px along the
 * perimeter, nudged along the normal by a smooth wobble, finishing slightly
 * past the starting point and drifting inward like a pen lifting off.
 */
export function handRoundedRect(x: number, y: number, w: number, h: number, r: number, key: string, amplitude = 0.8): HandPt[] {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  const rnd = seeded(key);
  const off = wobble(rnd, amplitude);
  // Perimeter as a list of (point, outward normal), clockwise from the top edge after the top-left corner.
  const samples: { p: HandPt; n: HandPt }[] = [];
  const line = (x0: number, y0: number, x1: number, y1: number, n: HandPt) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(len / 6));
    for (let i = 0; i < steps; i++) samples.push({ p: [x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps], n });
  };
  const arc = (cx: number, cy: number, a0: number) => {
    const steps = Math.max(2, Math.ceil((r * Math.PI) / 2 / 5));
    for (let i = 0; i < steps; i++) {
      const a = a0 + ((Math.PI / 2) * i) / steps;
      samples.push({ p: [cx + r * Math.cos(a), cy + r * Math.sin(a)], n: [Math.cos(a), Math.sin(a)] });
    }
  };
  line(x + r, y, x + w - r, y, [0, -1]);
  arc(x + w - r, y + r, -Math.PI / 2);
  line(x + w, y + r, x + w, y + h - r, [1, 0]);
  arc(x + w - r, y + h - r, 0);
  line(x + w - r, y + h, x + r, y + h, [0, 1]);
  arc(x + r, y + h - r, Math.PI / 2);
  line(x, y + h - r, x, y + r, [-1, 0]);
  arc(x + r, y + r, Math.PI);

  const pts: HandPt[] = [];
  let s = 0;
  samples.forEach(({ p, n }, i) => {
    if (i > 0) s += Math.hypot(p[0] - samples[i - 1].p[0], p[1] - samples[i - 1].p[1]);
    const d = off(s);
    pts.push([p[0] + n[0] * d, p[1] + n[1] * d]);
  });
  // Close, then overshoot along the top edge, drifting slightly inward.
  const overshoot = Math.min(14, (w - 2 * r) * 0.4);
  const steps = 3;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push([x + r + overshoot * t, y + off(s + overshoot * t) * -1 + 1.2 * t]);
  }
  return pts;
}

/** A closed loop around an ellipse, uneven by `amplitude` (fraction of radius), overshooting where it closes. */
export function handEllipse(cx: number, cy: number, rx: number, ry: number, key: string, amplitude = 0.025, overshoot = true): HandPt[] {
  const rnd = seeded(key);
  const [p1, p2, f2] = [rnd() * Math.PI * 2, rnd() * Math.PI * 2, 2 + Math.floor(rnd() * 2)];
  const start = rnd() * Math.PI * 2;
  const sweep = Math.PI * 2 + (overshoot ? 0.18 : 0);
  const n = Math.max(24, Math.min(96, Math.round((rx + ry) / 3)));
  const pts: HandPt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = start + (sweep * i) / n;
    const k = 1 + amplitude * Math.sin(a + p1) + amplitude * 0.6 * Math.sin(a * f2 + p2);
    const drift = overshoot && a > start + Math.PI * 2 ? 1 - (a - start - Math.PI * 2) * 0.12 : 1;
    pts.push([cx + rx * k * drift * Math.cos(a), cy + ry * k * drift * Math.sin(a)]);
  }
  return pts;
}

export const toPathD = (pts: HandPt[]) => pts.map((p, i) => `${i ? 'L' : 'M'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');

/** Strokes shorter than this are left straight (tick marks, arrow stubs, short bonds' double lines). */
const MIN_HAND_SEGMENT = 18;

/**
 * A polyline traced by hand: every vertex stays exactly where it is; between
 * vertices the line bows very slightly and wavers by about a pixel. A closed
 * figure runs a little past its starting corner, as a pen does.
 */
export function handPolyline(pts: HandPt[], key: string, closed = false): HandPt[] {
  if (pts.length < 2) return pts;
  const rnd = seeded(key);
  const ring = closed ? [...pts, pts[0]] : pts;
  const out: HandPt[] = [ring[0]];
  for (let i = 0; i < ring.length - 1; i++) {
    const [a, b] = [ring[i], ring[i + 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len >= MIN_HAND_SEGMENT) {
      const n: HandPt = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
      const waver = wobble(rnd, Math.min(0.9, 0.25 + len * 0.003));
      const bow = (rnd() - 0.5) * Math.min(2.2, len * 0.011);
      const steps = Math.ceil(len / 9);
      for (let j = 1; j < steps; j++) {
        const t = j / steps;
        // Both fade to nothing at the vertices, so corners and arrow tips are exact.
        const d = bow * Math.sin(Math.PI * t) + waver(t * len) * Math.min(1, Math.sin(Math.PI * t) * 3);
        out.push([a[0] + (b[0] - a[0]) * t + n[0] * d, a[1] + (b[1] - a[1]) * t + n[1] * d]);
      }
    }
    out.push(b);
  }
  if (closed) {
    const [a, b] = [pts[0], pts[1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len >= MIN_HAND_SEGMENT) {
      const over = Math.min(9, len * 0.2);
      const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
      const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      let n: HandPt = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
      if ((cx - a[0]) * n[0] + (cy - a[1]) * n[1] < 0) n = [-n[0], -n[1]];
      for (const t of [0.5, 1]) out.push([a[0] + ((b[0] - a[0]) / len) * over * t + n[0] * 1.1 * t, a[1] + ((b[1] - a[1]) / len) * over * t + n[1] * 1.1 * t]);
    }
  }
  return out;
}

/**
 * The hand-drawn version of a path made only of straight strokes (absolute
 * M and L commands), or null for any other path, which is drawn as given.
 */
export function handPathD(d: string, key: string): string | null {
  if (/[^ML\d\s.,-]/.test(d)) return null;
  const subpaths: HandPt[][] = [];
  for (const m of d.matchAll(/([ML])\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/g)) {
    const p: HandPt = [Number(m[2]), Number(m[3])];
    if (m[1] === 'M' || !subpaths.length) subpaths.push([p]);
    else subpaths[subpaths.length - 1].push(p);
  }
  if (!subpaths.length) return null;
  return subpaths.map((pts, i) => toPathD(handPolyline(pts, `${key}:${i}`))).join(' ');
}
