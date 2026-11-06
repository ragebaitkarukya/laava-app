import React, { useState, useRef, useEffect, useCallback } from 'react';

interface DesktopFloatingMascotProps {
  onInteract?: () => void;
  companionName?: string;
}

export const DesktopFloatingMascot: React.FC<DesktopFloatingMascotProps> = ({
  onInteract,
  companionName = 'Laava',
}) => {
  // Initial position near right-center of screen
  const [pos, setPos] = useState({ x: window.innerWidth - 140, y: window.innerHeight - 200 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isHovered, setIsHovered] = useState(false);

  const mascotRef = useRef<HTMLDivElement | null>(null);

  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDragging(true);
    setDragOffset({
      x: e.clientX - pos.x,
      y: e.clientY - pos.y,
    });
  };

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!isDragging) return;
      const newX = Math.max(10, Math.min(window.innerWidth - 90, e.clientX - dragOffset.x));
      const newY = Math.max(10, Math.min(window.innerHeight - 90, e.clientY - dragOffset.y));
      setPos({ x: newX, y: newY });
    },
    [isDragging, dragOffset]
  );

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  useEffect(() => {
    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, handleMouseMove, handleMouseUp]);

  return (
    <div className="relative w-screen h-screen overflow-hidden pointer-events-none select-none bg-transparent">
      {/* Draggable Mascot Pill Widget */}
      <div
        ref={mascotRef}
        onMouseDown={handleMouseDown}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        onClick={() => {
          if (!isDragging && onInteract) onInteract();
        }}
        style={{
          transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
          cursor: isDragging ? 'grabbing' : 'grab',
          transition: isDragging ? 'none' : 'transform 0.15s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        className="pointer-events-auto absolute top-0 left-0 flex flex-col items-center group"
      >
        {/* Hover Tooltip / Status Bubble */}
        <div
          className={`mb-2 px-3 py-1 rounded-full bg-[#1D1D1D]/90 backdrop-blur-md border border-white/10 text-white text-[11px] font-mono tracking-tight shadow-xl transition-all duration-200 ${
            isHovered ? 'opacity-100 -translate-y-1' : 'opacity-0 translate-y-1 pointer-events-none'
          }`}
        >
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>{companionName} · On Screen</span>
          </span>
        </div>

        {/* Mascot Avatar Card / Logo Disc */}
        <div className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#141413] p-1 shadow-2xl border-2 border-white/10 hover:border-white/30 transition-all duration-300 hover:scale-105 active:scale-95 flex items-center justify-center overflow-hidden">
          {/* Subtle Ambient Breathing Glow */}
          <div className="absolute inset-0 bg-gradient-to-tr from-[#EA580C]/20 via-transparent to-[#F97316]/20 animate-pulse pointer-events-none" />

          {/* Logo Icon */}
          <img
            src="/newlogo-ft.png"
            alt={companionName}
            className="w-10 h-10 sm:w-12 sm:h-12 object-contain select-none transition-transform duration-300 group-hover:rotate-6"
            style={{ mixBlendMode: 'screen' }}
          />

          {/* Drag Handle Indicator Dots */}
          <div className="absolute bottom-1 flex gap-0.5 opacity-30 group-hover:opacity-70 transition-opacity">
            <span className="w-1 h-1 rounded-full bg-white" />
            <span className="w-1 h-1 rounded-full bg-white" />
            <span className="w-1 h-1 rounded-full bg-white" />
          </div>
        </div>
      </div>
    </div>
  );
};

export default DesktopFloatingMascot;
