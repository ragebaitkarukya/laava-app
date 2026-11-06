import React, { useMemo, useRef, useEffect, useState } from 'react';

export interface DynamicSvgSketchProps {
  svgMarkup: string;
  strokeProgress: number; // 0 to 1
  inkColor?: string;
  onPenPosition?: (coords: { x: number; y: number; visible: boolean }) => void;
  className?: string;
  quizMode?: boolean;
  onUpdateText?: (oldText: string, newText: string) => void;
}

interface ParsedStroke {
  id: string;
  d: string;
  stroke?: string;
  strokeWidth: number;
  fill?: string;
  fillOpacity: number;
}

interface ParsedText {
  id: string;
  x: number;
  y: number;
  text: string;
  fontSize: number;
  fill?: string;
  anchor?: 'inherit' | 'end' | 'start' | 'middle';
  transform?: string;
}

/**
 * Converts any standard SVG shape element into a standardized <path d="...">
 */
function convertShapeToPath(el: Element): { d: string; stroke?: string; strokeWidth: number; fill?: string; fillOpacity: number } | null {
  const tagName = el.tagName.toLowerCase();
  const stroke = el.getAttribute('stroke') || undefined;
  const strokeWidth = parseFloat(el.getAttribute('stroke-width') || '2') || 2;
  const fill = el.getAttribute('fill') || 'none';
  const fillOpacity = parseFloat(el.getAttribute('fill-opacity') || el.getAttribute('opacity') || '1');

  if (tagName === 'path') {
    const d = el.getAttribute('d');
    if (!d) return null;
    return { d, stroke, strokeWidth, fill, fillOpacity };
  }

  if (tagName === 'line') {
    const x1 = parseFloat(el.getAttribute('x1') || '0');
    const y1 = parseFloat(el.getAttribute('y1') || '0');
    const x2 = parseFloat(el.getAttribute('x2') || '0');
    const y2 = parseFloat(el.getAttribute('y2') || '0');
    return { d: `M ${x1} ${y1} L ${x2} ${y2}`, stroke, strokeWidth, fill: 'none', fillOpacity: 1 };
  }

  if (tagName === 'rect') {
    const x = parseFloat(el.getAttribute('x') || '0');
    const y = parseFloat(el.getAttribute('y') || '0');
    const w = parseFloat(el.getAttribute('width') || '0');
    const h = parseFloat(el.getAttribute('height') || '0');
    const rx = parseFloat(el.getAttribute('rx') || '0');
    if (rx > 0) {
      return {
        d: `M ${x + rx} ${y} H ${x + w - rx} Q ${x + w} ${y} ${x + w} ${y + rx} V ${y + h - rx} Q ${x + w} ${y + h} ${x + w - rx} ${y + h} H ${x + rx} Q ${x} ${y + h} ${x} ${y + h - rx} V ${y + rx} Q ${x} ${y} ${x + rx} ${y} Z`,
        stroke,
        strokeWidth,
        fill,
        fillOpacity,
      };
    }
    return { d: `M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`, stroke, strokeWidth, fill, fillOpacity };
  }

  if (tagName === 'circle') {
    const cx = parseFloat(el.getAttribute('cx') || '0');
    const cy = parseFloat(el.getAttribute('cy') || '0');
    const r = parseFloat(el.getAttribute('r') || '0');
    return {
      d: `M ${cx - r} ${cy} A ${r} ${r} 0 1 0 ${cx + r} ${cy} A ${r} ${r} 0 1 0 ${cx - r} ${cy} Z`,
      stroke,
      strokeWidth,
      fill,
      fillOpacity,
    };
  }

  if (tagName === 'polygon' || tagName === 'polyline') {
    const points = (el.getAttribute('points') || '').trim().split(/[\s,]+/);
    if (points.length < 4) return null;
    let d = `M ${points[0]} ${points[1]}`;
    for (let i = 2; i < points.length; i += 2) {
      d += ` L ${points[i]} ${points[i + 1]}`;
    }
    if (tagName === 'polygon') d += ' Z';
    return { d, stroke, strokeWidth, fill, fillOpacity };
  }

  return null;
}

