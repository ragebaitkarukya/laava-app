import React, { useState, useRef, useEffect, useCallback } from 'react';

interface DesktopFloatingMascotProps {
  companionName?: string;
  onInteract?: () => void;
}

export const DesktopFloatingMascot: React.FC<DesktopFloatingMascotProps> = ({
  onInteract,
}) => {
  // Initial position near right-center of screen
  const [pos, setPos] = useState({ x: window.innerWidth - 120, y: window.innerHeight - 160 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });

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
      const newX = Math.max(10, Math.min(window.innerWidth - 70, e.clientX - dragOffset.x));
      const newY = Math.max(10, Math.min(window.innerHeight - 70, e.clientY - dragOffset.y));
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
      {/* Draggable Pure Mascot Logo (Same as Favicon, no cards, no badges) */}
      <div
        ref={mascotRef}
        onMouseDown={handleMouseDown}
        onClick={() => {
          if (!isDragging && onInteract) onInteract();
        }}
        style={{
          transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
          cursor: isDragging ? 'grabbing' : 'grab',
          transition: isDragging ? 'none' : 'transform 0.1s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        className="pointer-events-auto absolute top-0 left-0 w-14 h-14 sm:w-16 sm:h-16 flex items-center justify-center transition-transform hover:scale-110 active:scale-95"
      >
        <img
          src="/logo.png"
          alt="Laava Companion"
          className="w-full h-full object-contain filter drop-shadow-lg select-none pointer-events-none"
        />
      </div>
    </div>
  );
};

export default DesktopFloatingMascot;
