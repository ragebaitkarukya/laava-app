import React, { useState, useEffect } from 'react';
import { HandwritingCanvas } from './HandwritingCanvas';
import { SlipPadContent, generateSlipPadContent } from '../../lib/slippad-service';
import { ScreenScanResult } from '../../lib/screen-scanner';
import { Pin, Copy, Minus, Check, Sparkles, RefreshCw, Send, PenTool } from 'lucide-react';

interface LaavaSlipPadProps {
  visible: boolean;
  dockPosition: { x: number; y: number };
  screenContext?: Partial<ScreenScanResult>;
  initialContent?: SlipPadContent;
  onClose: () => void;
  onPinChange?: (pinned: boolean) => void;
}

export const LaavaSlipPad: React.FC<LaavaSlipPadProps> = ({
  visible,
  dockPosition,
  screenContext,
  initialContent,
  onClose,
  onPinChange,
}) => {
  const [content, setContent] = useState<SlipPadContent | null>(initialContent || null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [copied, setCopied] = useState(false);
  const [customPrompt, setCustomPrompt] = useState('');
  const activeReqRef = React.useRef(0);

  // When pad becomes visible and has no content, trigger generation from screen context
  useEffect(() => {
    if (!visible) return;
    if (content && content.nodes.length > 0) return;

    const reqId = ++activeReqRef.current;
    setIsGenerating(true);

    generateSlipPadContent(screenContext || {})
      .then((res) => {
        if (reqId === activeReqRef.current) {
          setContent(res);
          setIsGenerating(false);
        }
      })
      .catch((err) => {
        console.error('Slip pad generation failed:', err);
        if (reqId === activeReqRef.current) {
          setIsGenerating(false);
        }
      });
  }, [visible, screenContext, content]);

  const handleAskPrompt = async (promptText: string) => {
    const query = promptText.trim();
    if (!query) return;

    const reqId = ++activeReqRef.current;
    setIsGenerating(true);

    try {
      const res = await generateSlipPadContent(screenContext || {}, query);
      if (reqId === activeReqRef.current) {
        setContent(res);
      }
    } catch (err) {
      console.error('Failed to generate requested concept:', err);
    } finally {
      if (reqId === activeReqRef.current) {
        setIsGenerating(false);
      }
    }
  };

  const handleCopyMarkdown = () => {
    if (!content) return;
    const md = `
# ${content.title}
*${content.subtitle}*
**Context:** ${content.contextTag} (${content.dateStr})

## Concept Steps:
${content.nodes.map((n, i) => `${i + 1}. **${n.label}**`).join('\n')}

## Key Takeaways:
${content.handwrittenNotes.map((note) => `- ${note}`).join('\n')}

> ${content.marginDoodle || ''}
`.trim();

    navigator.clipboard.writeText(md);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleTogglePin = () => {
    const next = !isPinned;
    setIsPinned(next);
    onPinChange?.(next);
  };

  const handleRegenerate = async () => {
    setIsGenerating(true);
    try {
      const fresh = await generateSlipPadContent(screenContext || {});
      setContent(fresh);
    } finally {
      setIsGenerating(false);
    }
  };

  if (!visible && !content) return null;

  // Calculate position adjacent to the floating mascot dockPosition
  const padWidth = 480;
  const padHeight = 700;
  const screenW = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const screenH = typeof window !== 'undefined' ? window.innerHeight : 900;

  const targetX =
    dockPosition.x > screenW / 2
      ? Math.max(16, dockPosition.x - padWidth - 28)
      : Math.min(screenW - padWidth - 16, dockPosition.x + 40);

  const targetY = Math.max(12, Math.min(screenH - padHeight - 16, dockPosition.y - padHeight * 0.44));
  const originX = dockPosition.x - targetX;
  const originY = dockPosition.y - targetY;

  return (
    <div
      className={`fixed z-50 transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] select-none ${
        visible
          ? 'opacity-100 scale-100 pointer-events-auto translate-y-0'
          : 'opacity-0 scale-75 pointer-events-none translate-y-6'
      }`}
      style={{
        left: `${targetX}px`,
        top: `${targetY}px`,
        width: `${padWidth}px`,
        maxWidth: '94vw',
        height: `${padHeight}px`,
        maxHeight: '88vh',
        transformOrigin: `${originX}px ${originY}px`,
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* ── Realistic Analog Paper Sheet Container ── */}
      <div
        className="relative w-full h-full rounded-2xl bg-[#FAF6EB] border border-[#DDD5C3] flex flex-col overflow-hidden shadow-[0_28px_70px_rgba(0,0,0,0.35),0_4px_16px_rgba(0,0,0,0.12)]"
        style={{
          backgroundImage:
            'radial-gradient(#D6CEBE 0.75px, transparent 0.75px)',
          backgroundSize: '18px 18px',
        }}
      >
        {/* ── 1. Saddle Leather / Kraft Header Tape Binding ── */}
        <div className="h-7 w-full bg-[#231F1B] border-b border-[#181512] flex items-center justify-between px-3.5 shrink-0 shadow-inner">
          {/* Left Brass Rivet Stud */}
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-gradient-to-br from-amber-200 via-amber-400 to-amber-700 shadow-xs border border-amber-900/60" />
            <span
              className="text-[10px] font-bold tracking-widest text-amber-200/80 uppercase"
              style={{ fontFamily: "'Clash Display', sans-serif" }}
            >
              Ask Laava • Living Field Notes
            </span>
          </div>

          {/* Right Brass Rivet Stud */}
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-gradient-to-br from-amber-200 via-amber-400 to-amber-700 shadow-xs border border-amber-900/60" />
          </div>
        </div>

        {/* ── 2. Perforated Paper Tear Punch-Holes ── */}
        <div className="h-3 w-full bg-[#EDE6D4] border-b border-dashed border-[#C5BBA7] flex items-center justify-around px-2 shrink-0">
          {Array.from({ length: 20 }).map((_, i) => (
            <div
              key={i}
              className="w-1.5 h-1.5 rounded-full bg-[#FAF6EB] shadow-[inset_0_1px_1px_rgba(0,0,0,0.25)]"
            />
          ))}
        </div>

        {/* ── 3. Quick Concept Input Bar & Controls ── */}
        <div className="px-3.5 py-1.5 flex flex-col gap-1.5 border-b border-[#E3DCCE]/70 bg-[#F5EFE1]/80 shrink-0">
          <div className="flex items-center justify-between gap-2">
            {/* Direct Concept Query Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAskPrompt(customPrompt);
              }}
              className="flex-1 flex items-center gap-1.5 bg-white/80 rounded-lg px-2.5 py-1 border border-[#D5CCA8] shadow-2xs focus-within:border-[#C45E3B] focus-within:ring-1 focus-within:ring-[#C45E3B]/20 transition-all"
            >
              <PenTool className="w-3.5 h-3.5 text-[#C45E3B] shrink-0" />
              <input
                type="text"
                data-testid="slippad-prompt-input"
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                placeholder="Ask Laava to draw or prove... (e.g. explain pythagorean theorem)"
                className="w-full text-xs text-[#262626] placeholder-[#8A8275] bg-transparent outline-none font-sans"
              />
              <button
                type="submit"
                data-testid="slippad-draw-btn"
                disabled={!customPrompt.trim()}
                title="Draw concept in real-time cursive"
                className="p-1 rounded-md bg-[#C45E3B] hover:bg-[#B34E2D] disabled:opacity-30 text-white transition-colors cursor-pointer shrink-0"
              >
                <Send className="w-2.5 h-2.5" />
              </button>
            </form>

            {/* Window Controls */}
            <div className="flex items-center gap-0.5 shrink-0 text-[#6B5E4C]">
              {/* Regenerate */}
              <button
                onClick={handleRegenerate}
                disabled={isGenerating}
                title="Rescan & Redraw Notes"
                className="p-1 rounded-md hover:bg-black/5 transition-colors cursor-pointer disabled:opacity-40"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
              </button>

              {/* Copy Markdown */}
              <button
                onClick={handleCopyMarkdown}
                title="Copy as Markdown"
                className="p-1 rounded-md hover:bg-black/5 transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              </button>

              {/* Pin */}
              <button
                onClick={handleTogglePin}
                title={isPinned ? 'Unpin from screen' : 'Pin to screen'}
                className={`p-1 rounded-md transition-colors cursor-pointer ${
                  isPinned ? 'bg-[#3A332A] text-white shadow-2xs' : 'hover:bg-black/5'
                }`}
              >
                <Pin className="w-3.5 h-3.5" />
              </button>

              {/* Minimize into Mascot */}
              <button
                onClick={onClose}
                title="Minimize into Mascot (Esc)"
                className="p-1 rounded-md hover:bg-red-500/10 hover:text-red-700 transition-colors cursor-pointer ml-0.5"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Quick Concept Shortcut Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 text-[11px] font-mono">
            <span className="text-[#998E7D] text-[10px] shrink-0">Try:</span>
            {[
              { label: '📐 Pythagorean Theorem', query: 'explain pythagorean theorem with a diagram and steps' },
              { label: '⚡ Self-Attention', query: 'Transformer self-attention matrix multiplication' },
              { label: '🌳 Binary Search Tree', query: 'Binary search tree lookup and balancing' },
            ].map((pill) => (
              <button
                key={pill.label}
                type="button"
                data-testid={`quick-pill-${pill.label.includes('Pythagorean') ? 'pythagorean' : 'other'}`}
                onClick={() => {
                  setCustomPrompt(pill.query);
                  handleAskPrompt(pill.query);
                }}
                className="px-2 py-0.5 rounded-full bg-white/70 hover:bg-white border border-[#D5CCA8] text-[#554C3E] hover:text-black hover:border-[#C45E3B] transition-colors cursor-pointer whitespace-nowrap"
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        {/* ── 4. Pad Content Body: Live Handwritten Canvas ── */}
        <div className="flex-1 overflow-hidden relative">
          {isGenerating ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-8 text-center text-[#6B5E4C]">
              <Sparkles className="w-7 h-7 animate-spin text-[#C45E3B]" />
              <p
                className="text-2xl font-bold"
                style={{ fontFamily: "'Cedarville Cursive', 'Caveat', cursive" }}
              >
                Laava is dipping the pen and sketching curves...
              </p>
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#9C907C]">
                Real curves • Living cursives • Zero-retention
              </span>
            </div>
          ) : content ? (
            <HandwritingCanvas content={content} autoPlay={true} />
          ) : null}
        </div>

        {/* ── 5. Perforated Bottom Tear Accent ── */}
        <div className="h-1.5 w-full bg-[#EDE7D8] border-t border-[#DDD5C3] shrink-0" />
      </div>
    </div>
  );
};
