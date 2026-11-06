import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { SlipPadContent, DiagramNode } from '../../lib/slippad-service';
import { PenNib } from './PenNib';
import { DynamicSvgSketch } from './DynamicSvgSketch';
import { RotateCcw, FastForward, HelpCircle, Undo2, Redo2, Sliders } from 'lucide-react';

interface HandwritingCanvasProps {
  content: SlipPadContent;
  className?: string;
  autoPlay?: boolean;
  onSelectClarification?: (choice: string) => void;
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
  onSelectClarification,
}) => {
  const { title, subtitle, contextTag, nodes, arrows, handwrittenNotes, clarification, marginDoodle, dateStr } = content;

  // Ink Color
  const [inkColor, setInkColor] = useState<string>('#1E3A8A'); // Classic Fountain Blue
  const [isInstant, setIsInstant] = useState(false);

  // Phase 6 Interactive Canvas State: Quiz mode, Scrubber, Undo/Redo & Tap-to-Edit
  const [quizMode, setQuizMode] = useState(false);
  const [showScrubber, setShowScrubber] = useState(false);
  const [currentSvg, setCurrentSvg] = useState(content.sketchSvg || '');
  const [undoStack, setUndoStack] = useState<{ description: string; undo: string; redo: string }[]>([]);
  const [redoStack, setRedoStack] = useState<{ description: string; undo: string; redo: string }[]>([]);

  useEffect(() => {
    setCurrentSvg(content.sketchSvg || '');
  }, [content.sketchSvg]);

  const handleUpdateText = useCallback((oldText: string, newText: string) => {
    setCurrentSvg((prevSvg) => {
      const nextSvg = prevSvg.replace(new RegExp(`(<text[^>]*>)${oldText}(<\\/text>)`, 'g'), `$1${newText}$2`);
      setUndoStack((prev) => [...prev, { description: `Rename "${oldText}" to "${newText}"`, undo: prevSvg, redo: nextSvg }]);
      setRedoStack([]);
      return nextSvg;
    });
  }, []);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const lastCmd = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, lastCmd]);
    setCurrentSvg(lastCmd.undo);
  }, [undoStack]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const nextCmd = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, nextCmd]);
    setCurrentSvg(nextCmd.redo);
  }, [redoStack]);

  const handleScrub = (val: number) => {
    if (animTimerRef.current) cancelAnimationFrame(animTimerRef.current);
    setIsAnimating(false);
    setDiagramProgress(val);
    setTitleChars(Math.floor(val * title.length));
    setSubtitleChars(Math.floor(val * (subtitle?.length || 0)));
    setStepsChars(handwrittenNotes.map((n) => Math.floor(val * n.length)));
    setDoodleVisible(val >= 0.95);
  };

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

  // Track diagram pen coordinates reported by DynamicSvgSketch
  const diagramPenRef = useRef<{ x: number; y: number; visible: boolean }>({ x: 50, y: 50, visible: false });

  const handleSketchPenMove = useCallback((coords: { x: number; y: number; visible: boolean }) => {
    diagramPenRef.current = coords;
  }, []);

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

        if (content.sketchSvg) {
          // Dynamic AI vector drawing coordinate tracking
          const dPos = diagramPenRef.current;
          setPen({
            x: Math.round(24 + dPos.x * 1.15),
            y: Math.round(130 + dPos.y * 1.15),
            visible: dPos.visible,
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
        fontFamily: "'Kalam', 'Caveat', cursive",
        backgroundColor: '#FFFFFF',
        // Classic notebook horizontal light ruled lines aligned with writing
        backgroundImage: `
          repeating-linear-gradient(
            to bottom,
            transparent,
            transparent 27px,
            rgba(229, 231, 235, 0.55) 28px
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
          backgroundColor: 'rgba(239, 68, 68, 0.22)',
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
      <div className="flex items-center justify-between text-xs tracking-wider border-b border-[#F3F4F6] pb-2 shrink-0">
        <div className="flex items-center gap-2 pl-3">
          <span className="font-mono text-[10px] uppercase tracking-widest text-[#6B7280]">
            {contextTag || 'Note Slip'}
          </span>
          <span className="text-[#D1D5DB]">•</span>
          <span className="font-mono text-[10px] text-[#9CA3AF]">{dateStr}</span>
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

          {/* Undo / Redo Buttons */}
          {undoStack.length > 0 && (
            <button
              onClick={handleUndo}
              title={`Undo: ${undoStack[undoStack.length - 1].description}`}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-mono text-[#5C5346] hover:bg-black/5 cursor-pointer"
            >
              <Undo2 className="w-3 h-3" />
            </button>
          )}
          {redoStack.length > 0 && (
            <button
              onClick={handleRedo}
              title={`Redo: ${redoStack[redoStack.length - 1].description}`}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-mono text-[#5C5346] hover:bg-black/5 cursor-pointer"
            >
              <Redo2 className="w-3 h-3" />
            </button>
          )}

          {/* Quiz Mode (Layer Toggle) */}
          <button
            onClick={() => setQuizMode(!quizMode)}
            title="Toggle Quiz Mode (Hide/Reveal Labels)"
            className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono transition-colors cursor-pointer ${
              quizMode ? 'bg-amber-100 text-amber-800 font-bold border border-amber-300' : 'text-[#5C5346] hover:bg-black/5'
            }`}
          >
            <HelpCircle className="w-3 h-3" />
            <span className="hidden sm:inline">Quiz</span>
          </button>

          {/* Step Scrubber Toggle */}
          <button
            onClick={() => setShowScrubber(!showScrubber)}
            title="Toggle Step Scrubber"
            className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono transition-colors cursor-pointer ${
              showScrubber ? 'bg-black/10 text-black font-bold' : 'text-[#5C5346] hover:bg-black/5'
            }`}
          >
            <Sliders className="w-3 h-3" />
            <span className="hidden sm:inline">Scrub</span>
          </button>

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

      {/* Step Scrubber Slider Bar */}
      {showScrubber && (
        <div className="flex items-center gap-3 px-4 py-1.5 bg-black/[0.03] border-y border-black/5 animate-in fade-in duration-200">
          <span className="text-[10px] font-mono text-neutral-500 shrink-0">Step Scrubber:</span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={diagramProgress}
            onChange={(e) => handleScrub(parseFloat(e.target.value))}
            className="flex-1 h-1 bg-black/20 rounded-lg appearance-none cursor-pointer accent-[#1E3A8A]"
          />
          <span className="text-[10px] font-mono text-neutral-700 font-bold shrink-0">
            {Math.round(diagramProgress * 100)}%
          </span>
        </div>
      )}

      {/* ── 1. Hand-Lettered Main Title in Crisp Handwriting ── */}
      <div className="flex flex-col gap-1 pl-3 shrink-0">
        <h2
          className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight min-h-[2.2rem] transition-colors"
          style={{
            fontFamily: "'Caveat', 'Kalam', cursive",
            fontWeight: 700,
            color: inkColor,
          }}
        >
          {title.slice(0, titleChars)}
          {titleChars < title.length && <span className="opacity-40">|</span>}
        </h2>

        {/* Real-time Hand-Drawn Wavy Underline */}
        <svg className="w-40 h-2 -mt-1" viewBox="0 0 160 8" fill="none">
          <path
            d="M 2 4 Q 40 1 80 5 T 158 4"
            stroke="#C45E3B"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeDasharray="160"
            strokeDashoffset={titleChars > 0 ? Math.max(0, 160 - (titleChars / title.length) * 160) : 160}
          />
        </svg>

        {/* Handwritten Subtitle / Core Principle */}
        {subtitle && (
          <p
            className="text-base sm:text-lg leading-snug font-normal mt-0.5 min-h-[1.5rem]"
            style={{
              fontFamily: "'Kalam', 'Caveat', cursive",
              fontWeight: 400,
              color: '#374151',
            }}
          >
            {subtitle.slice(0, subtitleChars)}
          </p>
        )}
      </div>

      {/* ── 2. Real Curves & Vector Strokes Diagram Section (Directly on Paper) ── */}
      <div className="relative w-full my-1 overflow-visible shrink-0">
        {content.sketchSvg ? (
          /* Universal Dynamic AI SVG Sketch */
          <DynamicSvgSketch
            svgMarkup={currentSvg || content.sketchSvg}
            strokeProgress={diagramProgress}
            inkColor={inkColor}
            onPenPosition={handleSketchPenMove}
            quizMode={quizMode}
            onUpdateText={handleUpdateText}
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
                      fontFamily="'Kalam', 'Caveat', cursive"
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
                    fontFamily="'Kalam', 'Caveat', cursive"
                  >
                    {node.label}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>

      {/* ── 3. Detailed Handwritten Step-by-Step Derivations ── */}
      {handwrittenNotes.length > 0 && (
        <div className="flex flex-col gap-2 mt-1 pl-3 shrink-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-widest text-[#6B7280]">
              Step-by-Step Derivation & Key Takeaways
            </span>
            <div className="flex-1 border-t border-dashed border-[#E5E7EB]" />
          </div>

          <div className="flex flex-col gap-2.5">
            {handwrittenNotes.map((note, i) => {
              const currentChars = stepsChars[i] || 0;
              if (currentChars === 0 && isAnimating) return null;

              return (
                <div key={i} className="flex items-start gap-2.5 leading-snug">
                  {/* Clean numbered handwriting badge */}
                  <span
                    className="text-xs font-bold font-mono px-1.5 py-0.5 rounded bg-neutral-100 text-[#1D1D1D] select-none mt-0.5 shrink-0"
                  >
                    {i + 1}
                  </span>
                  <span
                    className="text-base sm:text-lg font-normal leading-relaxed transition-colors"
                    style={{
                      fontFamily: "'Kalam', 'Caveat', cursive",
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

      {/* ── 4. Clarification Protocol (Interactive Chips if Ambiguous or Deepening) ── */}
      {clarification && doodleVisible && (
        <div className="flex flex-col gap-2 mt-2 p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] shrink-0 ml-3">
          <div className="flex items-center gap-1.5 text-xs text-[#64748B] font-mono uppercase tracking-wider">
            <span>❓ Explore Further / Clarification</span>
          </div>
          <p
            className="text-base sm:text-lg text-[#1E293B] font-normal leading-snug"
            style={{ fontFamily: "'Kalam', 'Caveat', cursive" }}
          >
            {clarification.question}
          </p>
          <div className="flex flex-wrap gap-1.5 mt-1">
            {clarification.options.map((opt, idx) => (
              <button
                key={idx}
                onClick={() => onSelectClarification?.(opt)}
                className="px-2.5 py-1 rounded-full text-xs font-medium bg-white hover:bg-[#1D1D1D] hover:text-white border border-[#E2E8F0] text-[#334155] transition-all cursor-pointer shadow-xs font-sans"
              >
                {opt}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── 5. Margin Washi Tape Sticky Doodle ── */}
      {marginDoodle && doodleVisible && (
        <div className="mt-auto pt-3 flex justify-end pl-3 shrink-0">
          <div className="relative px-3.5 py-1.5 rounded-sm bg-[#FFF8CC] border border-[#E6DC99] text-[#7A6E24] text-sm transform rotate-[-1.5deg] shadow-xs max-w-[280px]">
            {/* Washi tape strip on top */}
            <div className="absolute -top-2 left-6 w-12 h-3.5 bg-amber-200/50 transform -rotate-2" />
            <span className="font-bold mr-1">✎</span>
            <span style={{ fontFamily: "'Caveat', cursive", fontSize: '15px', fontWeight: 600 }}>
              {marginDoodle}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
