import React, { useState, useRef, useEffect, useCallback } from 'react';

interface DesktopFloatingMascotProps {
  companionName?: string;
  onInteract?: (center: { x: number; y: number }) => void;
  onOpenNotes?: () => void;
  onPositionChange?: (center: { x: number; y: number }) => void;
  visible?: boolean;
}

export const DesktopFloatingMascot: React.FC<DesktopFloatingMascotProps> = ({
  onInteract,
  onOpenNotes,
  onPositionChange,
  visible = true,
}) => {
  // Initial position near right-center of screen
  const [pos, setPos] = useState({ x: window.innerWidth - 120, y: window.innerHeight - 160 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });

  const mascotRef = useRef<HTMLDivElement | null>(null);

  // Notify parent of position whenever it changes
  useEffect(() => {
    onPositionChange?.({ x: pos.x + 32, y: pos.y + 32 });
  }, [pos, onPositionChange]);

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
      const newX = Math.max(10, Math.min(window.innerWidth - 74, e.clientX - dragOffset.x));
      const newY = Math.max(10, Math.min(window.innerHeight - 74, e.clientY - dragOffset.y));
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

  if (!visible) return null;

  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none select-none bg-transparent">
      {/* Draggable Mascot: Dark Black Bean inside Crisp White Circle — Exactly like Favicon */}
      <div
        ref={mascotRef}
        data-testid="desktop-mascot"
        onMouseDown={handleMouseDown}
        style={{
          transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
          cursor: isDragging ? 'grabbing' : 'grab',
          transition: isDragging ? 'none' : 'transform 0.1s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        className="pointer-events-auto absolute top-0 left-0 flex items-center justify-center group animate-in fade-in zoom-in-95 duration-200"
      >
        {/* Floating Quick Action Badge on Hover */}
        <div className="absolute -top-10 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-all duration-200 pointer-events-none group-hover:pointer-events-auto flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/95 backdrop-blur-md border border-black/10 shadow-lg text-[11px] font-mono whitespace-nowrap text-neutral-800">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onInteract?.({ x: pos.x + 32, y: pos.y + 32 });
            }}
            className="hover:text-black font-semibold cursor-pointer px-1 py-0.5"
            title="Open Chat (Alt + Space)"
          >
            Chat
          </button>
          <span className="text-neutral-300">|</span>
          <button
            type="button"
            data-testid="open-slippad-btn"
            onClick={(e) => {
              e.stopPropagation();
              onOpenNotes?.();
            }}
            className="hover:text-[#C45E3B] font-semibold flex items-center gap-1 cursor-pointer px-1 py-0.5 text-neutral-700"
            title="Open Handwritten Slip-Pad (Alt + N)"
          >
            <span>✎ Slip-Pad</span>
          </button>
        </div>

        {/* White Circle Disc with Dark Black Logo (Exact Favicon Geometry) */}
        <div
          onClick={() => {
            if (!isDragging && onInteract) onInteract({ x: pos.x + 32, y: pos.y + 32 });
          }}
          className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-white flex items-center justify-center shadow-[0_12px_36px_rgba(0,0,0,0.4)] border border-black/10 select-none transition-transform hover:scale-105 active:scale-95 cursor-pointer"
        >
          <img
            src="/logo.png"
            alt="Laava Mascot"
            className="w-8 h-8 sm:w-9 sm:h-9 object-contain select-none pointer-events-none transition-transform group-hover:scale-105"
          />
        </div>
      </div>
    </div>
  );
};

export default DesktopFloatingMascot;
