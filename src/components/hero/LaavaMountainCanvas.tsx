"use client"

import { useEffect, useRef } from 'react';
import {
  rdfHex,
  rdfPack,
  RDF_BAYER,
  rdfDither,
  rdfHash,
  rdfNoise,
  rdfFbm,
  rdfSmooth,
  rdfEase,
  rdfElevation,
} from '../ui/ridgeline-dither-footer';

export interface LaavaMountainCanvasProps {
  /** Paper background color (dissolves into this at the top) */
  paper?: string;
  /** Palette tones from mist/paper (0) to deepest ridge (last). */
  tones?: string[];
  seed?: number;
  ridges?: number;
  pixel?: number;
  mist?: number;
  drift?: number;
  radius?: number;
  interactive?: boolean;
  altimeter?: boolean;
  className?: string;
}

// Monochrome Web Palette: White (we use in web) + 2 shades of black (one light black, one deep black)
const DEFAULT_LAAVA_TONES = [
  '#ffffff',
  '#363636',
  '#111111',
];

export function LaavaMountainCanvas({
  paper = '#ffffff',
  tones = DEFAULT_LAAVA_TONES,
  seed = 42,
  ridges = 6,
  pixel = 2,
  mist = 0.78,
  drift = 0.95,
  radius = 140,
  interactive = true,
  altimeter = true,
  className = '',
}: LaavaMountainCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const altRef = useRef<HTMLDivElement>(null);
  const altTextRef = useRef<HTMLSpanElement>(null);
  const revealAt = useRef<number | null>(null);

  const layers = Math.max(2, Math.min(9, Math.round(ridges)));
  const opts = useRef({ mist, drift, radius, interactive, altimeter });
  opts.current = { mist, drift, radius, interactive, altimeter };

  const key = [seed, layers, pixel, tones.join(','), paper].join('|');

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const pal = new Uint32Array(tones.map((t) => rdfPack(rdfHex(t) || [128, 128, 128])));
    const nTones = pal.length;

    let p = 2;
    let cols = 1;
    let rows = 1;
    let margin = 2;
    let img: ImageData | null = null;
    let buf = new Uint32Array(0);
    let tops: Float32Array[] = [];
    let pools: Float32Array[] = [];
    let colTop = new Float32Array(0);
    let colSlope = new Float32Array(0);
    let colPool = new Float32Array(0);
    let fog = new Float32Array(0);
    let fw = 1;
    let fh = 1;
    let ceil = 0;
    let fadeTo = 1;

    let raf = 0;
    let visible = true;
    let awake = true;
    let lastDraw = 0;
    let lastTick = performance.now();
    let tx = 0;
    let ty = 0;
    let ex = 0;
    let ey = 0;
    let inside = false;
    let clear = 0;
    let pt = 0;
    let pe = 0;
    let windV = 0;
    let windX = 0;
    let altShown = false;
    let altLabel = '';

    revealAt.current = performance.now();

    const layout = () => {
      const rect = container.getBoundingClientRect();
      p = Math.max(1, Math.round(pixel));
      cols = Math.max(8, Math.ceil(rect.width / p));
      rows = Math.max(8, Math.ceil(rect.height / p));
      canvas.width = cols;
      canvas.height = rows;
      canvas.style.width = cols * p + 'px';
      canvas.style.height = rows * p + 'px';
      img = ctx.createImageData(cols, rows);
      buf = new Uint32Array(img.data.buffer);
      margin = Math.ceil(cols * 0.045) + 3;
      ceil = Math.max(rows * 0.08, 12 / p);
      fadeTo = Math.max(rows * 0.22, 22 / p);
      tops = [];
      pools = [];
      const isPortrait = cols < rows;
      const baseOffset = isPortrait ? 0.32 : 0.26;
      for (let i = 0; i < layers; i++) {
        const k = layers > 1 ? i / (layers - 1) : 1;
        const n = cols + margin * 2;
        const t = new Float32Array(n);
        const base = rows * (baseOffset + 0.64 * Math.pow(k, 1.35));
        const amp = rows * (0.32 + 0.30 * k);
        const freq = (isPortrait ? 8.5 : 13) - (isPortrait ? 4 : 6.8) * k;
        const flankL = rows * (isPortrait ? 0.28 : 0.38) * k * k * k * (0.55 + 0.6 * rdfHash(i, 11, seed));
        const flankR = rows * (isPortrait ? 0.28 : 0.38) * k * k * k * (0.55 + 0.6 * rdfHash(i, 13, seed));
        const tilt = (rdfHash(i, 7, seed) - 0.5) * rows * 0.22 * (0.4 + k);
        const s = (seed | 0) * 13 + i * 101;
        for (let x = 0; x < n; x++) {
          const u = (x - margin) / cols;
          const peak1 = 1 - Math.abs(rdfNoise(u * freq + i * 3.7, 0.5, s) * 2 - 1);
          const peak2 = 1 - Math.abs(rdfNoise(u * freq * 2.2, 3.5, s + 1) * 2 - 1);
          const crag = 1 - Math.abs(rdfNoise(u * freq * 4.6, 7.1, s + 3) * 2 - 1);
          const f = rdfFbm(u * freq * 3.2, 9.5, s + 2, 3);
          const h = Math.pow(peak1, 1.7) * 0.56 + Math.pow(peak2, 1.4) * 0.26 + crag * 0.10 + f * 0.08;
          const e = Math.min(1.2, Math.abs(u * 2 - 1));
          const y = base - h * amp + tilt * (u - 0.5) * 2 - (u < 0.5 ? flankL : flankR) * e * e * Math.sqrt(e);
          t[x] = y < ceil ? ceil - (ceil - y) * 0.2 : y;
        }
        const pool = new Float32Array(t.length);
        for (let x = 0; x < t.length; x++) {
          pool[x] = 0.45 + 1.1 * rdfFbm(((x - margin) / cols) * 4, i * 5.3, seed + 9, 2);
        }
        tops.push(t);
        pools.push(pool);
      }
      colTop = new Float32Array(layers * cols);
      colSlope = new Float32Array(layers * cols);
      colPool = new Float32Array(layers * cols);
      fw = (cols >> 1) + 2;
      fh = (rows >> 1) + 2;
      fog = new Float32Array(fw * fh);
      awake = true;
    };

    const draw = (now: number) => {
      if (!img) return;
      const o = opts.current;
      const dt = Math.min(64, now - lastTick);
      lastTick = now;
      const live = o.interactive && !reduced;
      const age = revealAt.current === null ? -1 : now - revealAt.current;

      const ease = 1 - Math.pow(0.82, dt / 16.7);
      const slow = 1 - Math.pow(0.93, dt / 16.7);
      ex += (tx - ex) * ease;
      ey += (ty - ey) * ease;
      clear += ((inside && o.interactive ? 1 : 0) - clear) * slow;
      pe += ((live ? pt : 0) - pe) * slow;
      windV *= Math.pow(0.965, dt / 16.7);
      windX += (windV * dt) / 1000;
      const fogT = (reduced ? 0 : (now / 1000) * 0.045 * Math.max(0, o.drift)) + windX;

      const sx = 9 / cols;
      const sy = 4.4 / rows;
      for (let gy = 0; gy < fh; gy++) {
        const ny = gy * sy;
        for (let gx = 0; gx < fw; gx++) {
          const nx = gx * sx + fogT;
          const warp = rdfNoise(nx * 0.45 - fogT * 0.6, ny * 0.8, 77) * 0.6;
          const v = rdfFbm(nx + warp, ny + warp * 0.4, 31, 3);
          fog[gy * fw + gx] = rdfSmooth(0.3, 0.74, v);
        }
      }

      const rev = new Float32Array(layers);
      const k = new Float32Array(layers);
      const toneBase = new Float32Array(layers);
      const fogDepth = new Float32Array(layers);
      for (let i = 0; i < layers; i++) {
        k[i] = i / (layers - 1);
        rev[i] = age < 0 ? 0 : rdfEase((age - 300 - i * 160) / 1200);
        toneBase[i] = 0.16 + 0.76 * Math.pow(k[i], 1.6);
        fogDepth[i] = rows * (0.08 + 0.42 * k[i]);
        const rise = (1 - rev[i]) * rows * 0.08;
        const shift = Math.round(pe * (0.25 + k[i]) * 0.75 * (margin - 3));
        const t = tops[i];
        const last = t.length - 1;
        for (let x = 0; x < cols; x++) {
          const at = x + margin + shift;
          colTop[i * cols + x] = t[at] + rise;
          colSlope[i * cols + x] = t[Math.min(last, at + 2)] - t[Math.max(0, at - 2)];
          colPool[i * cols + x] = fogDepth[i] * pools[i][at];
        }
      }
      const lift = age < 0 ? 1 : 1 - rdfEase((age - 800) / 1600);
      const mistK = Math.max(0, Math.min(1, o.mist));
      const r = Math.max(1, o.radius / p);
      const r2 = r * r;

      for (let y = 0; y < rows; y++) {
        const fade = rdfSmooth(0, fadeTo, y);
        const frow = (y >> 1) * fw;
        const by = (y & 7) * 8;
        const dyc = (y - ey) * 1.5;
        for (let x = 0; x < cols; x++) {
          let L = -1;
          for (let i = layers - 1; i >= 0; i--) {
            if (y >= colTop[i * cols + x]) {
              L = i;
              break;
            }
          }
          let tone = 0;
          let mk = 0.3;
          if (L >= 0) {
            const kk = k[L];
            const d = y - colTop[L * cols + x];
            const depth = colPool[L * cols + x];
            const crest = 1 - rdfSmooth(0, depth, d) * (0.88 - 0.45 * kk);
            tone = toneBase[L] * crest;
            const sl = colSlope[L * cols + x] * 0.06;
            tone += (sl < -0.2 ? -0.2 : sl > 0.2 ? 0.2 : sl) * (1 - rdfSmooth(0, depth * 0.5, d));
            tone += (rdfHash(x + Math.round(colTop[L * cols + x] * 7), d | 0, L) - 0.5) * 0.07 * kk;
            tone *= rev[L];
            mk = 0.95 - 0.5 * kk;
          } else {
            tone = 0.05 * rdfSmooth(rows * 0.15, rows * 0.6, y);
          }

          let m = fog[frow + (x >> 1)] * mistK * mk;
          if (clear > 0.01) {
            const dx = x - ex;
            const q = (dx * dx + dyc * dyc) / r2;
            if (q < 4) {
              const c = clear * Math.exp(-q);
              m *= 1 - c * 0.92;
              if (L >= 0) tone += c * 0.16 * rev[L];
            }
          }
          if (tone > 0.93) tone = 0.93;
          m += lift * 0.55;
          if (m > 1) m = 1;
          tone = (tone * (1 - m) + 0.09 * m * (1 - lift)) * fade;

          buf[y * cols + x] = pal[rdfDither(tone, nTones, RDF_BAYER[by + (x & 7)])];
        }
      }
      ctx.putImageData(img, 0, 0);

      // Altimeter readout on hover
      const alt = altRef.current;
      const label = altTextRef.current;
      let show = false;
      if (alt && label && o.altimeter && inside && age > 1400) {
        const x = Math.max(0, Math.min(cols - 1, Math.round(ex)));
        for (let i = layers - 1; i >= 0; i--) {
          const crest = colTop[i * cols + x];
          if (ey >= crest - 14) {
            show = true;
            alt.style.transform = `translate(${(x * p).toFixed(1)}px,${(crest * p).toFixed(1)}px)`;
            const text = rdfElevation(crest, rows, i, layers).toLocaleString('en-US') + ' m';
            if (text !== altLabel) {
              altLabel = text;
              label.textContent = text;
            }
            break;
          }
        }
      }
      if (alt && show !== altShown) {
        altShown = show;
        alt.style.opacity = show ? '1' : '0';
      }

      const settling =
        Math.abs(tx - ex) + Math.abs(ty - ey) > 0.05 ||
        Math.abs((inside && o.interactive ? 1 : 0) - clear) > 0.005 ||
        Math.abs((live ? pt : 0) - pe) > 0.001 ||
        Math.abs(windV) > 0.002;
      awake = (age >= 0 && age < 3400) || age < 0 || settling || (!reduced && o.drift > 0);
    };

    const busy = () => {
      const age = revealAt.current === null ? -1 : performance.now() - revealAt.current;
      return (age >= 0 && age < 3400) || inside || Math.abs(windV) > 0.002 || Math.abs(pt - pe) > 0.001;
    };

    const loop = (now: number) => {
      raf = 0;
      if (!visible) return;
      if (revealAt.current === null) {
        raf = requestAnimationFrame(loop);
        return;
      }
      if (busy() || now - lastDraw > 32) {
        draw(now);
        lastDraw = now;
      }
      if (awake) raf = requestAnimationFrame(loop);
    };

    const wake = () => {
      awake = true;
      if (!raf && visible) raf = requestAnimationFrame(loop);
    };

    const onMove = (e: PointerEvent) => {
      const o = opts.current;
      if (!o.interactive && !o.altimeter) return;
      const b = container.getBoundingClientRect();
      pt = b.width > 0 ? ((e.clientX - b.left) / b.width) * 2 - 1 : 0;
      const lx = (e.clientX - b.left) / p;
      const ly = (e.clientY - b.top) / p;
      const was = inside;
      inside = lx >= 0 && ly >= -25 && lx < cols && ly < rows;
      tx = lx;
      ty = Math.max(0, ly);
      if (inside && !was) {
        ex = tx;
        ey = ty;
      }
      wake();
    };

    const onLeave = () => {
      pt = 0;
      inside = false;
      wake();
    };

    const onDown = (e: PointerEvent) => {
      if (!opts.current.interactive || reduced || !inside) return;
      if ((e.target as HTMLElement).closest('a,button,input')) return;
      windV += tx < cols / 2 ? 1.4 : -1.4;
      wake();
    };

    layout();
    draw(performance.now());
    wake();

    container.addEventListener('pointermove', onMove);
    container.addEventListener('pointerleave', onLeave);
    container.addEventListener('pointerdown', onDown);

    const ro = new ResizeObserver(() => {
      layout();
      draw(performance.now());
      wake();
    });
    ro.observe(container);

    const io = new IntersectionObserver((entries) => {
      visible = entries[0] ? entries[0].isIntersecting : true;
      if (visible) {
        lastTick = performance.now();
        wake();
      }
    });
    io.observe(container);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      container.removeEventListener('pointermove', onMove);
      container.removeEventListener('pointerleave', onLeave);
      container.removeEventListener('pointerdown', onDown);
    };
  }, [key]);

  return (
    <div
      ref={containerRef}
      className={`select-none overflow-visible ${className || 'absolute bottom-0 left-0 w-full h-[40vh]'}`}
      style={{ backgroundColor: paper }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute left-0 bottom-0 block pointer-events-none"
        style={{
          imageRendering: 'pixelated',
        }}
      />
      <div
        ref={altRef}
        className="absolute left-0 top-0 z-30 pointer-events-none opacity-0 transition-opacity duration-300 font-mono text-[10px] tracking-wider text-white"
        style={{ willChange: 'transform, opacity' }}
      >
        <span
          ref={altTextRef}
          className="absolute left-0 bottom-6 -translate-x-1/2 whitespace-nowrap px-2 py-0.5 rounded bg-black/90 text-white border border-white/20 shadow-md backdrop-blur-sm"
        />
        <b className="absolute left-0 bottom-1 w-[1px] h-4 bg-white/80 -translate-x-1/2" />
        <i className="absolute -left-1 -top-1 w-2 h-2 rounded-full bg-black ring-1.5 ring-white" />
      </div>
    </div>
  );
}

export default LaavaMountainCanvas;
