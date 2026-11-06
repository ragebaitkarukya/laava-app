import React, { useMemo } from 'react';
import { SlipPadContent, DiagramNode } from '../../lib/slippad-service';

interface HandwritingCanvasProps {
  content: SlipPadContent;
  className?: string;
}

/**
 * Generate a rough, hand-drawn wobbly path for a rectangle to simulate human sketching.
 */
function generateSketchBoxPath(x: number, y: number, w: number, h: number, seed: number = 0): string {
  const j1 = ((seed * 13) % 5) - 2.5;
  const j2 = (((seed + 1) * 17) % 5) - 2.5;
  const j3 = (((seed + 2) * 19) % 5) - 2.5;
  const j4 = (((seed + 3) * 23) % 5) - 2.5;

  const r = 6; // subtle rounded corner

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

  // Midpoint with subtle hand arc
  const midX = (fromCenterX + toCenterX) / 2 + 6;
  const midY = (fromBottomY + toTopY) / 2;

  const linePath = `M ${fromCenterX} ${fromBottomY} Q ${midX} ${midY} ${toCenterX} ${toTopY}`;

  // Arrowhead at destination top
  const headSize = 6;
  const headPath = `
    M ${toCenterX - headSize} ${toTopY - headSize * 1.4}
    Q ${toCenterX} ${toTopY - 1} ${toCenterX} ${toTopY}
    Q ${toCenterX} ${toTopY - 1} ${toCenterX + headSize} ${toTopY - headSize * 1.4}
  `.replace(/\s+/g, ' ').trim();

  return { linePath, headPath, midX, midY };
}

export const HandwritingCanvas: React.FC<HandwritingCanvasProps> = ({ content, className = '' }) => {
  const { title, subtitle, contextTag, nodes, arrows, handwrittenNotes, marginDoodle, dateStr } = content;

  // Node lookup map
  const nodeMap = useMemo(() => {
    const map = new Map<string, DiagramNode>();
    nodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [nodes]);

  // Compute bounding height for the SVG diagram
  const maxNodeY = useMemo(() => {
    if (nodes.length === 0) return 180;
    return Math.max(...nodes.map((n) => n.y + n.h)) + 30;
  }, [nodes]);

  return (
    <div
      data-testid="handwritten-canvas"
      className={`relative w-full h-full p-6 sm:p-7 flex flex-col gap-5 overflow-y-auto font-hand text-[#22252A] select-none ${className}`}
      style={{
        fontFamily: "'Caveat', 'Kalam', cursive",
      }}
    >
      {/* ── Perforated Notepad Top Header ── */}
      <div className="border-b border-[#D6CEBE]/80 pb-3 flex flex-col gap-1">
        <div className="flex items-center justify-between text-xs tracking-wider text-[#6B7280]">
          <span className="font-mono text-[11px] uppercase tracking-widest text-[#7C6F57]">
            {contextTag || 'Screen Perception'}
          </span>
          <span className="font-mono text-[11px] text-[#8C8270]">{dateStr}</span>
        </div>

        {/* Hand-lettered Main Title */}
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1A1D20] leading-tight">
          {title}
        </h2>

        {/* Wavy Underline Sketch */}
        <svg className="w-32 h-2 text-[#C45E3B]/80 -mt-1" viewBox="0 0 120 8" fill="none">
          <path
            d="M 2 4 Q 30 1 60 5 T 118 4"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>

        {/* Handwritten Subtitle / Core Thesis */}
        {subtitle && (
          <p className="text-base sm:text-lg text-[#3E4349] leading-snug font-normal mt-0.5">
            {subtitle}
          </p>
        )}
      </div>

      {/* ── Hand-Drawn Flowchart / Concept Diagram ── */}
      {nodes.length > 0 && (
        <div className="relative w-full my-1 rounded-xl bg-[#F6F1E5]/45 border border-[#E3DC CE]/50 p-2 overflow-hidden shadow-2xs">
          <span className="absolute top-2 right-3 font-mono text-[9px] uppercase tracking-widest text-[#9C927F]">
            Hand-Sketched Map
          </span>

          <svg
            className="w-full"
            style={{ minHeight: `${maxNodeY}px`, height: `${maxNodeY}px` }}
            viewBox={`0 0 380 ${maxNodeY}`}
          >
            {/* Draw Arrows First so they sit underneath boxes */}
            {arrows.map((arr, idx) => {
              const fromN = nodeMap.get(arr.from);
              const toN = nodeMap.get(arr.to);
              if (!fromN || !toN) return null;

              const { linePath, headPath, midX, midY } = generateArrowPath(fromN, toN);

              return (
                <g key={`arrow-${idx}`} className="text-[#3A506B]">
                  <path
                    d={linePath}
                    fill="none"
                    stroke="#486581"
                    strokeWidth="1.8"
                    strokeDasharray="4 2"
                    strokeLinecap="round"
                  />
                  <path
                    d={headPath}
                    fill="none"
                    stroke="#486581"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {arr.label && (
                    <text
                      x={midX}
                      y={midY}
                      fill="#627D98"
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

            {/* Draw Sketched Boxes & Labels */}
            {nodes.map((node, idx) => {
              const path = generateSketchBoxPath(node.x, node.y, node.w, node.h, idx);
              return (
                <g key={node.id} className="cursor-default group">
                  {/* Subtle Box Glow/Paper Fill */}
                  <path
                    d={path}
                    fill="#FFFDF9"
                    stroke="#2D3748"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    filter="drop-shadow(0 1px 2px rgba(0,0,0,0.06))"
                    className="transition-all group-hover:stroke-[#C45E3B]"
                  />
                  {/* Double sketchy outline for authentic hand-drawn feel */}
                  <path
                    d={generateSketchBoxPath(node.x - 0.5, node.y + 0.5, node.w, node.h, idx + 7)}
                    fill="none"
                    stroke="#2D3748"
                    strokeWidth="0.8"
                    opacity="0.4"
                    strokeLinecap="round"
                  />
                  {/* Handwritten Label */}
                  <text
                    x={node.x + node.w / 2}
                    y={node.y + node.h / 2 + 5}
                    textAnchor="middle"
                    fill="#1A202C"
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
        </div>
      )}

      {/* ── Handwritten Insights / Notes Section ── */}
      {handwrittenNotes.length > 0 && (
        <div className="flex flex-col gap-2 mt-1">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-widest text-[#84755F]">
              Key Takeaways
            </span>
            <div className="flex-1 border-t border-dashed border-[#D6CEBE]" />
          </div>

          <div className="flex flex-col gap-2.5">
            {handwrittenNotes.map((note, i) => (
              <div key={i} className="flex items-start gap-2.5 leading-snug">
                {/* Hand-drawn bullet dot */}
                <span className="text-[#C45E3B] text-lg select-none leading-none mt-0.5">•</span>
                <span className="text-lg text-[#262A30] font-normal leading-relaxed">
                  {note}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Margin Tape / Playful Sticky Doodle ── */}
      {marginDoodle && (
        <div className="mt-auto pt-4 flex justify-end">
          <div className="relative px-3 py-1.5 rounded-sm bg-[#FFF8CC] border border-[#E6DC99] text-[#7A6E24] text-sm transform rotate-[-1.5deg] shadow-2xs max-w-[260px]">
            {/* Washi tape strip on top */}
            <div className="absolute -top-2 left-6 w-12 h-3.5 bg-amber-200/50 transform -rotate-2" />
            <span className="font-bold mr-1">✎</span>
            <span>{marginDoodle}</span>
          </div>
        </div>
      )}
    </div>
  );
};
