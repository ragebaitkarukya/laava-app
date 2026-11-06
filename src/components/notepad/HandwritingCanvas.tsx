import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { SlipPadContent, DiagramNode } from '../../lib/slippad-service';
import { PenNib } from './PenNib';
import { PythagoreanSketch } from './PythagoreanSketch';
import { RotateCcw, FastForward } from 'lucide-react';

interface HandwritingCanvasProps {
  content: SlipPadContent;
  className?: string;
  autoPlay?: boolean;
}

/**
 * Generate a rough, hand-drawn wobbly path for a rectangle to simulate human sketching.
 */
function generateSketchBoxPath(x: number, y: number, w: number, h: number, seed: number = 0): string {
  const j1 = ((seed * 13) % 5) - 2.5;
  const j2 = (((seed + 1) * 17) % 5) - 2.5;
  const j3 = (((seed + 2) * 19) % 5) - 2.5;
  const j4 = (((seed + 3) * 23) % 5) - 2.5;
  const r = 6;

  return `
    M ${x + r} ${y + j1}
    Q ${x + w / 2} ${y - 1} ${x + w - r} ${y + j2}
    Q ${x + w} ${y + r} ${x + w + j3} ${y + h - r}
    Q ${x + w / 2} ${y + h + 1} ${x + r} ${y + h + j4}
    Q ${x} ${y + h - r} ${x + j1} ${y + r}
    Z
  `.replace(/\s+/g, ' ').trim();
}

/**
 * Generate a hand-drawn sketched arrow between two nodes.
 */
function generateArrowPath(fromNode: DiagramNode, toNode: DiagramNode): { linePath: string; headPath: string; midX: number; midY: number } {
  const fromCenterX = fromNode.x + fromNode.w / 2;
  const fromBottomY = fromNode.y + fromNode.h;

  const toCenterX = toNode.x + toNode.w / 2;
  const toTopY = toNode.y;

  const midX = (fromCenterX + toCenterX) / 2 + 6;
  const midY = (fromBottomY + toTopY) / 2;

  const linePath = `M ${fromCenterX} ${fromBottomY} Q ${midX} ${midY} ${toCenterX} ${toTopY}`;

  const headSize = 6;
  const headPath = `
    M ${toCenterX - headSize} ${toTopY - headSize * 1.4}
    Q ${toCenterX} ${toTopY - 1} ${toCenterX} ${toTopY}
    Q ${toCenterX} ${toTopY - 1} ${toCenterX + headSize} ${toTopY - headSize * 1.4}
  `.replace(/\s+/g, ' ').trim();

  return { linePath, headPath, midX, midY };
}

