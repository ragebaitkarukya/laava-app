import React, { useState, useEffect } from 'react';
import { HandwritingCanvas } from './HandwritingCanvas';
import { SlipPadContent, generateSlipPadContent } from '../../lib/slippad-service';
import { ScreenScanResult } from '../../lib/screen-scanner';
import { Pin, Copy, Minus, Check, Sparkles, RefreshCw } from 'lucide-react';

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
  const padWidth = 440;
  const padHeight = 600;
  const screenW = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const screenH = typeof window !== 'undefined' ? window.innerHeight : 900;

  const targetX =
    dockPosition.x > screenW / 2
      ? Math.max(24, dockPosition.x - padWidth - 28)
      : Math.min(screenW - padWidth - 24, dockPosition.x + 40);

  const targetY = Math.max(20, Math.min(screenH - padHeight - 24, dockPosition.y - padHeight * 0.4));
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
        maxWidth: '92vw',
        height: `${padHeight}px`,
        maxHeight: '84vh',
        transformOrigin: `${originX}px ${originY}px`,
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* ── Realistic Analog Paper Sheet Container ── */}
      <div
        className="relative w-full h-full rounded-2xl bg-[#FAF7EE] border border-[#E3DC CE] flex flex-col overflow-hidden shadow-[0_24px_70px_rgba(0,0,0,0.22),0_4px_12px_rgba(0,0,0,0.08)]"
        style={{
          backgroundImage:
            'radial-gradient(#D6CEBE 0.75px, transparent 0.75px)',
          backgroundSize: '18px 18px',
        }}
      >
        {/* ── Perforated Tear Edge at Top ── */}
        <div className="h-4 w-full bg-[#EDE7D8] border-b border-[#DDD5C3] flex items-center justify-around px-2 shrink-0">
          {Array.from({ length: 18 }).map((_, i) => (
            <div
              key={i}
              className="w-1.5 h-1.5 rounded-full bg-[#FAF7EE] shadow-inner"
            />
          ))}
        </div>

        {/* ── Slip-Pad Action Bar ── */}
        <div className="h-10 px-4 flex items-center justify-between border-b border-[#E3DC CE]/70 bg-[#F4EFE2]/60 shrink-0 text-[#5C5346]">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#C45E3B] animate-pulse" />
            <span
              className="text-xs font-bold tracking-tight text-[#3A332A]"
              style={{ fontFamily: "'Clash Display', sans-serif" }}
            >
              Laava Slip-Pad
            </span>
          </div>

          <div className="flex items-center gap-1">
            {/* Regenerate Button */}
            <button
              onClick={handleRegenerate}
              disabled={isGenerating}
              title="Rescan & Rewrite Notes"
              className="p-1.5 rounded-md hover:bg-black/5 text-[#6B5E4C] transition-colors cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
            </button>

            {/* Copy Markdown */}
            <button
              onClick={handleCopyMarkdown}
              title="Copy notes as Markdown"
              className="p-1.5 rounded-md hover:bg-black/5 text-[#6B5E4C] transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            </button>

            {/* Pin to Desktop */}
            <button
              onClick={handleTogglePin}
              title={isPinned ? 'Unpin from screen' : 'Pin to screen'}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                isPinned ? 'bg-[#3A332A] text-white shadow-2xs' : 'hover:bg-black/5 text-[#6B5E4C]'
              }`}
            >
              <Pin className="w-3.5 h-3.5" />
            </button>

            {/* Minimize / Slide into Mascot */}
            <button
              onClick={onClose}
              title="Slide back into Mascot"
              className="p-1.5 rounded-md hover:bg-red-500/10 hover:text-red-700 text-[#6B5E4C] transition-colors cursor-pointer ml-0.5"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* ── Pad Content Body: Live Handwritten Canvas ── */}
        <div className="flex-1 overflow-hidden relative">
          {isGenerating ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-8 text-center text-[#6B5E4C]">
              <Sparkles className="w-6 h-6 animate-spin text-[#C45E3B]" />
              <p
                className="text-lg font-bold"
                style={{ fontFamily: "'Caveat', cursive" }}
              >
                Laava is studying your screen and sketching notes...
              </p>
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#9C907C]">
                Zero-retention active • RAM buffer wiped
              </span>
            </div>
          ) : content ? (
            <HandwritingCanvas content={content} />
          ) : null}
        </div>

        {/* ── Perforated Bottom Tear Accent ── */}
        <div className="h-1.5 w-full bg-[#EDE7D8] border-t border-[#DDD5C3] shrink-0" />
      </div>
    </div>
  );
};
