/**
 * Marking a part of the screen for AskLaava to look at.
 *
 * Hold Alt and brush over something with the left button: a trail of pastel
 * specks follows the pointer, and when the button is let go the box around
 * what was brushed becomes the marked area (lib/focus-area.ts). Its corners
 * show for a moment and then it is unseen; it stays until Alt + a plain click
 * clears it. While Alt is held the shell hands AskLaava the mouse everywhere
 * (src-tauri/src/lib.rs), which is how a brush over another app reaches here.
 *
 * The specks are drawn on one canvas, from requestAnimationFrame, and only
 * while there are specks: nothing runs when nobody is brushing.
 */

import React, { useEffect, useRef, useState } from 'react';
import { onFocusKey, overlayScreen } from '../../lib/desktop-shell';
import { areaOf, focusArea, type Area } from '../../lib/focus-area';
import { playSound } from '../../lib/sounds';
import { JOB_COLOURS } from '../agents/useAgents';
import { useViewport } from '../ui/useViewport';

interface Speck {
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  size: number;
  colour: string;
}

/** How long a speck lives, and how long the corners of a new mark show. */
const SPECK_MS = 650;
const CORNERS_MS = 1300;

export const FocusArea: React.FC = () => {
  const [armed, setArmed] = useState(false);
  /** The mark just made (its corners show briefly), or 'cleared'. */
  const [flash, setFlash] = useState<{ id: number; area: Area | null } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const specks = useRef<Speck[]>([]);
  const stroke = useRef<[number, number][] | null>(null);
  const frame = useRef(0);
  // The canvas is as large as the window, which changes when AskLaava moves to another monitor.
  const viewport = useViewport();

  // A part marked on one monitor means nothing on another: when AskLaava moves, it looks at the whole screen again.
  useEffect(() => {
    let last = overlayScreen.key();
    return overlayScreen.subscribe(() => {
      const now = overlayScreen.key();
      if (last && now !== last && focusArea.get()) focusArea.set(null);
      last = now;
    });
  }, []);

  // Alt held: from the shell on the desktop (the page does not have the keyboard then), from the keyboard in a browser.
  // The two are kept apart: the page losing the keyboard (as it does when Alt + Space starts listening) must not
  // disarm an Alt the shell still sees held, since the shell only says so again when Alt changes.
  useEffect(() => {
    let shellAlt = false;
    let pageAlt = false;
    const update = () => setArmed(shellAlt || pageAlt);
    const stopShell = onFocusKey((down) => ((shellAlt = down), update()));
    const key = (e: KeyboardEvent) => e.key === 'Alt' && ((pageAlt = e.type === 'keydown'), update());
    const blur = () => ((pageAlt = false), update());
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    window.addEventListener('blur', blur);
    return () => {
      stopShell();
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      window.removeEventListener('blur', blur);
    };
  }, []);

  const draw = (now: number) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    specks.current = specks.current.filter((s) => now - s.born < SPECK_MS);
    for (const s of specks.current) {
      const age = (now - s.born) / SPECK_MS;
      ctx.globalAlpha = (1 - age) * 0.9;
      ctx.fillStyle = s.colour;
      ctx.beginPath();
      ctx.arc(s.x + s.vx * age * 26, s.y + s.vy * age * 26 + age * age * 10, s.size * (1 - age * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    frame.current = specks.current.length ? requestAnimationFrame(draw) : 0;
  };

  const scatter = (x: number, y: number) => {
    for (let i = 0; i < 2; i++) {
      const a = Math.random() * Math.PI * 2;
      specks.current.push({ x, y, vx: Math.cos(a), vy: Math.sin(a), born: performance.now(), size: 2 + Math.random() * 3.5, colour: JOB_COLOURS[Math.floor(Math.random() * JOB_COLOURS.length)] });
    }
    if (!frame.current) frame.current = requestAnimationFrame(draw);
  };

  const finish = () => {
    const points = stroke.current;
    stroke.current = null;
    if (!points) return;
    const area = areaOf(points, viewport);
    // A brush marks; a plain click clears whatever was marked.
    focusArea.set(area);
    playSound(area ? 'start' : 'tap');
    setFlash((last) => ({ id: (last?.id ?? 0) + 1, area }));
  };
  // Letting go of Alt in the middle of a brush ends it where it is.
  useEffect(() => {
    if (!armed) finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the key's state matters here
  }, [armed]);
  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(null), CORNERS_MS);
    return () => window.clearTimeout(timer);
  }, [flash]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  return (
    <>
      <canvas
        ref={canvasRef}
        width={viewport.w}
        height={viewport.h}
        className="pointer-events-none fixed inset-0 z-[70]"
        aria-hidden
      />
      {armed && (
        <div
          data-focus-catcher
          className="fixed inset-0 z-[60] cursor-crosshair"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            stroke.current = [[e.clientX, e.clientY]];
            scatter(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (!stroke.current) return;
            stroke.current.push([e.clientX, e.clientY]);
            scatter(e.clientX, e.clientY);
          }}
          onPointerUp={finish}
          onPointerCancel={finish}
        />
      )}
      {flash?.area && (
        <div key={flash.id} className="laava-focus-corners" role="status" aria-label="Marked: AskLaava will look only at this part" style={{ left: flash.area.x, top: flash.area.y, width: flash.area.w, height: flash.area.h }}>
          <i />
          <i />
          <i />
          <i />
        </div>
      )}
      {flash && !flash.area && (
        <p key={flash.id} role="status" className="laava-visually-hidden">
          Cleared: AskLaava looks at the whole screen again
        </p>
      )}
    </>
  );
};
