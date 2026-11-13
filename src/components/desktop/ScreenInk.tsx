/**
 * Marks drawn right on the user's screen: rings, underlines, highlights, boxes, arrows and short notes over
 * whatever is there, drawn by the SlipPad's own pen (penPlayback.ts: same pace, same pen dot, same hand-drawn
 * strokes, colours and handwriting), with no card around them.
 *
 * A see-through layer over the whole screen. It never takes the mouse: the shell passes every click outside
 * AskLaava's reported surfaces to the apps underneath, and this layer reports none.
 */

import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { SLIPPAD_CONFIG } from '../../lib/drawing-engine/config.ts';
import { PlaybackScheduler } from '../../lib/drawing-engine/playback-scheduler.ts';
import { FADE_MS, screenInk } from '../../lib/screen-marks/ink';
import type { InkMark, InkShape } from '../../lib/screen-marks/place';
import { PenNib } from '../notepad/PenNib';
import { drawAt, prepareGroup, type DrawItem } from '../notepad/penPlayback';

const HANDWRITING = { fontFamily: "'Patrick Hand', 'Caveat', cursive, sans-serif" };
const PALETTE = SLIPPAD_CONFIG.palette;
/** A thin rim of paper round the pen's ink, so it reads on a dark page as well as a white one. */
const RIM = 'drop-shadow(0 0 1.2px rgb(253 251 247 / 0.9))';

export interface ScreenInkProps {
  /** All marks of the current answer have been drawn (the page may now watch the screen under them). */
  onDrawn?: (sheet: number, marks: readonly InkMark[]) => void;
}

export function ScreenInk({ onDrawn }: ScreenInkProps) {
  const state = useSyncExternalStore(screenInk.subscribe, screenInk.getSnapshot);
  if (!state.marks.length) return null;
  // A sheet of its own for each answer: a fresh pen and queue, and nothing left over from the last.
  return <Sheet key={state.sheet} sheet={state.sheet} marks={state.marks} fading={state.fading} onDrawn={onDrawn} />;
}

function Sheet({ sheet, marks, fading, onDrawn }: { sheet: number; marks: readonly InkMark[]; fading: boolean; onDrawn?: ScreenInkProps['onDrawn'] }) {
  const layersRef = useRef<SVGGElement | null>(null);
  const penRef = useRef<HTMLDivElement | null>(null);
  /** The sheet itself: says `data-drawn` while the pen has nothing left to draw (tests and checks wait for it). */
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [scheduler] = useState(() => new PlaybackScheduler<DrawItem<InkMark>>());
  const queued = useRef(new Set<string>());
  const raf = useRef<number | null>(null);
  const [size] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const latest = useRef({ marks, onDrawn });
  latest.current = { marks, onDrawn };

  const frame = useCallback((now: number) => {
    raf.current = null;
    const { active, completed } = scheduler.tick(now);
    for (const item of completed) drawAt(item, 1);
    const pen = penRef.current;
    if (active) {
      const tip = drawAt(active.item, active.progress);
      if (pen && tip) {
        pen.style.transform = `translate(${tip.x}px, ${tip.y}px)`;
        pen.style.opacity = '1';
      }
      raf.current = requestAnimationFrame(frame);
      return;
    }
    if (pen) pen.style.opacity = '0';
    sheetRef.current?.setAttribute('data-drawn', '');
    latest.current.onDrawn?.(sheet, latest.current.marks);
  }, [scheduler, sheet]);

  // Queue each mark as it arrives, before the browser paints it.
  useLayoutEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    const now = performance.now();
    for (const mark of marks) {
      if (queued.current.has(mark.id)) continue;
      const layer = layers.querySelector(`[data-mark="${mark.id}"]`);
      if (!layer) continue;
      queued.current.add(mark.id);
      scheduler.enqueue(prepareGroup(layer, mark, mark.id), now);
    }
    if (!scheduler.idle) sheetRef.current?.removeAttribute('data-drawn');
    if (raf.current === null && !scheduler.idle) raf.current = requestAnimationFrame(frame);
  }, [marks, scheduler, frame]);

  useEffect(
    () => () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
      raf.current = null;
    },
    []
  );

  return (
    <div
      ref={sheetRef}
      className="pointer-events-none absolute inset-0 select-none"
      data-screen-ink={sheet}
      aria-hidden
      style={{ opacity: fading ? 0 : 1, transition: `opacity ${FADE_MS}ms ease-out` }}
    >
      <div ref={penRef} className="absolute left-0 top-0 z-10" style={{ opacity: 0 }}>
        <PenNib x={0} y={0} visible isWriting />
      </div>
      <svg className="absolute inset-0 h-full w-full" viewBox={`0 0 ${size.w} ${size.h}`} width={size.w} height={size.h}>
        <defs>
          <marker id="ink-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            {/* Arrowheads take the colour of the stroke they end, as on the SlipPad. */}
            <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="context-stroke" />
          </marker>
        </defs>
        <g ref={layersRef}>
          {marks.map((mark) => (
            <MarkLayer key={mark.id} mark={mark} />
          ))}
        </g>
      </svg>
    </div>
  );
}

/** One mark's SVG; frozen once drawn, so the pen's loop is never disturbed by React. */
const MarkLayer = memo(function MarkLayer({ mark }: { mark: InkMark }) {
  return (
    <g data-mark={mark.id} data-kind={mark.kind} data-for={mark.for}>
      {mark.shapes.map((shape) => (
        <Shape key={shape.id} shape={shape} />
      ))}
    </g>
  );
});

function Shape({ shape }: { shape: InkShape }) {
  if (shape.kind === 'stroke') {
    return (
      <path
        id={shape.id}
        d={shape.d}
        fill="none"
        stroke={shape.color}
        strokeWidth={shape.width}
        strokeOpacity={shape.opacity}
        strokeLinecap={shape.cap ?? 'round'}
        strokeLinejoin="round"
        strokeDasharray={shape.leader ? '3 3' : undefined}
        markerEnd={shape.arrow ? 'url(#ink-arrow)' : undefined}
        className="anim-stroke"
        style={shape.opacity === undefined && !shape.leader ? { filter: RIM } : undefined}
      />
    );
  }
  const p = shape.paper;
  return (
    <g>
      {/* The SlipPad's label paper, so a note reads on any page; it appears as the writing starts. */}
      <rect x={p.x} y={p.y} width={p.w} height={p.h} rx={4} fill={PALETTE.haloBg} fillOpacity={0.95} stroke={PALETTE.paperBorder} strokeWidth={1} className="anim-fill" style={{ opacity: 0 }} />
      <text id={shape.id} x={shape.x} y={shape.y} fontSize={shape.px} fontWeight="600" fill={PALETTE.darkInk} className="anim-text font-handwriting" style={HANDWRITING}>
        {shape.text}
      </text>
    </g>
  );
}
