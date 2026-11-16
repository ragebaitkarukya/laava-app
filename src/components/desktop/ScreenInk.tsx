/**
 * Marks drawn right on the user's screen: rings, underlines, highlights, boxes, arrows and short notes over
 * whatever is there, drawn by the SlipPad's own pen (penPlayback.ts: same pace, same pen dot, same hand-drawn
 * strokes, colours and handwriting), with no card around them.
 *
 * A see-through layer over the whole screen. The marks never take the mouse: the shell passes every click outside
 * AskLaava's reported surfaces to the apps underneath. The one thing here that does is the Vanish button, in blank
 * space beside the marks: the marks stay until it is clicked, then smudge and fade away one after another, the
 * newest first (owner, 2026-11-14).
 */

import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Eraser } from 'lucide-react';
import { overlayScreen } from '../../lib/desktop-shell';
import { SLIPPAD_CONFIG } from '../../lib/drawing-engine/config.ts';
import { PlaybackScheduler } from '../../lib/drawing-engine/playback-scheduler.ts';
import { screenInk } from '../../lib/screen-marks/ink';
import type { Box, InkMark, InkShape } from '../../lib/screen-marks/place';
import { playSound } from '../../lib/sounds';
import { PenNib } from '../notepad/PenNib';
import { drawAt, prepareGroup, type DrawItem } from '../notepad/penPlayback';

const HANDWRITING = { fontFamily: "'Patrick Hand', 'Caveat', cursive, sans-serif" };
const PALETTE = SLIPPAD_CONFIG.palette;
/** A thin rim of paper round the pen's ink, so it reads on a dark page as well as a white one. */
const RIM = 'drop-shadow(0 0 1.2px rgb(253 251 247 / 0.9))';

/** Each mark smudges for this long, the next one starting this much later. */
const SMUDGE_MS = 380;
const SMUDGE_STAGGER_MS = 110;
/** The ink smears sideways and blurs as it fades, like a thumb dragged across wet ink. */
const SMUDGE: Keyframe[] = [
  { opacity: 1, filter: 'blur(0px)', transform: 'translate(0px, 0px) skewX(0deg)' },
  { opacity: 0.6, filter: 'blur(1.4px)', transform: 'translate(3px, 0.5px) skewX(-7deg)', offset: 0.4 },
  { opacity: 0, filter: 'blur(3.5px)', transform: 'translate(10px, 1.5px) skewX(-15deg)' },
];

export function ScreenInk() {
  const state = useSyncExternalStore(screenInk.subscribe, screenInk.getSnapshot);
  const here = useSyncExternalStore(overlayScreen.subscribe, overlayScreen.key);
  if (!state.marks.length) return null;
  // Marks made on another monitor than the one AskLaava is on now wait, hidden, for it to come back there.
  const away = here !== '' && state.screenKey !== '' && here !== state.screenKey;
  // A sheet of its own each time the screen is wiped: a fresh pen and queue, nothing left over.
  return <Sheet key={state.sheet} sheet={state.sheet} marks={state.marks} button={state.button} vanishing={state.vanishing} away={away} />;
}

