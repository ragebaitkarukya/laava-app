import React from 'react';

interface PenNibProps {
  x: number;
  y: number;
  visible: boolean;
  inkColor?: string;
  isWriting?: boolean;
}

export const PenNib: React.FC<PenNibProps> = ({
  x,
  y,
  visible,
  inkColor = '#1e3a8a',
  isWriting = true,
}) => {
  if (!visible) return null;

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
