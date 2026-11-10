import React, { useState, useEffect, useRef } from 'react';
import { SlipPadContent, generateSlipPadContent } from '../../lib/slippad-service';
import { ScreenScanResult } from '../../lib/screen-scanner';
import { HandwritingCanvas } from './HandwritingCanvas';
import { SlipPadCanvas2D } from './SlipPadCanvas2D';
import { GlassRevealLaava } from '../ui/liquid-glass-logo-reveal';
import type { LessonController } from '../../lib/lesson-controller';
import { useLesson } from './useLesson';
import { RotateCcw, Copy, Check, X, GripVertical } from 'lucide-react';
import { useDraggable } from '../ui/useDraggable';

const PAD_SIZE = { w: 680, h: 520 };

const paperButton =
  'flex size-8 items-center justify-center rounded-full transition-colors duration-150 hover:bg-black/5 hover:text-[var(--laava-ink)] disabled:opacity-40';

export interface LaavaSlipPadProps {
  visible: boolean;
  dockPosition?: { x: number; y: number };
  prompt?: string;
  screenContext?: Partial<ScreenScanResult>;
  /** The live lesson; when it has drawn something, the card shows it. */
  lesson: LessonController;
  title?: string;
  onClose: () => void;
}

export const LaavaSlipPad: React.FC<LaavaSlipPadProps> = ({
  visible,
  dockPosition = { x: 800, y: 400 },
  prompt,
  screenContext,
  lesson,
  title,
  onClose,
}) => {
  const events = useLesson(lesson).events ?? undefined;
  const [content, setContent] = useState<SlipPadContent | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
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


  const displayTitle =
    title ||
    content?.title ||
    prompt ||
    (events ? events.find((e) => e.t === 'scene.begin')?.title : null) ||
    'SlipPad';

  return (
    <div
      ref={drag.elementRef}
      className={`fixed z-50 select-none transition-[opacity,transform,visibility] duration-200 ease-[var(--laava-ease-out)] ${
        visible ? 'visible translate-y-0 scale-100 opacity-100' : 'invisible translate-y-2 scale-[0.98] opacity-0'
      }`}
      aria-hidden={!visible}
      style={{
        left: `${drag.position.x}px`,
        top: `${drag.position.y}px`,
        width: `${padWidth}px`,
        height: `${padHeight}px`,
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Paper card: title bar (drag handle) + drawing */}
      <div className="laava-surface relative flex h-full w-full flex-col overflow-hidden rounded-[var(--laava-radius-paper)] border border-[var(--laava-paper-border)] bg-[var(--laava-paper)] text-[var(--laava-ink)] shadow-[var(--laava-shadow-paper)]">
        <div
          {...drag.handleProps}
          tabIndex={0}
          role="group"
          aria-label="SlipPad title bar. Drag, or use arrow keys, to move the card."
          className={`flex h-11 shrink-0 select-none items-center gap-2 border-b border-[var(--laava-paper-border)] pl-3 pr-1.5 touch-none ${drag.dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        >
          <GripVertical className="size-4 shrink-0 text-[var(--laava-ink-muted)]" aria-hidden />
          <span className="truncate text-[13px] font-medium">{displayTitle}</span>

          <div className="ml-auto flex items-center gap-0.5 text-[var(--laava-ink-muted)]">
            {(events || content) && (
              <button
                type="button"
                onClick={events ? () => lesson.retry() : handleRegenerate}
                disabled={isGenerating}
                aria-label="Redraw"
                title="Redraw"
                className={paperButton}
              >
                <RotateCcw className={`size-4 ${isGenerating ? 'animate-spin' : ''}`} />
              </button>
            )}
            {content && !events && (
              <button type="button" onClick={handleCopyMarkdown} aria-label="Copy notes as Markdown" title="Copy as Markdown" className={paperButton}>
                {copied ? <Check className="size-4 text-[var(--laava-paper-accent)]" /> : <Copy className="size-4" />}
              </button>
            )}
            <button type="button" onClick={onClose} aria-label="Close card (Esc)" title="Close (Esc)" className={paperButton}>
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* ── Card Content Body: Dynamic Notes & Drawing ── */}
        <div className="relative flex h-full w-full flex-1 flex-col overflow-hidden">
          {isGenerating ? (
            <div className="flex h-full w-full select-none flex-col items-center justify-center p-6 text-center">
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