function Sheet({ sheet, marks, button, vanishing, away }: { sheet: number; marks: readonly InkMark[]; button: Box | null; vanishing: boolean; away: boolean }) {
  const layersRef = useRef<SVGGElement | null>(null);
  const penRef = useRef<HTMLDivElement | null>(null);
  /** The sheet itself: says `data-drawn` while the pen has nothing left to draw (tests and checks wait for it). */
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [scheduler] = useState(() => new PlaybackScheduler<DrawItem<InkMark>>());
  const queued = useRef(new Set<string>());
  const raf = useRef<number | null>(null);
  const [size] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  /** The pen has finished: the Vanish button shows only then, so it does not move about while marks arrive. */
  const [drawn, setDrawn] = useState(false);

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
    setDrawn(true);
  }, [scheduler]);

  // Queue each mark as it arrives, before the browser paints it.
  useLayoutEffect(() => {
    const layers = layersRef.current;
    if (!layers || vanishing) return;
    const now = performance.now();
    for (const mark of marks) {
      if (queued.current.has(mark.id)) continue;
      const layer = layers.querySelector(`[data-mark="${mark.id}"]`);
      if (!layer) continue;
      queued.current.add(mark.id);
      scheduler.enqueue(prepareGroup(layer, mark, mark.id), now);
    }
    if (!scheduler.idle) {
      sheetRef.current?.removeAttribute('data-drawn');
      setDrawn(false);
    }
    if (raf.current === null && !scheduler.idle) raf.current = requestAnimationFrame(frame);
  }, [marks, scheduler, frame, vanishing]);

  // Vanish: the pen stops, and the marks smudge away one after another, the newest first.
  useEffect(() => {
    if (!vanishing) return;
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
    scheduler.cancel();
    if (penRef.current) penRef.current.style.opacity = '0';
    const groups = [...(layersRef.current?.children ?? [])].reverse() as SVGGElement[];
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const runs = groups.map((g, i) =>
      g.animate(reduced ? [{ opacity: 1 }, { opacity: 0 }] : SMUDGE, {
        duration: reduced ? 200 : SMUDGE_MS,
        delay: reduced ? 0 : i * SMUDGE_STAGGER_MS,
        easing: 'cubic-bezier(0.4, 0, 1, 1)',
        fill: 'forwards',
      })
    );
    let cancelled = false;
    void Promise.all(runs.map((r) => r.finished)).then(
      () => !cancelled && screenInk.vanished(),
      () => !cancelled && screenInk.vanished()
    );
    return () => {
      cancelled = true;
    };
  }, [vanishing, scheduler]);

  useEffect(
    () => () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
      raf.current = null;
    },
    []
  );

  return (
    // Hidden rather than unmounted while away, so the marks are not drawn all over again on the way back (hidden, the
    // Vanish button is no surface either: trackHitRegions skips it).
    <div ref={sheetRef} className="pointer-events-none absolute inset-0 select-none" style={away ? { visibility: 'hidden' } : undefined} data-screen-ink={sheet} data-vanishing={vanishing || undefined}>
      <div ref={penRef} className="absolute left-0 top-0 z-10" style={{ opacity: 0 }} aria-hidden>
        <PenNib x={0} y={0} visible isWriting />
      </div>
      <svg className="absolute inset-0 h-full w-full" viewBox={`0 0 ${size.w} ${size.h}`} width={size.w} height={size.h} aria-hidden>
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
      {button && drawn && !vanishing && (
        // The one part of this layer that takes the mouse: data-hit-region tells the shell (see trackHitRegions).
        <button
          type="button"
          data-hit-region
          data-vanish
          className="laava-vanish pointer-events-auto absolute"
          style={{ left: button.x, top: button.y, width: button.w, height: button.h }}
          onClick={() => {
            playSound('erase');
            screenInk.vanish();
          }}
          title="Erase what AskLaava drew on your screen"
        >
          <Eraser className="size-3.5" aria-hidden />
          Vanish
        </button>
      )}
    </div>
  );
}

/** One mark's SVG; frozen once drawn, so the pen's loop is never disturbed by React. */
const MarkLayer = memo(function MarkLayer({ mark }: { mark: InkMark }) {
  return (
    <g data-mark={mark.id} data-kind={mark.kind} data-for={mark.for} style={{ transformBox: 'fill-box', transformOrigin: 'center' }}>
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
  if (shape.kind === 'words') {
    // Words written on the screen: the SlipPad's handwriting, bold, in the pen's blue with its paper rim, written
    // line by line, letter by letter, the pen at the end of the words.
    return (
      <g>
        {shape.lines.map((line, i) => (
          <text key={i} id={`${shape.id}-${i}`} x={line.x} y={line.y} fontSize={shape.px} fontWeight="700" fill={shape.color} className="anim-text font-handwriting" style={{ ...HANDWRITING, filter: RIM }}>
            {line.text}
          </text>
        ))}
      </g>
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
