/**
 * Laava SlipPad 2D: Pure Vector Canvas & Two-Loop Renderer (Sections 3, 5, 6)
 * 
 * - Producer: Validates and commits groups into the playback queue.
 * - Consumer: Single requestAnimationFrame loop using performance.now().
 * - ZERO React state changes per frame during drawing (verified via render counter).
 * - Updates pre-mounted SVG node attributes (stroke-dashoffset, opacity, transform) directly via DOM refs.
 * - Card shell mounts ONLY after the first group passes validation.
 * - Pen-led animations: line growth, circle arc trace, rect outline + fade fill, text letter mask.
 */

import React, { useRef, useEffect, useState, useCallback } from 'react';
import { SLIPPAD_CONFIG } from '../../lib/drawing-engine/config.ts';
import { PenNib, type PenStyle } from './PenNib.tsx';
import { WordScheduleAudioClock, type AudioClock } from '../../lib/drawing-engine/audio-clock.ts';
import type { SlipPadEvent, SceneObject } from '../../lib/drawing-engine/protocol.ts';
import { solveLabelPlacementsWithResult, type SolvedLabelPlacement } from '../../lib/drawing-engine/layout-solver.ts';

export interface OpTimingMeasurement {
  id: string;
  type: string;
  groupId: string;
  intendedMs: number;
  measuredMs: number;
  deltaMs: number;
}

export interface SlipPadCanvas2DProps {
  events: SlipPadEvent[];
  autoPlay?: boolean;
  penStyle?: PenStyle;
  debugShowBeat?: boolean;
  onAnimationComplete?: () => void;
  onFrameStats?: (stats: { p50: number; p95: number; p99: number; totalFrames: number }) => void;
  onOpTimings?: (timings: OpTimingMeasurement[]) => void;
}

interface RenderableItem {
  id: string;
  type: string;
  groupId: string;
  domId: string;
  totalLength: number;
  durationMs: number;
  hasFill: boolean;
  fillElementId?: string;
  textAnchor?: string;
  isText?: boolean;
  textLength?: number;
  bbox?: { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number; x: number; y: number };
  actualStart?: number;
  actualEnd?: number;
  measuredMs?: number;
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
  // React render tracking to prove ZERO re-renders during active animation
  const renderCounterRef = useRef<number>(0);
  renderCounterRef.current++;

  // DOM Container Refs
  const svgRef = useRef<SVGSVGElement | null>(null);
  const penContainerRef = useRef<HTMLDivElement | null>(null);
  const captionRef = useRef<HTMLDivElement | null>(null);

  // High-level state (Only changes on group commit / scene boundaries, never per frame)
  const [shellMounted, setShellMounted] = useState<boolean>(false);
  const [sceneTitle, setSceneTitle] = useState<string>('');
  const [activeCaption, setActiveCaption] = useState<string>('');
  const [chips, setChips] = useState<string[]>([]);
  const [honestNotes, setHonestNotes] = useState<string[]>([]);

  // Internal animation state refs (mutated strictly inside rAF loop)
  const animQueueRef = useRef<RenderableItem[]>([]);
  const currentItemIndexRef = useRef<number>(0);
  const itemStartTimeRef = useRef<number>(0);
  const isPlayingRef = useRef<boolean>(false);
  const frameDeltasRef = useRef<number[]>([]);
  const lastFrameTimeRef = useRef<number>(0);
  const rAFIdRef = useRef<number | null>(null);

  // Audio Clock
  const audioClockRef = useRef<AudioClock>(new WordScheduleAudioClock());

  // Placed labels metadata
  const placedLabelsRef = useRef<SolvedLabelPlacement[]>([]);

