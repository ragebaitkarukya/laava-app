/**
 * AskLaava's own cursor, for the introduction: a pastel equilateral triangle with rounded corners and softly curved
 * sides (owner, 2026-11-14: not the shape of an ordinary pointer) with a small "Laava" tag, like a teammate's cursor in a
 * shared document, so it is never mistaken for the user's own. It is only drawn: the user's mouse stays theirs, and
 * nothing is clicked by it (what it "does" the tour does directly, in step with it).
 *
 * It is moved from outside (Tour.tsx) through a handle: glide to a point, press (a ring), wave, draw a loop
 * (a trail of pastel specks behind it, as marking a part of the screen with Alt does), show, hide; and it writes
 * on the screen with the same pen as AskLaava's marks (ScreenInk: the SlipPad's blue, its paper rim, its
 * handwriting), the cursor at the tip of the ink, and smudges what it wrote away again, as Vanish does.
 *
 * Writing is timed by requestAnimationFrame and performance.now, so a test that drives the clock drives it too.
 */

import { forwardRef, useImperativeHandle, useRef } from 'react';
import { SLIPPAD_CONFIG } from '../../lib/drawing-engine/config.ts';

export interface InkStrokeSpec {
  /** An SVG path, in page pixels. */
  d: string;
  /** How long the pen takes over it. */
  ms: number;
}

export interface CursorHandle {
  show(x: number, y: number): void;
  hide(): void;
  /** Glides to a point over `ms` and resolves when it is there. */
  move(x: number, y: number, ms?: number): Promise<void>;
  /** A press: the triangle dips and a ring spreads from its tip. */
  press(): void;
  /** A little side-to-side wiggle, to say hello or goodbye. */
  wave(): void;
  /** Moves through the points, leaving a fading trail of specks (marking a part of the screen). */
  trace(points: readonly [number, number][], ms: number): Promise<void>;
  /** Draws strokes in ink, one after another, the cursor at the tip; `group` names them for `erase`. */
  ink(group: string, strokes: readonly InkStrokeSpec[], width?: number): Promise<void>;
  /** Writes words in the handwriting, on a slip of paper, letter by letter, the cursor following the pen. */
  write(group: string, text: string, x: number, y: number, ms: number, anchor?: 'start' | 'middle'): Promise<void>;
  /** Smudges what was drawn as `group` away (a sideways smear, a blur, a fade). */
  erase(group: string): void;
  /** Stops any writing under way and takes all the ink away at once (the tour is over or was stopped). */
  stop(): void;
}

const COLOURS = ['#c9e4de', '#c6def1', '#faedcb', '#f2c6de', '#dbcdf0', '#f7d9c4'];
const PALETTE = SLIPPAD_CONFIG.palette;
const SVG = 'http://www.w3.org/2000/svg';
/** Where the triangle's point is inside its box: that point is "where the cursor is". */
const TIP = 3;
/** The same thin rim of paper as the marks on the screen have, so the ink reads on any wallpaper. */
const RIM = 'drop-shadow(0 0 1.2px rgb(253 251 247 / 0.9))';
const SMUDGE: Keyframe[] = [
  { opacity: 1, filter: 'blur(0px)', transform: 'translate(0px, 0px) skewX(0deg)' },
  { opacity: 0.6, filter: 'blur(1.4px)', transform: 'translate(3px, 0.5px) skewX(-7deg)', offset: 0.4 },
  { opacity: 0, filter: 'blur(3.5px)', transform: 'translate(10px, 1.5px) skewX(-15deg)' },
];
const SMUDGE_MS = 380;
const settle = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
/** Calls `step` with 0..1 on every frame for `ms`, ending with 1; or stops early once `going()` says no. */
const frames = (ms: number, step: (t: number) => void, going: () => boolean) =>
  new Promise<void>((done) => {
    const start = performance.now();
    const tick = () => {
      if (!going()) return done();
      const t = ms <= 0 ? 1 : Math.min(1, (performance.now() - start) / ms);
      step(t);
      if (t < 1) requestAnimationFrame(tick);
      else done();
    };
    requestAnimationFrame(tick);
  });

