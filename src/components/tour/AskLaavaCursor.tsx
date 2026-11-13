/**
 * AskLaava's own cursor, for the introduction: a pastel arrow with a small "AskLaava" tag, like a teammate's
 * cursor in a shared document, so it is never mistaken for the user's own. It is only drawn: the user's mouse
 * stays theirs, and nothing is clicked by it (what it "does" the tour does directly, in step with it).
 *
 * It is moved from outside (Tour.tsx) through a handle: glide to a point, press (a ring), wave, draw a loop
 * (a trail of pastel specks behind it), show, hide. Only transform and opacity move.
 */

import { forwardRef, useImperativeHandle, useRef } from 'react';

export interface CursorHandle {
  show(x: number, y: number): void;
  hide(): void;
  /** Glides to a point over `ms` and resolves when it is there. */
  move(x: number, y: number, ms?: number): Promise<void>;
  /** A press: the arrow dips and a ring spreads from its tip. */
  press(): void;
  /** A little side-to-side wiggle, to say hello or goodbye. */
  wave(): void;
  /** Moves through the points, leaving a fading trail of specks (marking a part of the screen). */
  trace(points: readonly [number, number][], ms: number): Promise<void>;
}

const COLOURS = ['#c9e4de', '#c6def1', '#faedcb', '#f2c6de', '#dbcdf0', '#f7d9c4'];
const settle = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export const AskLaavaCursor = forwardRef<CursorHandle>(function AskLaavaCursor(_props, ref) {
  const root = useRef<HTMLDivElement>(null);
  const arrow = useRef<HTMLDivElement>(null);
  const trail = useRef<HTMLDivElement>(null);
  const at = useRef({ x: -100, y: -100 });

  const place = (x: number, y: number, ms: number) => {
    const el = root.current;
    if (!el) return;
    el.style.transition = ms ? `transform ${ms}ms cubic-bezier(0.45, 0, 0.2, 1), opacity 260ms ease` : 'opacity 260ms ease';
    el.style.transform = `translate(${x}px, ${y}px)`;
    at.current = { x, y };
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
  }));

  return (
    <>
      <div ref={trail} className="laava-tour-trail" aria-hidden />
      <div ref={root} className="laava-tour-cursor" aria-hidden style={{ opacity: 0, transform: 'translate(-100px, -100px)' }}>
        <div ref={arrow} className="laava-tour-arrow">
          <svg width="22" height="24" viewBox="0 0 22 24">
            <path d="M2 2 L2 19 L7 14.5 L10.5 22 L13.6 20.6 L10.2 13.2 L17 13 Z" fill="#c6def1" stroke="#1d1d1d" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
        </div>
        <span className="laava-tour-tag">AskLaava</span>
      </div>
    </>
  );
});
