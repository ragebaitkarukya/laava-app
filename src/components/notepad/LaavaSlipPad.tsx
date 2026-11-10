import React, { useState, useEffect } from 'react';
import { HandwritingCanvas } from './HandwritingCanvas';
import { SlipPadContent, generateSlipPadContent } from '../../lib/slippad-service';
import { ScreenScanResult } from '../../lib/screen-scanner';
import { Pin, Copy, Minus, Check, RefreshCw, Send, PenTool, Undo2, Redo2 } from 'lucide-react';
import { GlassRevealLaava } from '../ui/liquid-glass-logo-reveal';
import { DrawingCommandStack } from '../../lib/drawing-engine/command-stack';
import { compileSceneGraph } from '../../lib/drawing-engine/compiler';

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
  const abortRef = React.useRef<AbortController | null>(null);

  // Invertible Drawing Command Stack (Item 7)
  const commandStackRef = React.useRef(new DrawingCommandStack());
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const updateUndoState = () => {
    setCanUndo(commandStackRef.current.canUndo());
    setCanRedo(commandStackRef.current.canRedo());
  };

  const handleUndo = () => {
    if (!content?.sceneGraph) return;
    const previous = commandStackRef.current.undo(content.sceneGraph);
    if (previous) {
      const { svgMarkup } = compileSceneGraph(previous);
      setContent({
        ...content,
        sceneGraph: previous,
        sketchSvg: svgMarkup,
      });
      updateUndoState();
    }
  };

  const handleRedo = () => {
    if (!content?.sceneGraph) return;
    const next = commandStackRef.current.redo(content.sceneGraph);
    if (next) {
      const { svgMarkup } = compileSceneGraph(next);
      setContent({
        ...content,
        sceneGraph: next,
        sketchSvg: svgMarkup,
      });
      updateUndoState();
    }
  };

  // Bind keyboard shortcuts: Ctrl+Z (Undo) and Ctrl+Y / Ctrl+Shift+Z (Redo)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) {
          e.preventDefault();
          handleRedo();
        } else {
          e.preventDefault();
          handleUndo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [content]);

  // When pad becomes visible and has no content, trigger generation from screen context
  useEffect(() => {
    if (!visible) return;
    if (content) return;

    if (abortRef.current) abortRef.current.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    const reqId = ++activeReqRef.current;
    setIsGenerating(true);

    generateSlipPadContent(screenContext || {}, undefined, ac.signal)
      .then((res) => {
        if (reqId === activeReqRef.current) {
          setContent(res);
          setIsGenerating(false);
        }
      })
      .catch((err: any) => {
        if (err?.name === 'AbortError') return;
        console.error('Slip pad generation failed:', err);
        if (reqId === activeReqRef.current) {
          setIsGenerating(false);
        }
      });
  }, [visible]);

  const handleAskPrompt = async (promptText: string) => {
    const query = promptText.trim();
    if (!query) return;

    if (abortRef.current) abortRef.current.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    const reqId = ++activeReqRef.current;
    setIsGenerating(true);

    try {
      const res = await generateSlipPadContent(screenContext || {}, query, ac.signal);
      if (reqId === activeReqRef.current) {
        setContent(res);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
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
  const padWidth = 510;
  const padHeight = 720;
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
      {/* ── Clean White Paper Sheet Container (Matching Website Design) ── */}
      <div
        className="relative w-full h-full rounded-2xl bg-white border border-[#E5E7EB] flex flex-col overflow-hidden shadow-[0_20px_50px_rgba(0,0,0,0.12),0_4px_12px_rgba(0,0,0,0.05)]"
        style={{
          backgroundImage:
            'radial-gradient(#E5E7EB 0.75px, transparent 0.75px)',
          backgroundSize: '20px 20px',
        }}
      >
        {/* ── 1. Clean Notepad Perforated Top Edge ── */}
        <div className="h-3 w-full bg-[#F9FAFB] border-b border-dashed border-[#E5E7EB] flex items-center justify-around px-2 shrink-0">
          {Array.from({ length: 22 }).map((_, i) => (
            <div
              key={i}
              className="w-1.5 h-1.5 rounded-full bg-white shadow-[inset_0_1px_1px_rgba(0,0,0,0.08)]"
            />
          ))}
        </div>

        {/* ── 2. Clean Minimal Header & Prompt Input ── */}
        <div className="px-3.5 py-2 flex items-center justify-between gap-2 border-b border-[#F3F4F6] bg-white shrink-0">
          {/* Direct Concept Query Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAskPrompt(customPrompt);
            }}
            className="flex-1 flex items-center gap-1.5 bg-[#F9FAFB] hover:bg-[#F3F4F6] focus-within:bg-white rounded-lg px-2.5 py-1.5 border border-[#E5E7EB] shadow-2xs focus-within:border-[#1D1D1D] focus-within:ring-1 focus-within:ring-[#1D1D1D]/10 transition-all"
          >
            <PenTool className="w-3.5 h-3.5 text-[#1D1D1D] shrink-0" />
            <input
              type="text"
              data-testid="slippad-prompt-input"
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              placeholder="AskLaava to illustrate, explain, or prove any concept..."
              className="w-full text-xs text-[#1D1D1D] placeholder-[#9CA3AF] bg-transparent outline-none font-sans"
            />
            <button
              type="submit"
              data-testid="slippad-draw-btn"
              disabled={!customPrompt.trim()}
              title="Draw note in real-time"
              className="p-1 rounded-md bg-[#1D1D1D] hover:bg-black disabled:opacity-30 text-white transition-colors cursor-pointer shrink-0"
            >
              <Send className="w-2.5 h-2.5" />
            </button>
          </form>

          {/* Minimal Pad Controls */}
          <div className="flex items-center gap-0.5 shrink-0 text-[#6B7280]">
            {/* Undo */}
            <button
              onClick={handleUndo}
              disabled={!canUndo || isGenerating}
              title="Undo drawing action (Ctrl+Z)"
              className="p-1 rounded-md hover:bg-black/5 transition-colors cursor-pointer disabled:opacity-30"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>

            {/* Redo */}
            <button
              onClick={handleRedo}
              disabled={!canRedo || isGenerating}
              title="Redo drawing action (Ctrl+Y)"
              className="p-1 rounded-md hover:bg-black/5 transition-colors cursor-pointer disabled:opacity-30"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>

            {/* Regenerate */}
            <button
              onClick={handleRegenerate}
              disabled={isGenerating}
              title="Redraw Notes"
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
                isPinned ? 'bg-[#1D1D1D] text-white shadow-2xs' : 'hover:bg-black/5'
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

        {/* ── 4. Pad Content Body: Live Canvas ── */}
        <div className="flex-1 overflow-hidden relative bg-white">
          {isGenerating ? (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center select-none bg-white">
              <div className="w-48 h-48 flex items-center justify-center overflow-hidden relative">
                <GlassRevealLaava
                  className="w-full h-full"
                  tileSize={140}
                  background="#ffffff"
                  logoColor="#000000"
                  loop={true}
                  speed={1}
                />
              </div>
              <p className="text-sm font-medium text-[#1D1D1D] mt-2">
                Sketching visual note...
              </p>
              <span className="text-xs text-[#9CA3AF] mt-0.5">
                Computing coordinates & derivations
              </span>
            </div>
          ) : content ? (
            <HandwritingCanvas
              content={content}
              autoPlay={true}
              onSelectClarification={(choice) => handleAskPrompt(choice)}
            />
          ) : null}
        </div>

        {/* ── 5. Clean Bottom Accent ── */}
        <div className="h-1.5 w-full bg-[#F9FAFB] border-t border-[#F3F4F6] shrink-0" />
      </div>
    </div>
  );
};