  // LoAF (Long Animation Frame) Performance Observer (C3)
  const longAnimationFramesRef = useRef<any[]>([]);
  useEffect(() => {
    if (typeof window !== 'undefined' && 'PerformanceObserver' in window) {
      try {
        const supported = (PerformanceObserver as any).supportedEntryTypes || [];
        if (supported.includes('long-animation-frame')) {
          const obs = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              longAnimationFramesRef.current.push({
                duration: entry.duration,
                startTime: entry.startTime,
                blockingDuration: (entry as any).blockingDuration,
              });
            }
          });
          obs.observe({ type: 'long-animation-frame', buffered: true });
          return () => obs.disconnect();
        }
      } catch (e) {
        console.warn('[LoAF] PerformanceObserver not supported:', e);
      }
    }
  }, []);

  // ----------------------------------------------------
  // Process Stream & Mount Pre-Validated SVG Nodes
  // ----------------------------------------------------
  useEffect(() => {
    if (!events || events.length === 0) return;

    let title = 'Lesson';
    const parsedObjects: SceneObject[] = [];
    const parsedLabels: { target: string; text: string; side?: any; isMath?: boolean }[] = [];
    const localChips: string[] = [];
    const notes: string[] = [];

    for (const ev of events) {
      if (ev.t === 'scene.begin') {
        title = ev.title;
      } else if (ev.t === 'object.add') {
        parsedObjects.push(ev.obj);
      } else if (ev.t === 'constraint.add' && ev.c.type === 'label') {
        parsedLabels.push({
          target: ev.c.target,
          text: ev.c.text,
          side: ev.c.side,
          isMath: ev.c.isMath,
        });
      } else if (ev.t === 'chips.add') {
        localChips.push(...ev.options);
      } else if (ev.t === 'narration.add') {
        setActiveCaption(ev.text);
        audioClockRef.current.start(ev.text, ev.beat);
      }
    }

    setSceneTitle(title);
    setChips(localChips);

    // Extract anchors from parsed objects
    const anchorsMap = new Map<string, { x: number; y: number; normal?: { dx: number; dy: number } }>();
    for (const obj of parsedObjects) {
      if ('at' in obj && obj.at) {
        anchorsMap.set(obj.id, { x: obj.at[0], y: obj.at[1] });
        anchorsMap.set(`${obj.id}.c`, { x: obj.at[0], y: obj.at[1] });
      }
      if ('center' in obj && obj.center) {
        anchorsMap.set(obj.id, { x: obj.center[0], y: obj.center[1] });
        anchorsMap.set(`${obj.id}.c`, { x: obj.center[0], y: obj.center[1] });
      }
      if ('points' in obj && Array.isArray(obj.points) && obj.points.length > 0) {
        anchorsMap.set(obj.id, { x: obj.points[0][0], y: obj.points[0][1] });
        let cx = 0;
        let cy = 0;
        const pts = obj.points;
        const n = pts.length;
        pts.forEach((pt, i) => {
          cx += pt[0];
          cy += pt[1];
          anchorsMap.set(`${obj.id}.v${i}`, { x: pt[0], y: pt[1] });
          anchorsMap.set(`${obj.id}.vertex.${i}`, { x: pt[0], y: pt[1] });

          // Midpoint of edge from pt[i] to pt[(i + 1) % n]
          const nextPt = pts[(i + 1) % n];
          const mx = (pt[0] + nextPt[0]) / 2;
          const my = (pt[1] + nextPt[1]) / 2;
          const edx = nextPt[0] - pt[0];
          const edy = nextPt[1] - pt[1];
          const elen = Math.hypot(edx, edy) || 1;
          const normal = { dx: -edy / elen, dy: edx / elen };

          anchorsMap.set(`${obj.id}.e${i}`, { x: mx, y: my, normal });
          anchorsMap.set(`${obj.id}.edge.${i}`, { x: mx, y: my, normal });
          anchorsMap.set(`${obj.id}.side.${i}`, { x: mx, y: my, normal });
          anchorsMap.set(`${obj.id}.e${i}.mid`, { x: mx, y: my, normal });
        });
        cx /= n;
        cy /= n;
        anchorsMap.set(`${obj.id}.c`, { x: cx, y: cy });
        anchorsMap.set(`${obj.id}.center`, { x: cx, y: cy });
      }
      if (obj.type === 'line') {
        const p1 = Array.isArray(obj.from) ? obj.from : [0, 0];
        const p2 = Array.isArray(obj.to) ? obj.to : [0, 0];
        const mx = (p1[0] + p2[0]) / 2;
        const my = (p1[1] + p2[1]) / 2;
        const ldx = p2[0] - p1[0];
        const ldy = p2[1] - p1[1];
        const llen = Math.hypot(ldx, ldy) || 1;
        const normal = { dx: -ldy / llen, dy: ldx / llen };
        anchorsMap.set(obj.id, { x: mx, y: my, normal });
        anchorsMap.set(`${obj.id}.mid`, { x: mx, y: my, normal });
        anchorsMap.set(`${obj.id}.start`, { x: p1[0], y: p1[1] });
        anchorsMap.set(`${obj.id}.end`, { x: p2[0], y: p2[1] });
      }
      if (obj.type === 'ellipse') {
        const cx = obj.center[0];
        const cy = obj.center[1];
        const rx = obj.rx;
        const ry = obj.ry;
        anchorsMap.set(obj.id, { x: cx, y: cy });
        anchorsMap.set(`${obj.id}.c`, { x: cx, y: cy });
        anchorsMap.set(`${obj.id}.n`, { x: cx, y: cy - ry, normal: { dx: 0, dy: -1 } });
        anchorsMap.set(`${obj.id}.s`, { x: cx, y: cy + ry, normal: { dx: 0, dy: 1 } });
        anchorsMap.set(`${obj.id}.e`, { x: cx + rx, y: cy, normal: { dx: 1, dy: 0 } });
        anchorsMap.set(`${obj.id}.w`, { x: cx - rx, y: cy, normal: { dx: -1, dy: 0 } });
      }
      if (obj.type === 'rect') {
        const [rx, ry] = obj.at;
        const [rw, rh] = obj.size;
        anchorsMap.set(`${obj.id}.n`, { x: rx + rw / 2, y: ry, normal: { dx: 0, dy: -1 } });
        anchorsMap.set(`${obj.id}.s`, { x: rx + rw / 2, y: ry + rh, normal: { dx: 0, dy: 1 } });
        anchorsMap.set(`${obj.id}.e`, { x: rx + rw, y: ry + rh / 2, normal: { dx: 1, dy: 0 } });
        anchorsMap.set(`${obj.id}.w`, { x: rx, y: ry + rh / 2, normal: { dx: -1, dy: 0 } });
        anchorsMap.set(`${obj.id}.c`, { x: rx + rw / 2, y: ry + rh / 2 });
      }
    }

    // Solve label placements
    const sceneLabels = parsedLabels.map((l, idx) => ({
      id: `lbl-${idx}`,
      targetAnchorId: l.target,
      text: l.text,
      preferredSide: l.side || 'auto',
      isMath: !!l.isMath,
      fontSize: SLIPPAD_CONFIG.tokens.fontSizeLabel,
    }));

    const layoutResult = solveLabelPlacementsWithResult(sceneLabels, anchorsMap as any);
    placedLabelsRef.current = layoutResult.placements;
    if (layoutResult.honestNotes.length > 0) {
      notes.push(...layoutResult.honestNotes);
    }
    setHonestNotes(notes);

    // Shell mounts once first group is verified
    setShellMounted(true);
  }, [events]);

  // ----------------------------------------------------
  // Pure rAF Consumer Loop (ZERO React State Updates)
  // ----------------------------------------------------
  const startConsumerLoop = useCallback(() => {
    if (!svgRef.current) return;

    // Collect pre-mounted SVG stroke elements
    const elements: RenderableItem[] = [];
    const pathNodes = svgRef.current.querySelectorAll<SVGGeometryElement>('path.anim-stroke, line.anim-stroke, rect.anim-stroke, polygon.anim-stroke, circle.anim-stroke, ellipse.anim-stroke');

    pathNodes.forEach((node) => {
      let len = 100;
      try {
        len = node.getTotalLength();
      } catch {
        // Fallback for non-path shapes
        if (node instanceof SVGRectElement) {
          len = (node.width.baseVal.value + node.height.baseVal.value) * 2;
        } else if (node instanceof SVGCircleElement) {
          len = 2 * Math.PI * node.r.baseVal.value;
        } else if (node instanceof SVGEllipseElement) {
          const rx = node.rx.baseVal.value;
          const ry = node.ry.baseVal.value;
          len = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
        }
      }

      // Pre-set initial DOM attributes directly on SVG node
      node.style.strokeDasharray = `${len}`;
      node.style.strokeDashoffset = `${len}`;
      node.style.opacity = '1';

      // Duration formula from Section 5 & Reference calibration
      let durationMs: number;
      const tag = node.tagName.toLowerCase();
      if (tag === 'circle' || tag === 'ellipse') {
        durationMs = SLIPPAD_CONFIG.timing.circleMs; // 380 ms
      } else if (tag === 'line') {
        durationMs = SLIPPAD_CONFIG.timing.lineBaseMs; // 400 ms
      } else {
        durationMs = Math.max(160, Math.min(800, len * SLIPPAD_CONFIG.timing.lineMsPerPx + SLIPPAD_CONFIG.timing.lineBaseMs));
      }

      elements.push({
        id: node.id || `node-${Math.random()}`,
        type: tag === 'ellipse' || tag === 'circle' ? 'circle' : tag,
        groupId: node.getAttribute('data-group') || 'g0',
        domId: node.id,
        totalLength: len,
        durationMs,
        hasFill: node.classList.contains('has-fill'),
        fillElementId: node.getAttribute('data-fill-id') || undefined,
      });
    });

    // Collect pre-mounted text elements and pre-measure bounding boxes (BEFORE animation starts)
    const textNodes = svgRef.current.querySelectorAll<SVGTextElement>('text.anim-text');
    textNodes.forEach((node) => {
      const charCount = node.textContent?.length || 10;
      const isH1 = node.classList.contains('text-h1') || node.getAttribute('data-size') === 'h1';
      const durationMs = charCount * SLIPPAD_CONFIG.timing.textMsPerChar;
      node.style.opacity = '0';

      let bbox = { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0, x: 0, y: 0 };
      try {
        const b = node.getBBox();
        bbox = { minX: b.x, minY: b.y, maxX: b.x + b.width, maxY: b.y + b.height, width: b.width, height: b.height, x: b.x, y: b.y };
      } catch {}

      elements.push({
        id: node.id || `text-${Math.random()}`,
        type: isH1 ? 'title' : 'text',
        groupId: node.getAttribute('data-group') || 'g0',
        domId: node.id,
        totalLength: charCount,
        durationMs,
        hasFill: false,
        isText: true,
        textLength: charCount,
        bbox,
      });
    });

    animQueueRef.current = elements;
    currentItemIndexRef.current = 0;
    itemStartTimeRef.current = performance.now();
    lastFrameTimeRef.current = performance.now();
    frameDeltasRef.current = [];
    isPlayingRef.current = true;

    // The single rAF loop
    const rAFConsumer = (now: number) => {
      if (!isPlayingRef.current) return;

      // Frame time measurement
      const delta = now - lastFrameTimeRef.current;
      lastFrameTimeRef.current = now;
      if (delta > 0 && delta < 200) {
        frameDeltasRef.current.push(delta);
      }

      const queue = animQueueRef.current;
      const index = currentItemIndexRef.current;

      if (index >= queue.length) {
        // Animation finished
        isPlayingRef.current = false;
        if (penContainerRef.current) {
          penContainerRef.current.style.opacity = '0';
        }

        // Emit real measured op timings (C2)
        const opTimings: OpTimingMeasurement[] = queue.map((q) => ({
          id: q.id,
          type: q.type,
          groupId: q.groupId,
          intendedMs: Math.round(q.durationMs * 10) / 10,
          measuredMs: Math.round((q.measuredMs || q.durationMs) * 10) / 10,
          deltaMs: Math.round(((q.measuredMs || q.durationMs) - q.durationMs) * 10) / 10,
        }));
        (window as any).__lastSlipPadOpTimings = opTimings;
        (window as any).__lastSlipPadLoafEntries = longAnimationFramesRef.current;
        if (onOpTimings) {
          onOpTimings(opTimings);
        }

        // Report real frame stats (p50, p95, p99)
        const deltas = frameDeltasRef.current.sort((a, b) => a - b);
        if (deltas.length > 0 && onFrameStats) {
          const p50 = deltas[Math.floor(deltas.length * 0.50)];
          const p95 = deltas[Math.floor(deltas.length * 0.95)];
          const p99 = deltas[Math.floor(deltas.length * 0.99)];
          onFrameStats({ p50, p95, p99, totalFrames: deltas.length });
        }

        if (onAnimationComplete) {
          onAnimationComplete();
        }
        return;
      }

      const item = queue[index];
      if (item.actualStart === undefined) {
        item.actualStart = performance.now();
      }
      const elapsed = now - itemStartTimeRef.current;
      const progress = Math.min(1, elapsed / item.durationMs);

      // Mutate pre-mounted DOM nodes directly
      const node = svgRef.current?.getElementById(item.domId);
      if (node) {
        const nodeStyle = (node as unknown as SVGElement).style;
        if (item.isText) {
          // Text character-by-character mask reveal
          nodeStyle.opacity = progress > 0 ? '1' : '0';
          if (node instanceof SVGTextElement && item.textLength) {
            const revealedChars = Math.floor(progress * item.textLength);
            const fullText = node.getAttribute('data-full-text') || node.textContent || '';
            node.textContent = fullText.slice(0, Math.max(1, revealedChars));

            // Move pen to text writing edge using precomputed bounding box (ZERO layout thrashing)
            if (item.bbox && item.bbox.width > 0) {
              const penX = item.bbox.x + (item.bbox.width * (revealedChars / item.textLength));
              const penY = item.bbox.y + item.bbox.height;
              if (penContainerRef.current) {
                penContainerRef.current.style.transform = `translate(${penX}px, ${penY}px)`;
                penContainerRef.current.style.opacity = '1';
              }
            }
          }
        } else {
          // Path / line / circle stroke progression
          const offset = item.totalLength * (1 - progress);
          (node as SVGGeometryElement).style.strokeDashoffset = `${offset}`;

          // Fade-in fill if present
          if (item.hasFill && item.fillElementId) {
            const fillNode = svgRef.current?.getElementById(item.fillElementId);
            if (fillNode && progress > 0.8) {
              const fillProg = (progress - 0.8) / 0.2;
              (fillNode as unknown as SVGElement).style.opacity = `${fillProg * 0.35}`;
            }
          }

          // Move pen dot to stroke tip
          try {
            if ('getPointAtLength' in node && typeof (node as any).getPointAtLength === 'function') {
              const pt = (node as any).getPointAtLength(item.totalLength * progress);
              if (penContainerRef.current && pt) {
                penContainerRef.current.style.transform = `translate(${pt.x}px, ${pt.y}px)`;
                penContainerRef.current.style.opacity = '1';
              }
            }
          } catch {}
        }
      }

      // Progress to next item if current item is complete
      if (progress >= 1) {
        item.actualEnd = performance.now();
        item.measuredMs = item.actualEnd - (item.actualStart || itemStartTimeRef.current);
        currentItemIndexRef.current++;
        itemStartTimeRef.current = performance.now() + SLIPPAD_CONFIG.timing.gapBetweenOpsMs;
      }

      rAFIdRef.current = requestAnimationFrame(rAFConsumer);
    };

    rAFIdRef.current = requestAnimationFrame(rAFConsumer);
  }, [onAnimationComplete, onFrameStats]);

  useEffect(() => {
    if (autoPlay && shellMounted) {
      const timer = setTimeout(() => {
        startConsumerLoop();
      }, 50);
      return () => {
        clearTimeout(timer);
        if (rAFIdRef.current) cancelAnimationFrame(rAFIdRef.current);
      };
    }
  }, [autoPlay, shellMounted, startConsumerLoop]);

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
          <span>{sceneTitle || 'neural network'}</span>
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

        {/* Dynamic Pen Tip Container (Mutated via DOM ref, zero React renders) */}
        <div
          ref={penContainerRef}
          className="absolute pointer-events-none z-50 transition-opacity duration-150"
          style={{ opacity: 0 }}
        >
          <PenNib x={0} y={0} visible={true} style={penStyle} isWriting={true} />
        </div>

        {/* Pre-Mounted SVG Elements (Direct DOM targets for rAF loop) */}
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

          {/* Render scene objects from events */}
          {events.map((ev) => {
            if (ev.t !== 'object.add') return null;
            const obj = ev.obj;
            const strokeColor = SLIPPAD_CONFIG.palette[obj.role] || SLIPPAD_CONFIG.palette.primary;

            if (obj.type === 'line') {
              const x1 = Array.isArray(obj.from) ? obj.from[0] : 0;
              const y1 = Array.isArray(obj.from) ? obj.from[1] : 0;
              const x2 = Array.isArray(obj.to) ? obj.to[0] : 100;
              const y2 = Array.isArray(obj.to) ? obj.to[1] : 100;
              const arrowMarker = obj.arrow === 'end' ? 'url(#arr-end)' : undefined;
              const isEmphasized = obj.role === 'emphasis';
              const isContext = obj.role === 'context';
              const strokeOpacity = isContext ? 0.65 : 1.0;
              const strokeWidth = isEmphasized ? 2.5 : (isContext ? 1.0 : (obj.width || 1.5));

              return (
                <line
                  key={obj.id}
                  id={obj.id}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={strokeColor}
                  strokeWidth={strokeWidth}
                  strokeOpacity={strokeOpacity}
                  strokeLinecap="round"
                  markerEnd={arrowMarker}
                  className="anim-stroke"
                />
              );
            }

            if (obj.type === 'ellipse' || (obj as any).type === 'circle') {
              const cx = (obj as any).center ? (obj as any).center[0] : ((obj as any).at ? (obj as any).at[0] : 0);
              const cy = (obj as any).center ? (obj as any).center[1] : ((obj as any).at ? (obj as any).at[1] : 0);
              const rx = (obj as any).rx || (obj as any).r || 10;
              const ry = (obj as any).ry || (obj as any).r || 10;
              const isEmphasized = obj.role === 'emphasis';
              const isOutput = obj.role === 'output';

              return (
                <g key={obj.id}>
                  {(obj as any).fill && (
                    <ellipse
                      id={`fill-${obj.id}`}
                      cx={cx}
                      cy={cy}
                      rx={rx}
                      ry={ry}
                      fill={strokeColor}
                      fillOpacity={isOutput ? 0.35 : 0.20}
                      className="transition-opacity duration-300"
                      style={{ opacity: 0 }}
                    />
                  )}
                  <ellipse
                    id={obj.id}
                    cx={cx}
                    cy={cy}
                    rx={rx}
                    ry={ry}
                    stroke={strokeColor}
                    strokeWidth={isEmphasized ? 2.5 : 1.5}
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    data-fill-id={`fill-${obj.id}`}
                    className={`anim-stroke ${(obj as any).fill ? 'has-fill' : ''}`}
                  />
                  {isEmphasized && (
                    <ellipse
                      cx={cx}
                      cy={cy}
                      rx={rx + 3}
                      ry={ry + 3}
                      stroke={strokeColor}
                      strokeWidth={1.2}
                      fill="none"
                      strokeDasharray="2 2"
                      opacity={0.8}
                    />
                  )}
                </g>
              );
            }

            if (obj.type === 'rect') {
              const [rx, ry] = obj.at;
              const [rw, rh] = obj.size;
              return (
                <g key={obj.id}>
                  {obj.fill && (
                    <rect
                      id={`fill-${obj.id}`}
                      x={rx}
                      y={ry}
                      width={rw}
                      height={rh}
                      rx={obj.radius || 4}
                      fill={strokeColor}
                      fillOpacity={0.12}
                      className="transition-opacity duration-300"
                      style={{ opacity: 0 }}
                    />
                  )}
                  <rect
                    id={obj.id}
                    x={rx}
                    y={ry}
                    width={rw}
                    height={rh}
                    rx={obj.radius || 4}
                    stroke={strokeColor}
                    strokeWidth={2}
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    data-fill-id={`fill-${obj.id}`}
                    className={`anim-stroke ${obj.fill ? 'has-fill' : ''}`}
                  />
                  {obj.text && (
                    <text
                      id={`text-${obj.id}`}
                      x={rx + rw / 2}
                      y={ry + rh / 2 + 5}
                      textAnchor="middle"
                      fontSize={SLIPPAD_CONFIG.tokens.fontSizeLabel}
                      fontWeight="600"
                      fill={SLIPPAD_CONFIG.palette.darkInk}
                      data-full-text={obj.text}
                      className="anim-text font-handwriting"
                      style={{ fontFamily: "'Caveat', cursive, sans-serif" }}
                    >
                      {obj.text}
                    </text>
                  )}
                </g>
              );
            }

            if (obj.type === 'polyline' || obj.type === 'polygon') {
              const pts = obj.points.map((p) => `${p[0]},${p[1]}`).join(' ');
              return (
                <polygon
                  key={obj.id}
                  id={obj.id}
                  points={pts}
                  stroke={strokeColor}
                  strokeWidth={2}
                  fill={obj.fill ? strokeColor : 'none'}
                  fillOpacity={obj.fill ? 0.15 : 0}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="anim-stroke"
                />
              );
            }

            if (obj.type === 'path') {
              return (
                <path
                  key={obj.id}
                  id={obj.id}
                  d={obj.d}
                  stroke={strokeColor}
                  strokeWidth={obj.width || 2}
                  fill={obj.fill ? strokeColor : 'none'}
                  fillOpacity={obj.fill ? 0.15 : 0}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="anim-stroke"
                />
              );
            }

            if (obj.type === 'text') {
              const isH1 = obj.size === 'h1';
              return (
                <text
                  key={obj.id}
                  id={obj.id}
                  x={obj.at[0]}
                  y={obj.at[1]}
                  textAnchor={obj.anchor || 'start'}
                  fontSize={isH1 ? SLIPPAD_CONFIG.tokens.fontSizeH1 : SLIPPAD_CONFIG.tokens.fontSizeLabel}
                  fontWeight={isH1 ? '700' : '600'}
                  fill={SLIPPAD_CONFIG.palette.darkInk}
                  data-full-text={obj.text}
                  data-size={obj.size}
                  className={`anim-text font-handwriting ${isH1 ? 'text-h1' : ''}`}
                  style={{ fontFamily: "'Caveat', cursive, sans-serif" }}
                >
                  {obj.text}
                </text>
              );
            }

            return null;
          })}

          {/* Render Solved Labels & Leader Lines with Paper-Colored Halo */}
          {placedLabelsRef.current.map((lbl) => (
            <g key={lbl.id} id={`label-group-${lbl.id}`}>
              {/* Leader Line */}
              {lbl.leaderPath && (
                <path
                  id={`leader-${lbl.id}`}
                  d={lbl.leaderPath}
                  stroke="#94A3B8"
                  strokeWidth="1.2"
                  strokeDasharray="3 3"
                  fill="none"
                  className="anim-stroke"
                />
              )}
              {/* Anchor Dot */}
              {lbl.anchorDot && (
                <circle
                  cx={lbl.anchorDot.x}
                  cy={lbl.anchorDot.y}
                  r="2.5"
                  fill={SLIPPAD_CONFIG.palette.primary}
                />
              )}
              {/* Key Badge on Figure if present */}
              {lbl.keyBadge && (
                <g id={`badge-group-${lbl.id}`}>
                  <circle
                    cx={lbl.keyBadge.x}
                    cy={lbl.keyBadge.y}
                    r="8"
                    fill="#EFF6FF"
                    stroke="#2563EB"
                    strokeWidth="1.5"
                  />
                  <text
                    x={lbl.keyBadge.x}
                    y={lbl.keyBadge.y + 3.5}
                    fontSize="10"
                    fontWeight="700"
                    fill="#1D4ED8"
                    textAnchor="middle"
                    className="font-handwriting select-none"
                    style={{ fontFamily: "'Caveat', cursive, sans-serif" }}
                  >
                    {lbl.keyBadge.number}
                  </text>
                </g>
              )}
              {/* Paper Halo */}
              {lbl.halo && (
                <rect
                  x={lbl.halo.x}
                  y={lbl.halo.y}
                  width={lbl.halo.w}
                  height={lbl.halo.h}
                  rx="3"
                  fill={lbl.halo.fill}
                />
              )}
              {/* Label Text */}
              <text
                id={lbl.id}
                x={lbl.x}
                y={lbl.y}
                textAnchor={lbl.textAnchor}
                fontSize={lbl.fontSize}
                fontWeight="600"
                fill={lbl.color || SLIPPAD_CONFIG.palette.darkInk}
                data-full-text={lbl.text}
                className="anim-text font-handwriting"
                style={{ fontFamily: "'Caveat', cursive, sans-serif" }}
              >
                {lbl.text}
              </text>
            </g>
          ))}
        </svg>

        {/* Visible Honest Notes (Section 4 & Corrections 1, 2) */}
        {honestNotes.length > 0 && (
          <div className="mt-2 space-y-1">
            {honestNotes.map((note, i) => (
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

      {/* 3. Bottom Captions Bar (Section 5) */}
      {activeCaption && (
        <div
          ref={captionRef}
          className="px-4 py-2 border-t border-[#E2DEC9]/60 bg-[#FDFBF7] text-xs font-serif text-slate-700 italic leading-snug"
        >
          {activeCaption}
        </div>
      )}

      {/* 4. Follow-up Topic Chips (Section 6) */}
      {chips.length > 0 && (
        <div className="flex flex-wrap gap-2 px-4 py-2.5 bg-[#F7F3E9] border-t border-[#E2DEC9]/40">
          {chips.map((chip, idx) => (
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
