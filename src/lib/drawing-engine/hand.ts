/**
 * Hand-drawn outlines: shapes traced the way a person draws them, with a
 * gently uneven line and an end that runs a little past the start. The
 * unevenness is seeded from a stable key (the object id), so a drawing looks
 * the same every time it is shown. Used for illustrative shapes only; plots,
 * geometry and chemistry stay exact.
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