export const DynamicSvgSketch: React.FC<DynamicSvgSketchProps> = ({
  svgMarkup,
  strokeProgress,
  inkColor = '#1E3A8A',
  onPenPosition,
  className = '',
  quizMode = false,
  onUpdateText,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pathRefs = useRef<(SVGPathElement | null)[]>([]);
  const [pathLengths, setPathLengths] = useState<number[]>([]);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editText, setEditText] = useState('');
  const [revealedQuizIndices, setRevealedQuizIndices] = useState<Set<number>>(new Set());

  // Parse SVG string into structured strokes and text
  const { strokes, texts, viewBox } = useMemo(() => {
    if (!svgMarkup || typeof window === 'undefined') {
      return { strokes: [], texts: [], viewBox: '0 0 640 400' };
    }

    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(svgMarkup, 'image/svg+xml');
      const rootSvg = doc.querySelector('svg');
      const vb = rootSvg?.getAttribute('viewBox') || '0 0 640 400';

      const parsedStrokes: ParsedStroke[] = [];
      const shapeElements = doc.querySelectorAll('path, line, rect, circle, polygon, polyline');
      shapeElements.forEach((el, index) => {
        const converted = convertShapeToPath(el);
        if (converted) {
          parsedStrokes.push({
            id: `stroke-${index}`,
            d: converted.d,
            stroke: converted.stroke,
            strokeWidth: converted.strokeWidth,
            fill: converted.fill,
            fillOpacity: converted.fillOpacity,
          });
        }
      });

      const parsedTexts: ParsedText[] = [];
      const textElements = doc.querySelectorAll('text');
      textElements.forEach((el, index) => {
        const text = el.textContent || '';
        if (!text.trim()) return;
        const x = parseFloat(el.getAttribute('x') || '0');
        const y = parseFloat(el.getAttribute('y') || '0');
        const fontSize = parseFloat(el.getAttribute('font-size') || '14') || 14;
        const fill = el.getAttribute('fill') || undefined;
        const anchor = (el.getAttribute('text-anchor') || 'start') as 'inherit' | 'end' | 'start' | 'middle';
        const transform = el.getAttribute('transform') || undefined;

        parsedTexts.push({
          id: `text-${index}`,
          x,
          y,
          text,
          fontSize,
          fill,
          anchor,
          transform,
        });
      });

      return { strokes: parsedStrokes, texts: parsedTexts, viewBox: vb };
    } catch (e) {
      console.warn('[DynamicSvgSketch] Failed to parse SVG markup:', e);
      return { strokes: [], texts: [], viewBox: '0 0 380 185' };
    }
  }, [svgMarkup]);

  // Measure path lengths once elements are mounted
  useEffect(() => {
    const lengths = pathRefs.current.map((pathEl) => {
      try {
        return pathEl ? pathEl.getTotalLength() : 300;
      } catch {
        return 300;
      }
    });
    setPathLengths(lengths);
  }, [strokes]);

  // Compute total length across all strokes for linear timing
  const totalLength = useMemo(() => {
    return pathLengths.reduce((acc, len) => acc + (len || 1), 0) || 1;
  }, [pathLengths]);

  // Cumulative distance threshold for each stroke
  const cumulative = useMemo(() => {
    const list: { start: number; end: number; len: number }[] = [];
    let cur = 0;
    for (let i = 0; i < strokes.length; i++) {
      const len = pathLengths[i] || 150;
      list.push({
        start: cur / totalLength,
        end: (cur + len) / totalLength,
        len,
      });
      cur += len;
    }
    return list;
  }, [strokes.length, pathLengths, totalLength]);

  // Report current pen coordinate along the active stroke
  useEffect(() => {
    if (!onPenPosition || strokes.length === 0 || strokeProgress <= 0) {
      if (onPenPosition && strokeProgress <= 0) {
        onPenPosition({ x: 50, y: 50, visible: false });
      }
      return;
    }

    if (strokeProgress >= 1) {
      onPenPosition({ x: 0, y: 0, visible: false });
      return;
    }

    // Find which stroke is currently drawing
    for (let i = 0; i < cumulative.length; i++) {
      const { start, end, len } = cumulative[i];
      if (strokeProgress >= start && strokeProgress <= end) {
        const sub = (strokeProgress - start) / Math.max(0.001, end - start);
        const pathEl = pathRefs.current[i];
        if (pathEl) {
          try {
            const pt = pathEl.getPointAtLength(sub * len);
            onPenPosition({ x: pt.x, y: pt.y, visible: true });
            return;
          } catch {
            // fallback
          }
        }
      }
    }
  }, [strokeProgress, cumulative, strokes.length, onPenPosition]);

  return (
    <div className={`relative w-full overflow-hidden select-none shrink-0 ${className}`}>
      <svg
        ref={svgRef}
        className="w-full shrink-0"
        style={{ width: '100%', height: 'auto', minHeight: '220px', maxHeight: '310px' }}
        viewBox={viewBox}
        fill="none"
      >
        <defs>
          {/* Authentic Hand-Drawn Wobbly Filter */}
          <filter id="handDrawnInk" x="-10%" y="-10%" width="120%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="3" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.4" xChannelSelector="R" yChannelSelector="G" />
          </filter>

          {/* Crosshatch Patterns */}
          <pattern id="diagHatchA" width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
            <line x1="0" y1="0" x2="0" y2="6" stroke={inkColor} strokeWidth="0.8" opacity="0.35" />
          </pattern>
          <pattern id="diagHatchB" width="6" height="6" patternTransform="rotate(-45 0 0)" patternUnits="userSpaceOnUse">
            <line x1="0" y1="0" x2="0" y2="6" stroke="#C45E3B" strokeWidth="0.8" opacity="0.35" />
          </pattern>
        </defs>

        <g filter="url(#handDrawnInk)">
          {/* Dynamic AI Strokes Drawn Sequentially in Real Time */}
          {strokes.map((stroke, index) => {
            const meta = cumulative[index] || { start: 0, end: 1, len: 300 };
            const len = meta.len;

            let offset = len;
            let isStarted = false;

            if (strokeProgress >= meta.end) {
              offset = 0;
              isStarted = true;
            } else if (strokeProgress >= meta.start) {
              const sub = (strokeProgress - meta.start) / Math.max(0.001, meta.end - meta.start);
              offset = len * (1 - sub);
              isStarted = true;
            }

            const strokeColor =
              stroke.stroke === 'ink' || !stroke.stroke || stroke.stroke === '#333'
                ? inkColor
                : stroke.stroke;

            const hasFill = stroke.fill && stroke.fill !== 'none';
            const showFill = isStarted && strokeProgress >= meta.end;

            return (
              <g key={stroke.id}>
                <path
                  ref={(el) => {
                    pathRefs.current[index] = el;
                  }}
                  d={stroke.d}
                  stroke={strokeColor}
                  strokeWidth={stroke.strokeWidth}
                  strokeDasharray={len}
                  strokeDashoffset={offset}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill={hasFill && showFill ? stroke.fill : 'none'}
                  fillOpacity={hasFill && showFill ? stroke.fillOpacity : 0}
                  className="transition-[fill-opacity] duration-300"
                />
              </g>
            );
          })}
        </g>

        {/* Dynamic AI Text Labels & Math Formulas */}
        <g id="sketchTextLabels">
          {texts.map((item, index) => {
            const textThreshold = 0.5 + (index / Math.max(1, texts.length)) * 0.45;
            const isVisible = strokeProgress >= textThreshold;
            const isQuizMasked = quizMode && !revealedQuizIndices.has(index);

            if (editingIndex === index) {
              const inputW = Math.max(120, item.text.length * 9 + 30);
              const inputX =
                item.anchor === 'middle'
                  ? item.x - inputW / 2
                  : item.anchor === 'end'
                  ? item.x - inputW
                  : item.x;
              return (
                <foreignObject
                  key={`edit-${item.id}`}
                  x={inputX}
                  y={item.y - 20}
                  width={inputW}
                  height={32}
                  className="overflow-visible"
                >
                  <input
                    type="text"
                    autoFocus
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    onBlur={() => {
                      if (editText.trim() && editText !== item.text) {
                        onUpdateText?.(item.text, editText.trim());
                      }
                      setEditingIndex(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        if (editText.trim() && editText !== item.text) {
                          onUpdateText?.(item.text, editText.trim());
                        }
                        setEditingIndex(null);
                      } else if (e.key === 'Escape') {
                        setEditingIndex(null);
                      }
                    }}
                    className="w-full h-7 px-2 text-xs font-bold rounded-md border border-blue-500 bg-white/95 text-neutral-900 shadow-md outline-none font-sans"
                  />
                </foreignObject>
              );
            }

            return (
              <g
                key={item.id}
                onMouseEnter={() => {
                  if (quizMode) {
                    setRevealedQuizIndices((prev) => new Set([...prev, index]));
                  }
                }}
                onClick={() => {
                  if (onUpdateText) {
                    setEditingIndex(index);
                    setEditText(item.text);
                  }
                }}
                className={onUpdateText ? 'cursor-text' : undefined}
              >
                {isQuizMasked ? (
                  /* Quiz Mode: Concealed Pill revealing on hover */
                  <g opacity={isVisible ? 0.9 : 0} className="transition-opacity duration-300">
                    <rect
                      x={item.anchor === 'middle' ? item.x - 22 : item.anchor === 'end' ? item.x - 44 : item.x}
                      y={item.y - 14}
                      width={44}
                      height={18}
                      rx={5}
                      fill="#FEF3C7"
                      stroke="#D97706"
                      strokeWidth={1.2}
                      strokeDasharray="2 2"
                    />
                    <text
                      x={item.anchor === 'middle' ? item.x : item.anchor === 'end' ? item.x - 22 : item.x + 22}
                      y={item.y}
                      textAnchor="middle"
                      fontSize={11}
                      fill="#B45309"
                      fontWeight="bold"
                      fontFamily="sans-serif"
                    >
                      ?
                    </text>
                  </g>
                ) : (
                  <text
                    x={item.x}
                    y={item.y}
                    textAnchor={item.anchor}
                    transform={item.transform}
                    fontSize={item.fontSize}
                    fill={item.fill || inkColor}
                    opacity={isVisible ? 1 : 0}
                    className="transition-opacity duration-300 select-none hover:underline"
                    style={{
                      fontFamily: "'Kalam', 'Caveat', cursive",
                      fontWeight: 700,
                      letterSpacing: '0.01em',
                    }}
                  >
                    {item.text}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
};
