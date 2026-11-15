import React, { useState, useEffect, useRef } from 'react';
import { SHAPES } from '../island/Island';
import { SlipPadContent, generateSlipPadContent } from '../../lib/slippad-service';
import { ScreenScanResult } from '../../lib/screen-scanner';
import { HandwritingCanvas } from './HandwritingCanvas';
import { SlipPadCanvas2D } from './SlipPadCanvas2D';
import { GlassRevealLaava } from '../ui/liquid-glass-logo-reveal';
import type { LessonController } from '../../lib/lesson-controller';
import { useLesson } from './useLesson';
import { RotateCcw, Copy, Check, X, GripVertical } from 'lucide-react';
import { useDraggable } from '../ui/useDraggable';

/** Every card is the same width so two sit side by side on a 1366-px-wide screen. */
const PAD_SIZE = { w: 640, h: 480 };
const CARD_GAP = 20;
/** The card around the drawing: title bar, padding, the narration line and the chips row (and borders). */
const CHROME_H = 151;
const DRAWING_W = PAD_SIZE.w - 34;

/**
 * The card is as tall as its drawing needs to fill the card's width: a taller canvas (a long flowchart) makes a
 * taller card rather than a smaller drawing. Never shorter than usual, never taller than the screen.
 */
export function cardHeight(canvas: { w: number; h: number } | undefined, vh = window.innerHeight): number {
  if (!canvas) return PAD_SIZE.h;
  return Math.max(PAD_SIZE.h, Math.min(vh - 32, Math.round(CHROME_H + (DRAWING_W * canvas.h) / canvas.w)));
}

const paperButton =
  'flex size-8 items-center justify-center rounded-full transition-colors duration-150 hover:bg-black/5 hover:text-[var(--laava-ink)] disabled:opacity-40';

export interface LaavaSlipPadProps {
  visible: boolean;
  dockPosition?: { x: number; y: number };
  prompt?: string;
  screenContext?: Partial<ScreenScanResult>;
  /** The live lesson; when it has drawn something, the card shows it. */
  lesson: LessonController;
  /** Which of the lesson's cards this is (0 = first). */
  cardIndex?: number;
  /** How many cards the lesson has, for default placement side by side. */
  cardCount?: number;
  title?: string;
  /** A follow-up chip on the card was clicked. */
  onAsk?: (topic: string) => void;
  onClose: () => void;
}

/**
 * Where a card opens until the user moves it. One card: the side away from the
 * mascot, at mid height, or lower down when at mid height it would reach under
 * the open island. Several: side by side along the lower part of the screen
 * when they fit, otherwise cascaded.
 */
export function defaultCardPosition(index: number, count: number, dock: { x: number; y: number }, vw = window.innerWidth, vh = window.innerHeight, h = PAD_SIZE.h) {
  const { w } = PAD_SIZE;
  const y = Math.max(16, vh - h - 72);
  if (count <= 1) {
    const x = dock.x > vw / 2 ? 32 : vw - w - 32;
    const island = { left: (vw - SHAPES.chat.w) / 2, right: (vw + SHAPES.chat.w) / 2, bottom: SHAPES.chat.h };
    const underIsland = x < island.right && x + w > island.left && (vh - h) / 2 < island.bottom;
    return { x, y: underIsland ? y : (vh - h) / 2 };
  }
  const total = count * w + (count - 1) * CARD_GAP;
  if (total <= vw - 32) return { x: (vw - total) / 2 + index * (w + CARD_GAP), y };
  return { x: 24 + index * 40, y: Math.max(16, y - index * 32) };
}

/** The stacking of SlipPads: each click puts the clicked one above every other. */
let frontMost = 0;

export const LaavaSlipPad: React.FC<LaavaSlipPadProps> = ({
  visible,
  dockPosition = { x: 800, y: 400 },
  prompt,
  screenContext,
  lesson,
  cardIndex = 0,
  cardCount = 1,
  title,
  onAsk,
  onClose,
}) => {
  const lessonCard = useLesson(lesson).cards[cardIndex];
  // The SlipPad clicked last is in front of the others (owner, 2026-11-16).
  const [front, setFront] = useState(0);
  /** A lesson's notes are written by the lesson, not drawn by a sketch: there is nothing to redraw. */
  const notes = lessonCard?.scene.startsWith('notes-') ?? false;
  const events = lessonCard?.events;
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

  const begin = events?.find((e) => e.t === 'scene.begin');
  const padWidth = PAD_SIZE.w;
  const padHeight = cardHeight(begin?.t === 'scene.begin' ? begin.canvas : undefined);
  const defaultPosition = defaultCardPosition(cardIndex, cardCount, dockPosition, window.innerWidth, window.innerHeight, padHeight);
  const drag = useDraggable({
    storageKey: cardIndex === 0 ? 'laava.slippad.position' : `laava.slippad.position.${cardIndex}`,
    size: { w: padWidth, h: padHeight },
    defaultPosition,
  });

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
    lessonCard?.title ||
    'SlipPad';

  return (
    <div
      ref={drag.elementRef}
      data-hit-region
      className={`fixed z-50 select-none duration-200 ease-[var(--laava-ease-out)] ${drag.dragging ? 'transition-[opacity,transform,visibility]' : 'transition-[opacity,transform,visibility,left,top]'} ${
        visible ? 'visible translate-y-0 scale-100 opacity-100' : 'invisible translate-y-2 scale-[0.98] opacity-0'
      }`}
      aria-hidden={!visible}
      style={{
        left: `${drag.position.x}px`,
        top: `${drag.position.y}px`,
        width: `${padWidth}px`,
        height: `${padHeight}px`,
        ...(front ? { zIndex: 50 + front } : {}),
      }}
      onClick={(e) => e.stopPropagation()}
      onPointerDownCapture={() => setFront(++frontMost)}
    >
      {/* Paper card: title bar (drag handle) + drawing */}
      <div className="laava-surface relative flex h-full w-full flex-col overflow-hidden rounded-[var(--laava-radius-paper)] border border-[var(--laava-paper-border)] bg-[var(--laava-paper)] text-[var(--laava-ink)] shadow-[var(--laava-shadow-paper)]">
        <div
          {...drag.handleProps}
          tabIndex={0}
          role="group"
          aria-label="SlipPad title bar. Drag, or use arrow keys, to move the card."
          className={`relative flex h-9 shrink-0 select-none items-center gap-2 border-b border-[var(--laava-paper-border)] bg-[rgb(34_37_45/3%)] pl-2.5 pr-1 touch-none ${drag.dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        >
          <GripVertical className="size-4 shrink-0 text-[var(--laava-ink-muted)]" aria-hidden />
          {/* Small centred title; the drawing writes the big one. */}
          <span className="pointer-events-none absolute inset-x-24 truncate text-center text-[12px] text-[var(--laava-ink-muted)]">{displayTitle}</span>

          <div className="ml-auto flex items-center gap-0.5 text-[var(--laava-ink-muted)]">
            {(events || content) && !notes && (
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
              onChip={onAsk}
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
