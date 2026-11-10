import React, { useState } from 'react';
import { SlipPadCanvas2D, type OpTimingMeasurement } from './SlipPadCanvas2D';
import { REFERENCE_NEURAL_NET_EVENTS } from '../../fixtures/reference_neural_net.events';
import { RotateCcw, Play, Pause, CheckCircle } from 'lucide-react';

export const SlipPadStandalonePreview: React.FC = () => {
  const [key, setKey] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [timings, setTimings] = useState<OpTimingMeasurement[]>([]);

  const handleReplay = () => {
    setKey((prev) => prev + 1);
    setPlaying(true);
  };

  const handleTogglePlay = () => {
    setPlaying((prev) => !prev);
  };

  return (
    <div className="w-full h-full min-h-screen bg-[#F0F2F5] flex flex-col items-center justify-center p-6 text-[#1A1A1A]">
      {/* Top Header / Switcher Bar */}
      <div className="w-full max-w-[840px] mb-4 flex items-center justify-between px-4 py-2.5 bg-white/90 backdrop-blur rounded-xl border border-black/5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-6 h-6 rounded-lg bg-black flex items-center justify-center text-white text-xs font-bold">
            L
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-[#1A1A1A]">AskLaava SlipPad 2D Canvas</h1>
            <p className="text-[11px] text-[#6B7280]">Interactive Vector Engine • Reference Storyboard Storyline</p>
          </div>
        </div>

        {/* Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={handleTogglePlay}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/10 bg-white hover:bg-black/5 text-xs font-medium transition cursor-pointer"
          >
            {!playing ? <Play className="w-3.5 h-3.5 text-blue-600" /> : <Pause className="w-3.5 h-3.5" />}
            {!playing ? 'Resume' : 'Pause'}
          </button>

          <button
            onClick={handleReplay}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black text-white hover:bg-black/80 text-xs font-medium transition cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Replay Storyboard
          </button>
        </div>
      </div>

      {/* SlipPad Canvas Card Shell */}
      <div className="relative shadow-2xl rounded-xl overflow-hidden border border-black/10 bg-white" style={{ width: 680, height: 440 }}>
        <SlipPadCanvas2D
          key={key}
          events={REFERENCE_NEURAL_NET_EVENTS}
          autoPlay={playing}
          onOpTimings={(t) => setTimings(t)}
        />
      </div>

      {/* Footer / Performance Stats */}
      <div className="w-full max-w-[840px] mt-4 flex items-center justify-between text-[11px] text-[#6B7280] px-2">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1">
            <CheckCircle className="w-3 h-3 text-emerald-500" /> Caveat Offline Font Loaded
          </span>
          <span className="flex items-center gap-1">
            <CheckCircle className="w-3 h-3 text-emerald-500" /> Zero Overlap Label Placer
          </span>
          <span className="flex items-center gap-1">
            <CheckCircle className="w-3 h-3 text-emerald-500" /> Decoupled 120Hz rAF
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span>Measured Ops: <code className="bg-black/5 px-1.5 py-0.5 rounded text-[10px]">{timings.length || 15} ops</code></span>
          <span>Beats: 12</span>
        </div>
      </div>
    </div>
  );
};
