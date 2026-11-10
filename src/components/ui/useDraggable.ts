/**
 * Drag a fixed-position surface by a handle (its header), with pointer
 * capture, arrow-key moves for keyboard users, clamping to the window, and a
 * remembered position. Until the user moves it, the surface uses the caller's
 * default position; after that the user's position wins and is only clamped
 * back into view when the window shrinks.
 *
 * During a drag the element's left/top are written directly (no React render
 * per pointer move); the final position is committed to state on release.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  w: number;
  h: number;
}

const MARGIN = 8;
const KEY_STEP = 16;

/** Keeps the whole surface inside the viewport (or pinned to the top-left margin if it is larger). */
export function clampPosition(pos: Point, size: Size, viewport: Size, margin = MARGIN): Point {
  const maxX = Math.max(margin, viewport.w - size.w - margin);
  const maxY = Math.max(margin, viewport.h - size.h - margin);
  return {
    x: Math.min(Math.max(pos.x, margin), maxX),
    y: Math.min(Math.max(pos.y, margin), maxY),
  };
}

function readSaved(key: string): Point | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return Number.isFinite(p?.x) && Number.isFinite(p?.y) ? { x: p.x, y: p.y } : null;
  } catch {
    return null;
  }
}

function save(key: string, pos: Point): void {
  try {
    localStorage.setItem(key, JSON.stringify(pos));
  } catch {
    // Storage unavailable: the position just isn't remembered.
  }
}

const viewport = (): Size => ({ w: window.innerWidth, h: window.innerHeight });

export function useDraggable(options: { storageKey: string; size: Size; defaultPosition: Point; margin?: number }) {
  const { storageKey, size, defaultPosition, margin = MARGIN } = options;
  const [userPosition, setUserPosition] = useState<Point | null>(() => readSaved(storageKey));
  const elementRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ pointerId: number; dx: number; dy: number; pos: Point } | null>(null);
  const [dragging, setDragging] = useState(false);

  const position = clampPosition(userPosition ?? defaultPosition, size, viewport(), margin);

  // Re-clamp a remembered position when the window shrinks; never move it otherwise.
  useEffect(() => {
    const onResize = () =>
      setUserPosition((p) => {
        if (!p) return p;
        const clamped = clampPosition(p, size, viewport(), margin);
        return clamped.x === p.x && clamped.y === p.y ? p : clamped;
      });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [size.w, size.h, margin]);

  const commit = useCallback(
    (pos: Point) => {
      setUserPosition(pos);
      save(storageKey, pos);
    },
    [storageKey]
  );

  const endDrag = useCallback(() => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setDragging(false);
    commit(drag.pos);
  }, [commit]);

  const handleProps = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = { pointerId: e.pointerId, dx: e.clientX - position.x, dy: e.clientY - position.y, pos: position };
      setDragging(true);
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      drag.pos = clampPosition({ x: e.clientX - drag.dx, y: e.clientY - drag.dy }, size, viewport(), margin);
      const el = elementRef.current;
      if (el) {
        el.style.left = `${drag.pos.x}px`;
        el.style.top = `${drag.pos.y}px`;
      }
    },
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onLostPointerCapture: endDrag,
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      const delta: Record<string, Point> = {
        ArrowLeft: { x: -KEY_STEP, y: 0 },
        ArrowRight: { x: KEY_STEP, y: 0 },
        ArrowUp: { x: 0, y: -KEY_STEP },
        ArrowDown: { x: 0, y: KEY_STEP },
      };
      const d = delta[e.key];
      if (!d || e.target !== e.currentTarget) return;
      e.preventDefault();
      commit(clampPosition({ x: position.x + d.x, y: position.y + d.y }, size, viewport(), margin));
    },
  };

  return { elementRef, position, dragging, handleProps };
}
