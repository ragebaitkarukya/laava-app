import { LaavaPointer, POINTER_TIP } from '../ui/LaavaPointer';
import React from 'react';
import { SLIPPAD_CONFIG } from '../../lib/drawing-engine/config.ts';

export type PenStyle = 'dot' | 'arrow' | 'nib' | 'laava';

interface PenNibProps {
  x: number;
  y: number;
  visible: boolean;
  inkColor?: string;
  isWriting?: boolean;
  style?: PenStyle;
  angleRad?: number;
}

export const PenNib: React.FC<PenNibProps> = ({
  x,
  y,
  visible,
  inkColor = SLIPPAD_CONFIG.palette.primary,
  isWriting = true,
  style = SLIPPAD_CONFIG.pen.style,
  angleRad = 0,
}) => {
  if (!visible) return null;

  // AskLaava's own cursor: the shiny rounded triangle, its tip on the point being drawn.
  if (style === 'laava') {
    return (
      <div className="absolute pointer-events-none z-40" style={{ left: `${x}px`, top: `${y}px`, transform: `translate(${-POINTER_TIP.x}px, ${-POINTER_TIP.y}px)` }}>
        <LaavaPointer />
      </div>
    );
  }

  // 1. Minimal Blue Dot style (matching HeyClicky reference)
  if (style === 'dot') {
    const r = SLIPPAD_CONFIG.pen.dotRadius;
    const color = SLIPPAD_CONFIG.pen.dotColor || inkColor;

    return (
      <div
        className="absolute pointer-events-none z-40"
        style={{
          left: `${x}px`,
          top: `${y}px`,
          transform: 'translate(-50%, -50%)',
        }}
      >
        <svg width="24" height="24" viewBox="-12 -12 24 24" fill="none">
          {/* Subtle pulse ring while active */}
          {isWriting && (
            <circle
              cx="0"
              cy="0"
              r={r * 1.8}
              fill={color}
              opacity="0.25"
            />
          )}
          {/* Crisp solid pen dot */}
          <circle
            cx="0"
            cy="0"
            r={r}
            fill={color}
            className="filter drop-shadow-[0_1px_2px_rgba(0,0,0,0.2)]"
          />
        </svg>
      </div>
    );
  }

  // 2. Minimal Arrowhead style
  if (style === 'arrow') {
    const deg = (angleRad * 180) / Math.PI;
    return (
      <div
        className="absolute pointer-events-none z-40"
        style={{
          left: `${x}px`,
          top: `${y}px`,
          transform: `translate(-50%, -50%) rotate(${deg}deg)`,
        }}
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
          <polygon
            points="16,9 2,2 6,9 2,16"
            fill={inkColor}
            className="filter drop-shadow-[0_1px_2px_rgba(0,0,0,0.25)]"
          />
        </svg>
      </div>
    );
  }

  // 3. Classic Fountain Pen Nib style
  return (
    <div
      className="absolute pointer-events-none z-40 transition-transform duration-75 ease-out"
      style={{
        left: `${x}px`,
        top: `${y}px`,
        transform: 'translate(-3px, -24px) rotate(-22deg)',
      }}
    >
      <svg
        width="30"
        height="30"
        viewBox="0 0 30 30"
        fill="none"
        className="filter drop-shadow-[0_4px_6px_rgba(0,0,0,0.35)]"
      >
        <defs>
          <linearGradient id="nibBodyGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#433E37" />
            <stop offset="45%" stopColor="#25211B" />
            <stop offset="100%" stopColor="#14120F" />
          </linearGradient>
          <linearGradient id="nibGoldGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FFE082" />
            <stop offset="60%" stopColor="#D4AF37" />
            <stop offset="100%" stopColor="#997C22" />
          </linearGradient>
        </defs>

        {/* Fountain Pen Barrel Shank */}
        <path d="M5 2 L23 2 L20 12 L8 12 Z" fill="url(#nibBodyGrad)" />
        
        {/* Polished Brass Ring */}
        <rect x="7.5" y="11" width="13" height="2" fill="url(#nibGoldGrad)" rx="0.5" />
        
        {/* Steel / Gold Nib Body */}
        <path
          d="M8.5 13 L19.5 13 L15 27 L13 27 Z"
          fill="url(#nibGoldGrad)"
          stroke="#8A6B1A"
          strokeWidth="0.6"
          strokeLinejoin="round"
        />
        
        {/* Nib Breather Hole */}
        <circle cx="14" cy="18.5" r="0.9" fill="#1C1915" />
        
        {/* Ink Slit Line to Tip */}
        <line
          x1="14"
          y1="18.5"
          x2="14"
          y2="27"
          stroke="#1C1915"
          strokeWidth="0.6"
          strokeLinecap="round"
        />

        {/* Dynamic Fresh Wet Ink at the Tip */}
        <circle cx="14" cy="27" r="1.5" fill={inkColor} />
        {isWriting && (
          <circle
            cx="14"
            cy="27"
            r="3.2"
            fill={inkColor}
            opacity="0.35"
            className="animate-ping"
          />
        )}
      </svg>
    </div>
  );
};
