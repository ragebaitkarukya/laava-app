import React, { useState } from 'react';
import { SlipPadCanvas2D, type OpTimingMeasurement } from './SlipPadCanvas2D';
import { REFERENCE_NEURAL_NET_EVENTS } from '../../fixtures/reference_neural_net.events';
import type { SlipPadEvent } from '../../lib/drawing-engine/protocol';
import { RotateCcw, Play, Pause, X, Pin } from 'lucide-react';

export interface LaavaSlipPadProps {
  visible: boolean;
  dockPosition?: { x: number; y: number };
  events?: SlipPadEvent[];
  title?: string;
  onClose: () => void;
  onPinChange?: (pinned: boolean) => void;
}

export const LaavaSlipPad: React.FC<LaavaSlipPadProps> = ({
  visible,
  dockPosition = { x: 800, y: 400 },
  events = REFERENCE_NEURAL_NET_EVENTS,
  title,
  onClose,
  onPinChange,
}) => {
  const [key, setKey] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [isPinned, setIsPinned] = useState(false);
  const [, setTimings] = useState<OpTimingMeasurement[]>([]);

  if (!visible) return null;

  const handleReplay = () => {
    setKey((prev) => prev + 1);
    setPlaying(true);
  };

  const handleTogglePlay = () => {
    setPlaying((prev) => !prev);
  };

  const handleTogglePin = () => {
    const next = !isPinned;
    setIsPinned(next);
    onPinChange?.(next);
  };

  // Position adjacent to the companion chat palette or docked position
  const padWidth = 680;
  const padHeight = 440;
  const screenW = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const screenH = typeof window !== 'undefined' ? window.innerHeight : 900;

  const targetX = Math.max(24, Math.min(screenW - padWidth - 24, dockPosition.x > screenW / 2 ? 32 : screenW - padWidth - 32));
  const targetY = Math.max(24, Math.min(screenH - padHeight - 24, (screenH - padHeight) / 2));

  const sceneTitle = title || events.find((e) => e.t === 'scene.begin')?.title || 'neural network';

  return (
    <div
      className={`fixed z-50 transition-all duration-400 ease-[cubic-bezier(0.16,1,0.3,1)] select-none ${
        visible
          ? 'opacity-100 scale-100 pointer-events-auto translate-y-0'
          : 'opacity-0 scale-95 pointer-events-none translate-y-4'
      }`}
      style={{
        left: `${targetX}px`,
        top: `${targetY}px`,
        width: `${padWidth}px`,
        height: `${padHeight}px`,
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* ── Exact Reference Storyboard Card Shell ── */}
      <div className="relative w-full h-full rounded-xl bg-white border border-black/10 shadow-[0_16px_48px_rgba(0,0,0,0.12),0_4px_16px_rgba(0,0,0,0.04)] flex flex-col overflow-hidden">
        {/* Top Window Bar (Chrome) */}
        <div className="h-9 px-3.5 flex items-center justify-between border-b border-black/[0.06] bg-[#FAFAFA] select-none shrink-0">
          {/* Left: Window Controls */}
          <div className="flex items-center gap-1.5">
            <button
              onClick={onClose}
              title="Close SlipPad (Esc)"
              className="w-3 h-3 rounded-full bg-[#FF5F56] border border-[#E0443E] hover:opacity-80 transition cursor-pointer flex items-center justify-center group"
            >
              <X className="w-2 h-2 text-black/60 opacity-0 group-hover:opacity-100 transition" />
            </button>
            <div className="w-3 h-3 rounded-full bg-[#FFBD2E] border border-[#DEA123]" />
            <div className="w-3 h-3 rounded-full bg-[#27C93F] border border-[#1AAB29]" />
          </div>

          {/* Center: Subtle Title */}
          <span className="text-xs font-sans text-neutral-400 font-medium tracking-wide">
            {sceneTitle}
          </span>

          {/* Right: Actions (Play/Pause, Replay, Pin) */}
          <div className="flex items-center gap-1.5 text-neutral-500">
            <button
              onClick={handleTogglePlay}
              title={playing ? 'Pause drawing' : 'Resume drawing'}
              className="p-1 rounded hover:bg-black/5 hover:text-black transition cursor-pointer"
            >
              {!playing ? <Play className="w-3 h-3 text-blue-600" /> : <Pause className="w-3 h-3" />}
            </button>

            <button
              onClick={handleReplay}
              title="Replay storyboard"
              className="p-1 rounded hover:bg-black/5 hover:text-black transition cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
            </button>

            <button
              onClick={handleTogglePin}
              title={isPinned ? 'Unpin' : 'Pin to screen'}
              className={`p-1 rounded transition cursor-pointer ${
                isPinned ? 'bg-black text-white' : 'hover:bg-black/5 hover:text-black'
              }`}
            >
              <Pin className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Live Vector SVG SlipPad Canvas */}
        <div className="flex-1 w-full h-full overflow-hidden relative bg-white">
          <SlipPadCanvas2D
            key={key}
            events={events}
            autoPlay={playing}
            onOpTimings={(t) => setTimings(t)}
          />
        </div>
      </div>
    </div>
  );
};