export const AskLaavaCursor = forwardRef<CursorHandle>(function AskLaavaCursor(_props, ref) {
  const root = useRef<HTMLDivElement>(null);
  const arrow = useRef<HTMLDivElement>(null);
  const trail = useRef<HTMLDivElement>(null);
  const inkLayer = useRef<SVGSVGElement>(null);
  const at = useRef({ x: -100, y: -100 });
  /** Changes when the writing is stopped: whatever was under way before then gives up. */
  const run = useRef(0);

  const place = (x: number, y: number, ms: number) => {
    const el = root.current;
    if (!el) return;
    el.style.transition = ms ? `transform ${ms}ms cubic-bezier(0.45, 0, 0.2, 1), opacity 260ms ease` : 'opacity 260ms ease';
    el.style.transform = `translate(${x}px, ${y}px)`;
    at.current = { x, y };
  };
  /** The cursor with its point exactly at (x, y), at once. */
  const pointAt = (x: number, y: number) => place(x - TIP, y - TIP, 0);

  /** The group `name` for this run of writing: one left by a run that was stopped is emptied first. */
  const groupOf = (name: string, mine: number) => {
    const layer = inkLayer.current!;
    let g = layer.querySelector<SVGGElement>(`g[data-ink="${name}"]`);
    if (!g) {
      g = document.createElementNS(SVG, 'g');
      g.dataset.ink = name;
      g.style.transformBox = 'fill-box';
      g.style.transformOrigin = 'center';
      layer.appendChild(g);
    }
    if (g.dataset.run !== String(mine)) {
      g.replaceChildren();
      g.dataset.run = String(mine);
    }
    return g;
  };

  useImperativeHandle(ref, () => ({
    show(x, y) {
      place(x, y, 0);
      if (root.current) root.current.style.opacity = '1';
    },
    hide() {
      if (root.current) root.current.style.opacity = '0';
    },
    async move(x, y, ms = 700) {
      place(x, y, ms);
      await settle(ms);
    },
    press() {
      arrow.current?.animate([{ transform: 'scale(1)' }, { transform: 'scale(0.82)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
      const ring = document.createElement('span');
      ring.className = 'laava-tour-ring';
      root.current?.appendChild(ring);
      ring.animate([{ transform: 'scale(0.3)', opacity: 0.9 }, { transform: 'scale(1.6)', opacity: 0 }], { duration: 520, easing: 'ease-out' }).onfinish = () => ring.remove();
    },
    wave() {
      arrow.current?.animate(
        [{ transform: 'rotate(0deg)' }, { transform: 'rotate(-16deg)' }, { transform: 'rotate(12deg)' }, { transform: 'rotate(-10deg)' }, { transform: 'rotate(0deg)' }],
        { duration: 900, easing: 'ease-in-out' }
      );
    },
    async trace(points, ms) {
      if (!points.length) return;
      const step = ms / points.length;
      for (const [i, [x, y]] of points.entries()) {
        place(x, y, step);
        const speck = document.createElement('span');
        speck.className = 'laava-tour-speck';
        speck.style.left = `${x}px`;
        speck.style.top = `${y}px`;
        speck.style.background = COLOURS[i % COLOURS.length];
        trail.current?.appendChild(speck);
        speck.animate([{ opacity: 0.95, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(0.4)' }], { duration: 1600, delay: 400, easing: 'ease-in', fill: 'forwards' }).onfinish = () => speck.remove();
        await settle(step);
      }
    },
    async ink(group, strokes, width = 2.5) {
      if (!inkLayer.current) return;
      const mine = run.current;
      const going = () => run.current === mine;
      if (root.current) root.current.style.opacity = '1';
      const g = groupOf(group, mine);
      for (const [i, stroke] of strokes.entries()) {
        // The pen lifts and comes down at the start of the next stroke.
        if (i > 0) await settle(60);
        if (!going()) return;
        const path = document.createElementNS(SVG, 'path');
        path.setAttribute('d', stroke.d);
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', PALETTE.primary);
        path.setAttribute('stroke-width', String(width));
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('stroke-linejoin', 'round');
        path.style.filter = RIM;
        g.appendChild(path);
        const length = path.getTotalLength();
        path.style.strokeDasharray = `${length}`;
        path.style.strokeDashoffset = `${length}`;
        const start = path.getPointAtLength(0);
        pointAt(start.x, start.y);
        await frames(
          stroke.ms,
          (t) => {
            path.style.strokeDashoffset = `${length * (1 - t)}`;
            const tip = path.getPointAtLength(length * t);
            pointAt(tip.x, tip.y);
          },
          going
        );
        if (!going()) return;
      }
    },
    async write(group, text, x, y, ms, anchor = 'start') {
      if (!inkLayer.current) return;
      const mine = run.current;
      if (root.current) root.current.style.opacity = '1';
      const g = groupOf(group, mine);
      const label = document.createElementNS(SVG, 'text');
      label.setAttribute('x', String(x));
      label.setAttribute('y', String(y));
      label.setAttribute('font-size', '24');
      label.setAttribute('font-weight', '700');
      label.setAttribute('fill', PALETTE.darkInk);
      label.setAttribute('text-anchor', anchor);
      label.setAttribute('class', 'font-handwriting');
      label.style.fontFamily = "'Patrick Hand', 'Caveat', cursive, sans-serif";
      label.textContent = text;
      // The SlipPad's paper under the words, as a note on the screen has, so they read on any wallpaper.
      const paper = document.createElementNS(SVG, 'rect');
      g.append(paper, label);
      const box = label.getBBox();
      paper.setAttribute('x', String(box.x - 7));
      paper.setAttribute('y', String(box.y - 2));
      paper.setAttribute('width', String(box.width + 14));
      paper.setAttribute('height', String(box.height + 4));
      paper.setAttribute('rx', '5');
      paper.setAttribute('fill', PALETTE.haloBg);
      paper.setAttribute('fill-opacity', '0.95');
      paper.setAttribute('stroke', PALETTE.paperBorder);
      paper.style.opacity = '0';
      label.textContent = '';
      // Written from where the words start, whichever way they are anchored.
      const left = box.x;
      const chars = [...text];
      await frames(ms, (t) => {
        paper.style.opacity = String(Math.min(1, t * 6));
        const n = Math.max(1, Math.round(t * chars.length));
        label.textContent = chars.slice(0, n).join('');
        if (anchor === 'middle') label.setAttribute('x', String(left + label.getBBox().width / 2));
        const now = label.getBBox();
        pointAt(left + now.width, y - 2);
      }, () => run.current === mine);
    },
    erase(group) {
      const g = inkLayer.current?.querySelector<SVGGElement>(`g[data-ink="${group}"]`);
      if (!g) return;
      g.removeAttribute('data-ink');
      g.animate(SMUDGE, { duration: SMUDGE_MS, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
      setTimeout(() => g.remove(), SMUDGE_MS + 40);
    },
    stop() {
      run.current++;
      inkLayer.current?.replaceChildren();
    },
  }));

  return (
    <>
      <svg ref={inkLayer} className="laava-tour-ink" aria-hidden />
      <div ref={trail} className="laava-tour-trail" aria-hidden />
      <div ref={root} className="laava-tour-cursor" aria-hidden style={{ opacity: 0, transform: 'translate(-100px, -100px)' }}>
        <div ref={arrow} className="laava-tour-arrow">
          {/* An equilateral triangle (sides of 18), pointing up and to the left from (3, 3), its corners rounded and its sides gently bowed. */}
          <svg width="24" height="24" viewBox="0 0 24 24">
            <path
              d="M5.13 3.57 Q11.89 4.55 18.23 7.07 Q20.36 7.64 18.8 9.2 Q14.57 14.57 9.2 18.8 Q7.64 20.36 7.07 18.23 Q4.55 11.89 3.57 5.13 Q3 3 5.13 3.57 Z"
              fill="#c6def1"
              stroke="#1d1d1d"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <span className="laava-tour-tag">Laava</span>
      </div>
    </>
  );
});
