/**
 * Laava SlipPad 2D: Pure Vector Canvas & Two-Loop Renderer (Sections 3, 5, 6)
 *
 * - Producer: `events` is an append-only log (it may grow while a model streams).
 *   New events fold into a SceneAssembler; React re-renders only when a group
 *   commits (or on title / chips / scene end), never per event or per frame.
 * - Consumer: one requestAnimationFrame loop drives a PlaybackScheduler and
 *   mutates pre-mounted SVG nodes directly (stroke-dashoffset, opacity, text).
 *   Each committed group's nodes are measured, hidden, and queued before paint.
 * - The card shell appears with the first committed group.
 */

import React, { useRef, useEffect, useLayoutEffect, useState, useCallback } from 'react';
import { SLIPPAD_CONFIG } from '../../lib/drawing-engine/config.ts';
import { PenNib, type PenStyle } from './PenNib.tsx';
import { WordScheduleAudioClock } from '../../lib/drawing-engine/audio-clock.ts';
import type { SlipPadEvent } from '../../lib/drawing-engine/protocol.ts';
import { SceneAssembler, EMPTY_SCENE, type AssembledScene, type CommittedGroup } from '../../lib/drawing-engine/scene-assembler.ts';
import { PlaybackScheduler } from '../../lib/drawing-engine/playback-scheduler.ts';
import { SceneGroupLayer } from './SlipPadShapes.tsx';

export interface OpTimingMeasurement {
  id: string;
  type: string;
  groupId: string;
  intendedMs: number;
  measuredMs: number;
  deltaMs: number;
}

export interface SlipPadCanvas2DProps {
  /** Append-only event log. Replacing it with a log for a different scene restarts the canvas. */
  events: readonly SlipPadEvent[];
  autoPlay?: boolean;
  penStyle?: PenStyle;
  debugShowBeat?: boolean;
  onAnimationComplete?: () => void;
  onFrameStats?: (stats: { p50: number; p95: number; p99: number; totalFrames: number }) => void;
  onOpTimings?: (timings: OpTimingMeasurement[]) => void;
}

interface DrawItemBase {
  id: string;
  type: string;
  group: CommittedGroup;
  durationMs: number;
  startedAt?: number;
}

interface StrokeItem extends DrawItemBase {
  kind: 'stroke';
  el: SVGGeometryElement;
  length: number;
  /** Patterned strokes (leader lines) reveal by opacity, keeping their dash pattern. */
  dashed: boolean;
  fill: SVGElement | null;
}

interface TextItem extends DrawItemBase {
  kind: 'text';
  el: SVGTextElement;
  fullText: string;
  /** Measured when the item starts drawing, so the webfont has had time to load. */
  box?: { x: number; y: number; width: number; height: number };
}

type DrawItem = StrokeItem | TextItem;

/** SVG user units → pen-container pixels, captured when a group is queued. */
interface PenTransform {
  a: number;
  d: number;
  e: number;
  f: number;
}

function strokeDurationMs(el: SVGGeometryElement, length: number): number {
  const tag = el.tagName.toLowerCase();
  if (tag === 'circle' || tag === 'ellipse') return SLIPPAD_CONFIG.timing.circleMs;
  if (tag === 'line') return SLIPPAD_CONFIG.timing.lineBaseMs;
  return Math.max(160, Math.min(800, length * SLIPPAD_CONFIG.timing.lineMsPerPx + SLIPPAD_CONFIG.timing.lineBaseMs));
}

/** Measures, hides, and returns the animatable nodes of one group, in document order. */
function prepareGroup(layer: SVGGElement, group: CommittedGroup): DrawItem[] {
  const items: DrawItem[] = [];
  layer.querySelectorAll<SVGGeometryElement | SVGTextElement>('.anim-stroke, .anim-text').forEach((el, i) => {
    const id = el.id || `${group.id}#${i}`;
    if (el instanceof SVGTextElement) {
      const fullText = el.textContent ?? '';
      el.style.opacity = '0';
      items.push({
        kind: 'text',
        id,
        type: el.classList.contains('text-h1') ? 'title' : 'text',
        group,
        el,
        fullText,
        durationMs: Math.max(1, fullText.length) * SLIPPAD_CONFIG.timing.textMsPerChar,
      });
      return;
    }
    let length = 100;
    try {
      length = el.getTotalLength();
    } catch {
      // Unrenderable geometry keeps the nominal length.
    }
    const dashed = el.hasAttribute('stroke-dasharray');
    if (!dashed) {
      el.style.strokeDasharray = `${length}`;
      el.style.strokeDashoffset = `${length}`;
    }
    el.style.opacity = '0';
    const prev = el.previousElementSibling;
    const tag = el.tagName.toLowerCase();
    items.push({
      kind: 'stroke',
      id,
      type: tag === 'ellipse' || tag === 'circle' ? 'circle' : tag,
      group,
      el,
      length,
      dashed,
      fill: prev instanceof SVGElement && prev.classList.contains('anim-fill') ? prev : null,
      durationMs: strokeDurationMs(el, length),
    });
  });
  return items;
}