export const HandwritingCanvas: React.FC<HandwritingCanvasProps> = ({
  content,
  className = '',
  autoPlay = true,
}) => {
  const { title, subtitle, contextTag, nodes, arrows, handwrittenNotes, marginDoodle, dateStr, diagramType } = content;

  const isPythagorean =
    diagramType === 'geometry-pythagorean' ||
    /(pythagor|a\^2\s*\+\s*b\^2|hypotenuse)/i.test(title + ' ' + subtitle);

  // Ink Color
  const [inkColor, setInkColor] = useState<string>('#1E3A8A'); // Classic Fountain Blue
  const [isInstant, setIsInstant] = useState(false);

  // Animation progress states
  const [titleChars, setTitleChars] = useState(autoPlay ? 0 : title.length);
  const [subtitleChars, setSubtitleChars] = useState(autoPlay ? 0 : (subtitle?.length || 0));
  const [diagramProgress, setDiagramProgress] = useState(autoPlay ? 0 : 1);
  const [stepsChars, setStepsChars] = useState<number[]>(
    autoPlay ? handwrittenNotes.map(() => 0) : handwrittenNotes.map((n) => n.length)
  );
  const [doodleVisible, setDoodleVisible] = useState(!autoPlay);
  const [isAnimating, setIsAnimating] = useState(autoPlay);

  // Pen nib position
  const [pen, setPen] = useState<{ x: number; y: number; visible: boolean; isWriting: boolean }>({
    x: 50,
    y: 50,
    visible: autoPlay,
    isWriting: autoPlay,
  });

  const animTimerRef = useRef<number | null>(null);

  // Reset and play writing animation from scratch
  const playAnimation = useCallback(() => {
    if (animTimerRef.current) cancelAnimationFrame(animTimerRef.current);

    setTitleChars(0);
    setSubtitleChars(0);
    setDiagramProgress(0);
    setStepsChars(handwrittenNotes.map(() => 0));
    setDoodleVisible(false);
    setIsAnimating(true);
    setPen({ x: 50, y: 55, visible: true, isWriting: true });

    const totalTitle = title.length;
    const totalSub = subtitle?.length || 0;
    const totalNotes = handwrittenNotes.length;

    let startTime: number | null = null;
    const TITLE_DUR = 600;
    const SUB_DUR = 400;
    const DIAG_DUR = 1800;
    const STEPS_DUR = 1400;

    const frame = (now: number) => {
      if (!startTime) startTime = now;
      const elapsed = now - startTime;

      if (elapsed < TITLE_DUR) {
        // Phase 1: Title
        const p = elapsed / TITLE_DUR;
        const currentChars = Math.min(totalTitle, Math.floor(p * totalTitle));
        setTitleChars(currentChars);
        setPen({
          x: Math.min(320, 50 + currentChars * 13),
          y: 58,
          visible: true,
          isWriting: true,
        });
        animTimerRef.current = requestAnimationFrame(frame);
      } else if (elapsed < TITLE_DUR + SUB_DUR) {
        // Phase 2: Subtitle
        setTitleChars(totalTitle);
        const subElapsed = elapsed - TITLE_DUR;
        const p = subElapsed / SUB_DUR;
        const currentChars = Math.min(totalSub, Math.floor(p * totalSub));
        setSubtitleChars(currentChars);
        setPen({
          x: Math.min(300, 50 + currentChars * 8),
          y: 84,
          visible: true,
          isWriting: true,
        });
        animTimerRef.current = requestAnimationFrame(frame);
      } else if (elapsed < TITLE_DUR + SUB_DUR + DIAG_DUR) {
        // Phase 3: Diagram Real-Time Curves & Strokes
        setTitleChars(totalTitle);
        setSubtitleChars(totalSub);
        const diagElapsed = elapsed - (TITLE_DUR + SUB_DUR);
        const p = Math.min(1, diagElapsed / DIAG_DUR);
        setDiagramProgress(p);

        if (isPythagorean) {
          // Diagram SVG origin offset on canvas: left ~28px, top ~132px (scale ~1.14)
          const ox = 28;
          const oy = 132;
          const s = 1.14;

          let sx = 112;
          let sy = 112;

          if (p < 0.15) {
            // Leg a (C to A)
            const sub = p / 0.15;
            sx = 112 + 60 * sub;
            sy = 112;
          } else if (p < 0.25) {
            // Leg b (C to B)
            const sub = (p - 0.15) / 0.10;
            sx = 112;
            sy = 112 - 45 * sub;
          } else if (p < 0.35) {
            // Hypotenuse c (B to A)
            const sub = (p - 0.25) / 0.10;
            sx = 112 + 60 * sub;
            sy = 67 + 45 * sub;
          } else if (p < 0.50) {
            // Square a perimeter
            const sub = (p - 0.35) / 0.15;
            sx = 172;
            sy = 112 + 60 * sub;
          } else if (p < 0.65) {
            // Square c perimeter
            const sub = (p - 0.50) / 0.15;
            sx = 112 + 105 * sub;
            sy = 7 + 45 * sub;
          } else {
            // Theorem Proof Card on right side
            const sub = (p - 0.65) / 0.35;
            sx = 255 + 60 * sub;
            sy = 50 + 65 * sub;
          }

          setPen({
            x: Math.round(ox + sx * s),
            y: Math.round(oy + sy * s),
            visible: true,
            isWriting: true,
          });
        } else {
          setPen({
            x: 180 + Math.sin(p * Math.PI * 4) * 60,
            y: 180 + p * 80,
            visible: true,
            isWriting: true,
          });
        }

        animTimerRef.current = requestAnimationFrame(frame);
      } else if (elapsed < TITLE_DUR + SUB_DUR + DIAG_DUR + STEPS_DUR) {
        // Phase 4: Handwritten Steps
        setTitleChars(totalTitle);
        setSubtitleChars(totalSub);
        setDiagramProgress(1);
        const stepsElapsed = elapsed - (TITLE_DUR + SUB_DUR + DIAG_DUR);
        const p = stepsElapsed / STEPS_DUR;

        const currentStepIndex = Math.min(totalNotes - 1, Math.floor(p * totalNotes));
        const stepProgress = (p * totalNotes) - currentStepIndex;

        setStepsChars(
          handwrittenNotes.map((note, idx) => {
            if (idx < currentStepIndex) return note.length;
            if (idx === currentStepIndex) return Math.floor(stepProgress * note.length);
            return 0;
          })
        );

        setPen({
          x: Math.min(360, 50 + stepProgress * 280),
          y: 375 + currentStepIndex * 34,
          visible: true,
          isWriting: true,
        });

        animTimerRef.current = requestAnimationFrame(frame);
      } else {
        // Finished
        setTitleChars(totalTitle);
        setSubtitleChars(totalSub);
        setDiagramProgress(1);
        setStepsChars(handwrittenNotes.map((n) => n.length));
        setDoodleVisible(true);
        setIsAnimating(false);
        setPen((prev) => ({ ...prev, visible: false, isWriting: false }));
      }
    };

    animTimerRef.current = requestAnimationFrame(frame);
  }, [title, subtitle, handwrittenNotes]);

  useEffect(() => {
    if (autoPlay && !isInstant) {
      playAnimation();
    } else {
      setTitleChars(title.length);
      setSubtitleChars(subtitle?.length || 0);
      setDiagramProgress(1);
      setStepsChars(handwrittenNotes.map((n) => n.length));
      setDoodleVisible(true);
      setIsAnimating(false);
      setPen((prev) => ({ ...prev, visible: false }));
    }

    return () => {
      if (animTimerRef.current) cancelAnimationFrame(animTimerRef.current);
    };
  }, [autoPlay, isInstant, playAnimation, title, subtitle, handwrittenNotes]);

  // Diagram Node Map for general flowcharts
  const nodeMap = useMemo(() => {
    const map = new Map<string, DiagramNode>();
    nodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [nodes]);

  const maxNodeY = useMemo(() => {
    if (nodes.length === 0) return 220;
    return Math.max(...nodes.map((n) => n.y + n.h)) + 30;
  }, [nodes]);

  const handleSkipToFinish = () => {
    if (animTimerRef.current) cancelAnimationFrame(animTimerRef.current);
    setIsInstant(true);
    setTitleChars(title.length);
    setSubtitleChars(subtitle?.length || 0);
    setDiagramProgress(1);
    setStepsChars(handwrittenNotes.map((n) => n.length));
    setDoodleVisible(true);
    setIsAnimating(false);
    setPen((prev) => ({ ...prev, visible: false }));
  };

  return (
    <div
      data-testid="handwritten-canvas"
      className={`relative w-full h-full p-4 sm:p-5 flex flex-col gap-2.5 overflow-y-auto select-none ${className}`}
      style={{
        fontFamily: "'Caveat', 'Cedarville Cursive', 'Kalam', cursive",
        // Classic notebook horizontal blue-gray ruled lines aligned with writing
        backgroundImage: `
          repeating-linear-gradient(
            to bottom,
            transparent,
            transparent 27px,
            rgba(180, 195, 215, 0.22) 28px
          )
        `,
        backgroundPosition: '0 40px',
      }}
    >
      {/* ── Classic Red Vertical Margin Line (Left side) ── */}
      <div
        className="absolute top-0 bottom-0 pointer-events-none"
        style={{
          left: '38px',
          width: '1px',
          backgroundColor: 'rgba(235, 120, 120, 0.45)',
        }}
      />

      {/* ── Active Real-Time Fountain Pen Nib ── */}
      <PenNib
        x={pen.x}
        y={pen.y}
        visible={pen.visible}
        inkColor={inkColor}
        isWriting={pen.isWriting}
      />

      {/* ── Action Toolbar (Replay, Ink Colors, Speed) ── */}
      <div className="flex items-center justify-between text-xs tracking-wider border-b border-[#D6CEBE]/60 pb-2 shrink-0">
        <div className="flex items-center gap-2 pl-3">
          <span className="font-mono text-[10px] uppercase tracking-widest text-[#7C6F57]">
            {contextTag || 'Living Notes'}
          </span>
          <span className="text-[#9CA3AF]">•</span>
          <span className="font-mono text-[10px] text-[#8C8270]">{dateStr}</span>
        </div>

        {/* Ink & Animation Controls */}
        <div className="flex items-center gap-1.5 z-20">
          {/* Ink Color Selector */}
          <div className="flex items-center gap-1 mr-2 px-1.5 py-0.5 rounded-full bg-black/5 border border-black/5">
            {[
              { id: 'blue', color: '#1E3A8A', title: 'Fountain Blue' },
              { id: 'black', color: '#18181B', title: 'Carbon Black' },
              { id: 'sepia', color: '#7C2D12', title: 'Sepia Chestnut' },
            ].map((ink) => (
              <button
                key={ink.id}
                onClick={() => setInkColor(ink.color)}
                title={ink.title}
                className={`w-3.5 h-3.5 rounded-full transition-transform cursor-pointer ${
                  inkColor === ink.color ? 'scale-125 ring-1 ring-black/40 ring-offset-1' : 'opacity-70 hover:opacity-100'
                }`}
                style={{ backgroundColor: ink.color }}
              />
            ))}
          </div>

          {/* Replay Hand Drawing Button */}
          <button
            onClick={playAnimation}
            title="Replay Hand Drawing from Scratch"
            className="flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono text-[#5C5346] hover:bg-black/5 hover:text-black transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3 h-3 text-[#C45E3B]" />
            <span className="hidden sm:inline">Replay</span>
          </button>

          {/* Skip / Instant Button */}
          {isAnimating && (
            <button
              onClick={handleSkipToFinish}
              title="Skip to Finished Note"
              className="flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono text-[#5C5346] hover:bg-black/5 transition-colors cursor-pointer"
            >
              <FastForward className="w-3 h-3 text-neutral-500" />
              <span className="hidden sm:inline">Instant</span>
            </button>
          )}
        </div>
      </div>

      {/* ── 1. Hand-Lettered Main Title in Cursive ── */}
      <div className="flex flex-col gap-1 pl-3 shrink-0">
        <h2
          className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight min-h-[2.2rem] transition-colors"
          style={{
            fontFamily: "'Cedarville Cursive', 'Caveat', cursive",
            color: inkColor,
          }}
        >
          {title.slice(0, titleChars)}
          {titleChars < title.length && <span className="opacity-40">|</span>}
        </h2>

        {/* Real-time Hand-Drawn Wavy Underline */}
        <svg className="w-36 h-2 -mt-1" viewBox="0 0 140 8" fill="none">
          <path
            d="M 2 4 Q 35 1 70 5 T 138 4"
            stroke="#C45E3B"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeDasharray="140"
            strokeDashoffset={titleChars > 0 ? Math.max(0, 140 - (titleChars / title.length) * 140) : 140}
          />
        </svg>

        {/* Handwritten Subtitle / Core Thesis */}
        {subtitle && (
          <p
            className="text-base sm:text-lg leading-snug font-normal mt-0.5 min-h-[1.5rem]"
            style={{
              fontFamily: "'Caveat', cursive",
              color: '#374151',
            }}
          >
            {subtitle.slice(0, subtitleChars)}
          </p>
        )}
      </div>

      {/* ── 2. Real Curves & Vector Strokes Diagram Section ── */}
      <div className="relative w-full my-1 rounded-xl bg-[#F6F1E5]/45 border border-[#E3DCCE]/60 p-2 overflow-hidden shadow-2xs shrink-0">
        <span className="absolute top-2 right-3 font-mono text-[9px] uppercase tracking-widest text-[#9C927F] z-10">
          {isPythagorean ? 'Geometric Proof Sketch' : 'Hand-Sketched Map'}
        </span>

        {isPythagorean ? (
          /* Specialized Animated Pythagorean Theorem Geometry */
          <PythagoreanSketch
            strokeProgress={diagramProgress}
            inkColor={inkColor}
          />
        ) : (
          /* General Procedural Flowchart Diagram with Animated Strokes */
          <svg
            className="w-full shrink-0"
            style={{ minHeight: `${maxNodeY}px`, height: `${maxNodeY}px` }}
            viewBox={`0 0 380 ${maxNodeY}`}
          >
            {/* Draw Arrows First */}
            {arrows.map((arr, idx) => {
              const fromN = nodeMap.get(arr.from);
              const toN = nodeMap.get(arr.to);
              if (!fromN || !toN) return null;

              const { linePath, headPath, midX, midY } = generateArrowPath(fromN, toN);

              return (
                <g key={`arrow-${idx}`} opacity={diagramProgress > 0.4 ? 1 : 0}>
                  <path
                    d={linePath}
                    fill="none"
                    stroke={inkColor}
                    strokeWidth="1.8"
                    strokeDasharray="4 2"
                    strokeLinecap="round"
                    opacity="0.8"
                  />
                  <path
                    d={headPath}
                    fill="none"
                    stroke={inkColor}
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {arr.label && diagramProgress > 0.6 && (
                    <text
                      x={midX}
                      y={midY}
                      fill="#64748B"
                      fontSize="12"
                      fontFamily="'Caveat', cursive"
                      textAnchor="middle"
                      className="bg-white px-1 select-none"
                    >
                      {arr.label}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Draw Boxes and Labels */}
            {nodes.map((node, idx) => {
              const path = generateSketchBoxPath(node.x, node.y, node.w, node.h, idx);
              const isRevealed = diagramProgress >= (idx + 1) / (nodes.length + 1);

              return (
                <g key={node.id} opacity={isRevealed ? 1 : 0} className="transition-opacity duration-300">
                  <path
                    d={path}
                    fill="#FFFDF9"
                    stroke="#2D3748"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    filter="drop-shadow(0 1px 2px rgba(0,0,0,0.06))"
                  />
                  <path
                    d={generateSketchBoxPath(node.x - 0.5, node.y + 0.5, node.w, node.h, idx + 7)}
                    fill="none"
                    stroke="#2D3748"
                    strokeWidth="0.8"
                    opacity="0.4"
                    strokeLinecap="round"
                  />
                  <text
                    x={node.x + node.w / 2}
                    y={node.y + node.h / 2 + 5}
                    textAnchor="middle"
                    fill={inkColor}
                    fontSize="15"
                    fontWeight="600"
                    fontFamily="'Caveat', cursive"
                  >
                    {node.label}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>

      {/* ── 3. Handwritten Step-by-Step Notes (Ruled Line Flow) ── */}
      {handwrittenNotes.length > 0 && (
        <div className="flex flex-col gap-2 mt-1 pl-3 shrink-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-widest text-[#84755F]">
              Step-by-Step Intuition & Takeaways
            </span>
            <div className="flex-1 border-t border-dashed border-[#D6CEBE]" />
          </div>

          <div className="flex flex-col gap-2.5">
            {handwrittenNotes.map((note, i) => {
              const currentChars = stepsChars[i] || 0;
              if (currentChars === 0 && isAnimating) return null;

              return (
                <div key={i} className="flex items-start gap-2.5 leading-snug">
                  {/* Organic circular hand-drawn ink bullet */}
                  <span
                    className="text-lg select-none leading-none mt-0.5"
                    style={{ color: '#C45E3B' }}
                  >
                    •
                  </span>
                  <span
                    className="text-lg font-normal leading-relaxed transition-colors"
                    style={{
                      fontFamily: "'Caveat', cursive",
                      color: currentChars < note.length ? inkColor : '#1F2937',
                    }}
                  >
                    {note.slice(0, currentChars)}
                    {currentChars < note.length && <span className="opacity-40">|</span>}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── 4. Margin Washi Tape Sticky Doodle ── */}
      {marginDoodle && doodleVisible && (
        <div className="mt-auto pt-3 flex justify-end pl-3 shrink-0">
          <div className="relative px-3.5 py-1.5 rounded-sm bg-[#FFF8CC] border border-[#E6DC99] text-[#7A6E24] text-sm transform rotate-[-1.5deg] shadow-xs max-w-[280px]">
            {/* Washi tape strip on top */}
            <div className="absolute -top-2 left-6 w-12 h-3.5 bg-amber-200/50 transform -rotate-2" />
            <span className="font-bold mr-1">✎</span>
            <span style={{ fontFamily: "'Caveat', cursive", fontSize: '15px' }}>
              {marginDoodle}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
