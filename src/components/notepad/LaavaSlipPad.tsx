import React, { useState, useEffect, useRef } from 'react';
import { SlipPadContent, generateSlipPadContent } from '../../lib/slippad-service';
import { ScreenScanResult } from '../../lib/screen-scanner';
import { HandwritingCanvas } from './HandwritingCanvas';
import { SlipPadCanvas2D } from './SlipPadCanvas2D';
import { GlassRevealLaava } from '../ui/liquid-glass-logo-reveal';
import type { LessonController } from '../../lib/lesson-controller';
import { useLesson } from './useLesson';
import { RotateCcw, Copy, Check, Pin, X } from 'lucide-react';
import { useDraggable } from '../ui/useDraggable';

const PAD_SIZE = { w: 680, h: 520 };

export interface LaavaSlipPadProps {
  visible: boolean;
  dockPosition?: { x: number; y: number };
  prompt?: string;
  screenContext?: Partial<ScreenScanResult>;
  /** The live lesson; when it has drawn something, the card shows it. */
  lesson: LessonController;
  title?: string;
  onClose: () => void;
  onPinChange?: (pinned: boolean) => void;
}

export const LaavaSlipPad: React.FC<LaavaSlipPadProps> = ({
  visible,
  dockPosition = { x: 800, y: 400 },
  prompt,
  screenContext,
  lesson,
  title,
  onClose,
  onPinChange,
}) => {
  const events = useLesson(lesson).events ?? undefined;
  const [content, setContent] = useState<SlipPadContent | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [copied, setCopied] = useState(false);
  const activeReqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const lastPromptRef = useRef<string | undefined>(undefined);

  // Trigger dynamic generation when pad becomes visible or prompt changes
  useEffect(() => {
    if (!visible) return;
    if (events) return; // If pre-compiled events are supplied, use them directly

    // Only regenerate if prompt changed or we have no content
    if (content && prompt === lastPromptRef.current) return;
    lastPromptRef.current = prompt;

    if (abortRef.current) abortRef.current.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const reqId = ++activeReqRef.current;
    setIsGenerating(true);

    generateSlipPadContent(screenContext || {}, prompt, ac.signal)
      .then((res) => {
        if (reqId === activeReqRef.current) {
          setContent(res);
          setIsGenerating(false);
        }
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        console.error('Failed to generate SlipPad note:', err);
        setIsGenerating(false);
      });

    return () => {
      ac.abort();
    };
  }, [visible, prompt, events, screenContext]);

  const { w: padWidth, h: padHeight } = PAD_SIZE;
  // Default: the side of the screen away from the mascot, vertically centred.
  const defaultPosition = {
    x: dockPosition.x > window.innerWidth / 2 ? 32 : window.innerWidth - padWidth - 32,
    y: (window.innerHeight - padHeight) / 2,
  };
  const drag = useDraggable({ storageKey: 'laava.slippad.position', size: PAD_SIZE, defaultPosition });

  if (!visible && !content) return null;

  const handleRegenerate = async () => {
    if (events) return;
    setIsGenerating(true);
    try {
      const fresh = await generateSlipPadContent(screenContext || {}, prompt);
      setContent(fresh);
    } catch (err) {
      console.error('Failed to regenerate SlipPad note:', err);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopyMarkdown = () => {
    if (!content) return;
    const text = `# ${content.title}
*${content.subtitle}*

## Key Notes
${content.handwrittenNotes.map((n) => `- ${n}`).join('\n')}
`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleTogglePin = () => {
    const next = !isPinned;
    setIsPinned(next);
    onPinChange?.(next);
  };


  const displayTitle =
    title ||
    content?.title ||
    prompt ||
    (events ? events.find((e) => e.t === 'scene.begin')?.title : null) ||
    'neural network';

  return (
    <div
      ref={drag.elementRef}
      className={`fixed z-50 transition-[opacity,transform] duration-200 ease-out select-none ${
        visible
          ? 'opacity-100 scale-100 pointer-events-auto translate-y-0'
          : 'opacity-0 scale-[0.98] pointer-events-none translate-y-2'
      }`}
      style={{
        left: `${drag.position.x}px`,
        top: `${drag.position.y}px`,
        width: `${padWidth}px`,
        height: `${padHeight}px`,
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* ── Exact Reference Storyboard Card Shell (12px radius, clean chrome, static shadow) ── */}
      <div className="relative w-full h-full rounded-xl bg-white border border-black/10 shadow-[0_16px_48px_rgba(0,0,0,0.12),0_4px_16px_rgba(0,0,0,0.04)] flex flex-col overflow-hidden">
        {/* Top Window Bar (Chrome) */}
        <div
          {...drag.handleProps}
          tabIndex={0}
          role="group"
          aria-label="SlipPad title bar. Drag, or use arrow keys, to move the card."
          className={`h-9 px-3.5 flex items-center justify-between border-b border-black/[0.06] bg-[#FAFAFA] select-none shrink-0 touch-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6957D9] ${drag.dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        >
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
          <span className="text-xs font-sans text-neutral-400 font-medium tracking-wide capitalize truncate max-w-[360px]">
            {displayTitle}
          </span>

          {/* Right: Actions (Redraw, Copy Markdown, Pin) */}
          <div className="flex items-center gap-1 text-neutral-500">
            <button
              onClick={handleRegenerate}
              disabled={isGenerating}
              title="Redraw Notes & Diagram"
              className="p-1 rounded hover:bg-black/5 hover:text-black transition cursor-pointer disabled:opacity-30"
            >
              <RotateCcw className={`w-3 h-3 ${isGenerating ? 'animate-spin' : ''}`} />
            </button>

            <button
              onClick={handleCopyMarkdown}
              disabled={!content}
              title="Copy as Markdown"
              className="p-1 rounded hover:bg-black/5 hover:text-black transition cursor-pointer disabled:opacity-30"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
            </button>

            <button
              onClick={handleTogglePin}
              title={isPinned ? 'Unpin from screen' : 'Pin to screen'}
              className={`p-1 rounded transition cursor-pointer ${
                isPinned ? 'bg-black text-white' : 'hover:bg-black/5 hover:text-black'
              }`}
            >
              <Pin className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* ── Card Content Body: Dynamic Notes & Drawing ── */}
        <div className="flex-1 w-full h-full overflow-hidden relative bg-white flex flex-col">
          {isGenerating ? (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center select-none bg-white">
              <div className="w-36 h-36 flex items-center justify-center overflow-hidden relative">
                <GlassRevealLaava
                  className="w-full h-full"
                  tileSize={120}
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
                Computing coordinates, derivations & notes
              </span>
            </div>
          ) : events ? (
            /* Pure Vector Event Engine (when protocol events supplied) */
            <SlipPadCanvas2D
              events={events}
              autoPlay={true}
            />
          ) : content ? (
            /* Dynamic Note & Diagram Canvas (benzene, math, physics, code, etc.) */
            <HandwritingCanvas
              content={content}
              autoPlay={true}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
};