/** Draws `item` at `progress` (0..1) and returns the pen tip in SVG user units. */
function drawAt(item: DrawItem, progress: number): { x: number; y: number } | null {
  item.el.style.opacity = '1';
  if (item.kind === 'text') {
    if (!item.box) {
      const b = item.el.getBBox(); // full text is still in place on the first frame
      item.box = { x: b.x, y: b.y, width: b.width, height: b.height };
    }
    const chars = Math.floor(progress * item.fullText.length);
    item.el.textContent = progress >= 1 ? item.fullText : item.fullText.slice(0, Math.max(1, chars));
    if (item.box.width <= 0) return null;
    return { x: item.box.x + item.box.width * (chars / Math.max(1, item.fullText.length)), y: item.box.y + item.box.height };
  }

  if (item.dashed) item.el.style.opacity = `${progress}`;
  else item.el.style.strokeDashoffset = `${item.length * (1 - progress)}`;
  if (item.fill && progress > 0.8) item.fill.style.opacity = `${(progress - 0.8) / 0.2}`;
  try {
    return item.el.getPointAtLength(item.length * progress);
  } catch {
    return null;
  }
}

/** The event log being folded: which log it is (by its first event) and how far it has been read. */
interface Producer {
  first: SlipPadEvent | undefined;
  ingested: number;
  assembler: SceneAssembler;
}

function newProducer(first: SlipPadEvent | undefined): Producer {
  return { first, ingested: 0, assembler: new SceneAssembler() };
}

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

export const SlipPadCanvas2D: React.FC<SlipPadCanvas2DProps> = ({
  events,
  autoPlay = true,
  penStyle = SLIPPAD_CONFIG.pen.style,
  debugShowBeat = false,
  onAnimationComplete,
  onFrameStats,
  onOpTimings,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const layersRef = useRef<SVGGElement | null>(null);
  const penContainerRef = useRef<HTMLDivElement | null>(null);
  const captionRef = useRef<HTMLDivElement | null>(null);

  const [scene, setScene] = useState<AssembledScene>(EMPTY_SCENE);
  const sceneRef = useRef(scene);
  sceneRef.current = scene;

  // Producer state
  const [initialProducer] = useState(() => newProducer(undefined));
  const producerRef = useRef(initialProducer);

  // Consumer state (mutated only by the loop and the queueing layout effect)
  const [scheduler] = useState(() => new PlaybackScheduler<DrawItem>());
  const queuedGroupsRef = useRef(new Set<CommittedGroup>());
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef(0);
  const frameDeltasRef = useRef<number[]>([]);
  const timingsRef = useRef<OpTimingMeasurement[]>([]);
  const penTransformRef = useRef<PenTransform>({ a: 1, d: 1, e: 0, f: 0 });
  const activeGroupRef = useRef<CommittedGroup | null>(null);
  const completedRef = useRef(false);
  const [audioClock] = useState(() => new WordScheduleAudioClock());

  const callbacksRef = useRef({ onAnimationComplete, onFrameStats, onOpTimings });
  callbacksRef.current = { onAnimationComplete, onFrameStats, onOpTimings };

  // LoAF (Long Animation Frame) Performance Observer (C3)
  const longAnimationFramesRef = useRef<{ duration: number; startTime: number; blockingDuration?: number }[]>([]);
  useEffect(() => {
    if (typeof PerformanceObserver === 'undefined') return;
    if (!(PerformanceObserver.supportedEntryTypes || []).includes('long-animation-frame')) return;
    const obs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        longAnimationFramesRef.current.push({
          duration: entry.duration,
          startTime: entry.startTime,
          blockingDuration: (entry as PerformanceEntry & { blockingDuration?: number }).blockingDuration,
        });
      }
    });
    obs.observe({ type: 'long-animation-frame', buffered: true });
    return () => obs.disconnect();
  }, []);

  // ----------------------------------------------------
  // Consumer loop
  // ----------------------------------------------------
  const movePen = (pt: { x: number; y: number } | null) => {
    const pen = penContainerRef.current;
    if (!pen || !pt) return;
    const m = penTransformRef.current;
    pen.style.transform = `translate(${m.a * pt.x + m.e}px, ${m.d * pt.y + m.f}px)`;
    pen.style.opacity = '1';
  };

  const startGroup = (group: CommittedGroup) => {
    activeGroupRef.current = group;
    const caption = captionRef.current;
    if (caption) {
      caption.textContent = group.narration ?? '';
      caption.style.display = group.narration ? '' : 'none';
    }
    if (group.narration) audioClock.start(group.narration, group.beat);
  };

  const reportCompletion = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    const { onAnimationComplete, onFrameStats, onOpTimings } = callbacksRef.current;
    const timings = timingsRef.current;
    const w = window as unknown as Record<string, unknown>;
    w.__lastSlipPadOpTimings = timings;
    w.__lastSlipPadLoafEntries = longAnimationFramesRef.current;
    w.__lastSlipPadFrameDeltas = [...frameDeltasRef.current];
    onOpTimings?.(timings);
    const deltas = [...frameDeltasRef.current].sort((a, b) => a - b);
    if (deltas.length > 0) {
      onFrameStats?.({ p50: percentile(deltas, 0.5), p95: percentile(deltas, 0.95), p99: percentile(deltas, 0.99), totalFrames: deltas.length });
    }
    onAnimationComplete?.();
  };

  const frame = useCallback((now: number) => {
    rafRef.current = null;
    frameDeltasRef.current.push(now - lastFrameRef.current);
    lastFrameRef.current = now;

    const { active, completed } = scheduler.tick(now);
    for (const item of completed) {
      drawAt(item, 1);
      const measured = now - (item.startedAt ?? now);
      timingsRef.current.push({
        id: item.id,
        type: item.type,
        groupId: item.group.id,
        intendedMs: Math.round(item.durationMs * 10) / 10,
        measuredMs: Math.round(measured * 10) / 10,
        deltaMs: Math.round((measured - item.durationMs) * 10) / 10,
      });
    }

    if (active) {
      if (active.item.startedAt === undefined) {
        active.item.startedAt = now;
        if (active.item.group !== activeGroupRef.current) startGroup(active.item.group);
      }
      movePen(drawAt(active.item, active.progress));
      rafRef.current = requestAnimationFrame(frame);
      return;
    }

    // Drained: wait for the producer (or finish).
    if (penContainerRef.current) penContainerRef.current.style.opacity = '0';
    if (sceneRef.current.ended) reportCompletion();
  }, []);

  const ensureLoop = useCallback(() => {
    if (rafRef.current !== null || scheduler.paused) return;
    if (scheduler.idle) {
      if (sceneRef.current.ended && sceneRef.current.groups.length > 0) reportCompletion();
      return;
    }
    lastFrameRef.current = performance.now();
    rafRef.current = requestAnimationFrame(frame);
  }, [frame]);

  const stopLoop = () => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  };

  // ----------------------------------------------------
  // Producer: fold new events into the assembler
  // ----------------------------------------------------
  useEffect(() => {
    let producer = producerRef.current;
    if (events[0] !== producer.first || events.length < producer.ingested) {
      // A different log: start over with a fresh assembler and an empty playback queue.
      stopLoop();
      scheduler.cancel();
      audioClock.stop();
      queuedGroupsRef.current = new Set();
      activeGroupRef.current = null;
      completedRef.current = false;
      frameDeltasRef.current = [];
      timingsRef.current = [];
      producer = producerRef.current = newProducer(events[0]);
      setScene(EMPTY_SCENE);
    }

    let changed = false;
    for (let i = producer.ingested; i < events.length; i++) {
      changed = producer.assembler.ingest(events[i]) || changed;
    }
    producer.ingested = events.length;
    if (changed) setScene(producer.assembler.snapshot);
  }, [events]);

  // Queue newly mounted groups before the browser paints them.
  useLayoutEffect(() => {
    const layers = layersRef.current;
    const svg = svgRef.current;
    const penParent = penContainerRef.current?.offsetParent;
    if (!layers || !svg) return;

    const ctm = svg.getScreenCTM();
    if (ctm && penParent) {
      const origin = penParent.getBoundingClientRect();
      penTransformRef.current = { a: ctm.a, d: ctm.d, e: ctm.e - origin.left, f: ctm.f - origin.top };
    }

    const now = performance.now();
    scene.groups.forEach((group, i) => {
      if (queuedGroupsRef.current.has(group)) return;
      const layer = layers.children[i];
      if (!(layer instanceof SVGGElement)) return;
      queuedGroupsRef.current.add(group);
      scheduler.enqueue(prepareGroup(layer, group), now);
    });
    ensureLoop();
  }, [scene, ensureLoop]);

  useEffect(() => {
    if (autoPlay) {
      scheduler.resume(performance.now());
      ensureLoop();
    } else {
      scheduler.pause(performance.now());
      stopLoop();
    }
  }, [autoPlay, ensureLoop]);

  useEffect(
    () => () => {
      stopLoop();
      audioClock.stop();
    },
    []
  );

  const shellMounted = scene.groups.length > 0;

  return (
    <div
      className={`relative flex flex-col rounded-xl border border-[#E2DEC9] bg-[#FDFBF7] shadow-[0_4px_20px_rgba(0,0,0,0.06)] overflow-hidden font-body select-none transition-opacity duration-150 ${shellMounted ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}
      style={{
        width: '640px',
        maxWidth: '100%',
        minHeight: '380px',
      }}
    >
      {/* 1. Title Bar (Section 6: Height 24px, subtle neutral paper header) */}
      <div className="flex h-6 items-center justify-between px-4 border-b border-[#E2DEC9]/60 bg-[#F7F5EC] text-[11px] font-sans tracking-wide text-slate-500">
        <div className="flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-blue-500/80 inline-block" />
          <span>{scene.title || 'neural network'}</span>
        </div>
        {debugShowBeat && (
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-slate-400 font-mono">Beat</span>
          </div>
        )}
      </div>

      {/* 2. Main SVG Canvas Area */}
      <div className="relative flex-1 p-4 overflow-hidden bg-[#FDFBF7]">
        {/* Subtle Notebook Grid Background */}
        <div
          className="absolute inset-0 pointer-events-none opacity-30"
          style={{
            backgroundImage: `radial-gradient(${SLIPPAD_CONFIG.palette.gridColor} 1px, transparent 1px)`,
            backgroundSize: '16px 16px',
          }}
        />

        {/* Pen tip (mutated via DOM ref, zero React renders) */}
        <div
          ref={penContainerRef}
          className="absolute left-0 top-0 pointer-events-none z-50 transition-opacity duration-150"
          style={{ opacity: 0 }}
        >
          <PenNib x={0} y={0} visible={true} style={penStyle} isWriting={true} />
        </div>

        <svg
          ref={svgRef}
          viewBox={`0 0 ${SLIPPAD_CONFIG.canvas.w} ${SLIPPAD_CONFIG.canvas.h}`}
          className="w-full h-auto block select-none pointer-events-auto"
          style={{ maxHeight: '340px' }}
        >
          <defs>
            <marker
              id="arr-end"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill={SLIPPAD_CONFIG.palette.primary} />
            </marker>
          </defs>

          <g ref={layersRef}>
            {scene.groups.map((group) => (
              <SceneGroupLayer key={group.id} group={group} />
            ))}
          </g>
        </svg>

        {/* Visible Honest Notes (Section 4 & Corrections 1, 2) */}
        {scene.notes.length > 0 && (
          <div className="mt-2 space-y-1">
            {scene.notes.map((note, i) => (
              <div
                key={i}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-mono"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                <span>{note}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Bottom Captions Bar (Section 5): text set by the loop as each group starts */}
      <div
        ref={captionRef}
        className="px-4 py-2 border-t border-[#E2DEC9]/60 bg-[#FDFBF7] text-xs font-serif text-slate-700 italic leading-snug"
        style={{ display: 'none' }}
      />

      {/* 4. Follow-up Topic Chips (Section 6) */}
      {scene.chips.length > 0 && (
        <div className="flex flex-wrap gap-2 px-4 py-2.5 bg-[#F7F3E9] border-t border-[#E2DEC9]/40">
          {scene.chips.map((chip, idx) => (
            <button
              key={idx}
              type="button"
              className="inline-flex items-center px-3 py-1 rounded-full bg-white border border-[#D5CEB8] text-[11px] font-medium text-slate-700 shadow-xs hover:bg-neutral-50 transition-colors"
            >
              {chip}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
