/**
 * The island: AskLaava's one surface, hanging from the top edge of the screen.
 *
 * It is a single dark shape that changes size between views instead of
 * separate windows appearing and disappearing:
 *
 *   bead      a small bar; all there is when nothing is going on
 *   pill      one line of status (an agent at work, a reply streaming)
 *   notice    what an agent just finished, for a few seconds
 *   peek      a greeting and a field to type in, while the pointer rests on it
 *   chat / agents / settings   the open island, with tabs between the three
 *
 * Every view is laid out once at its own final size and stays mounted; moving
 * between views fades one out and one in while the shape's clipping edge
 * springs from the old size to the new one (see islandMotion.ts). Nothing is
 * laid out again during the move, which is what keeps it smooth.
 *
 * Resting the pointer on the island only peeks (it closes again when the
 * pointer leaves). A click, the shortcut, or sending a message opens it, and
 * then it stays until Escape or the close button.
 */

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Bot, ChevronDown, MessageCircle, Settings as SettingsIcon, X } from 'lucide-react';
import type { SurfaceMode } from '../../lib/assistant-surface';
import { useSettings } from '../../lib/settings';
import { IslandMotion, type IslandShape } from './islandMotion';

export type IslandTab = 'chat' | 'agents' | 'settings';
export type IslandView = 'bead' | 'pill' | 'notice' | 'peek' | IslandTab;

/** The size of each view. Top corners are always square: the island is part of the screen edge. */
export const SHAPES: Record<IslandView, IslandShape> = {
  bead: { w: 76, h: 9, r: 5 },
  pill: { w: 300, h: 38, r: 19 },
  notice: { w: 380, h: 76, r: 22 },
  peek: { w: 440, h: 132, r: 24 },
  chat: { w: 440, h: 580, r: 26 },
  agents: { w: 440, h: 580, r: 26 },
  settings: { w: 760, h: 580, r: 26 },
};

const STAGE = { w: 760, h: 580 };
/** The curve where the island meets the screen edge. */
const SHOULDER = 14;
/** The pointer must rest this long before the island peeks, so passing over it does nothing. */
const PEEK_AFTER_MS = 90;
/** How long after the pointer leaves the peek closes; long enough to come back. */
const UNPEEK_AFTER_MS = 320;
/** Around the bead, the area that counts as "on it": a 9 px bar is too small a target. */
const BEAD_REACH = { w: 104, h: 16 };

/** Which view shows, from what the companion knows. The open island wins, then a peek, a notice, a status line, and last the bead. */
export function islandView(state: { surface: SurfaceMode; tab: IslandTab; peeking: boolean; notice: boolean; busy: boolean }): IslandView {
  if (state.surface === 'expanded') return state.tab;
  if (state.peeking) return 'peek';
  if (state.notice) return 'notice';
  if (state.surface === 'capsule' || state.busy) return 'pill';
  return 'bead';
}

const prefersReducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const tabButton =
  'relative flex size-8 items-center justify-center rounded-full text-[var(--laava-muted)] transition-[background-color,color,transform] duration-150 ease-[var(--laava-ease-out)] hover:bg-[var(--laava-panel-raised)] hover:text-[var(--laava-text)] active:scale-[0.94] aria-selected:bg-[var(--laava-panel-raised)] aria-selected:text-[var(--laava-text)]';

export interface IslandProps {
  surface: SurfaceMode;
  tab: IslandTab;
  onTab: (tab: IslandTab) => void;
  /** A user asked for the island: open it (and keep it open). */
  onOpen: () => void;
  onClose: () => void;
  /** One line for the pill and the top bar: what is going on right now. */
  status: { label: string; tone: 'idle' | 'working' | 'done' | 'error' };
  /** Agents are at work: the bead becomes the pill even when the island was put away. */
  busy: boolean;
  /** How many agents are running, for the badge on the Agents tab. */
  working: number;
  /** A finished job to show, when there is one and the island is not open. */
  notice: React.ReactNode | null;
  peek: React.ReactNode;
  chat: React.ReactNode;
  agents: React.ReactNode;
  settings: React.ReactNode;
}

const DOT: Record<IslandProps['status']['tone'], string> = {
  idle: 'bg-[var(--laava-muted)]',
  working: 'bg-[var(--laava-status-working)] animate-pulse',
  done: 'bg-[var(--laava-status-working)]',
  error: 'bg-[var(--laava-status-error)]',
};

export const Island: React.FC<IslandProps> = ({ surface, tab, onTab, onOpen, onClose, status, busy, working, notice, peek, chat, agents, settings }) => {
  const { openOnHover } = useSettings();
  const [peeking, setPeeking] = useState(false);
  const view = islandView({ surface, tab, peeking, notice: notice !== null, busy });
  const shape = SHAPES[view];
  const open = surface === 'expanded';

  const surfaceRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const motionRef = useRef<IslandMotion | null>(null);

  // One spring drives the clipping edge and the two shoulders, every frame, with no layout.
  useLayoutEffect(() => {
    const apply = ({ w, h, r }: IslandShape) => {
      const side = (STAGE.w - w) / 2;
      if (surfaceRef.current) surfaceRef.current.style.clipPath = `inset(0px ${side}px ${STAGE.h - h}px ${side}px round 0px 0px ${r}px ${r}px)`;
      // The shoulders shrink with a short island so the bead stays a bead.
      const scale = Math.min(1, h / (SHOULDER * 2.4));
      if (leftRef.current) leftRef.current.style.transform = `translate3d(${-w / 2 - SHOULDER}px,0,0) scale(${scale})`;
      if (rightRef.current) rightRef.current.style.transform = `translate3d(${w / 2}px,0,0) scale(${scale})`;
    };
    motionRef.current = new IslandMotion(SHAPES.bead, apply, prefersReducedMotion);
    (window as unknown as { __islandMotion?: IslandMotion }).__islandMotion = motionRef.current;
    return () => motionRef.current?.stop();
  }, []);
  useLayoutEffect(() => motionRef.current?.retarget(shape), [shape]);

  // Peeking: only while the island is not open, and only if the user wants hover to do anything.
  const timer = useRef(0);
  const peekSoon = useCallback(() => {
    window.clearTimeout(timer.current);
    if (!open && openOnHover) timer.current = window.setTimeout(() => setPeeking(true), PEEK_AFTER_MS);
  }, [open, openOnHover]);
  const unpeekSoon = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      // Someone typing in the peek keeps it, wherever the pointer went.
      const typing = document.activeElement instanceof HTMLElement && document.activeElement.closest('[data-layer="peek"]') && (document.activeElement as HTMLInputElement).value;
      if (!typing) setPeeking(false);
    }, UNPEEK_AFTER_MS);
  }, []);
  useEffect(() => {
    if (open) setPeeking(false);
    return () => window.clearTimeout(timer.current);
  }, [open]);

  const reach = view === 'bead' ? BEAD_REACH : { w: shape.w + 12, h: shape.h + 8 };

  const layer = (name: IslandView, children: React.ReactNode, className = '') => (
    <div key={name} className={`laava-island-layer ${className}`} data-layer={name} data-active={view === name} inert={view !== name} style={{ width: SHAPES[name].w, height: SHAPES[name].h, marginLeft: -SHAPES[name].w / 2 }}>
      {children}
    </div>
  );

  return (
    <div className="laava-island pointer-events-none fixed left-1/2 top-0 z-40" style={{ width: 0, height: 0 }} data-view={view}>
      {/* What the shell is told is "the UI" (clicks pass through everywhere else), and what the pointer rests on to peek. */}
      <div
        data-hit-region
        className="pointer-events-auto absolute top-0"
        style={{ width: reach.w, height: reach.h, marginLeft: -reach.w / 2 }}
        onPointerEnter={peekSoon}
        onPointerLeave={unpeekSoon}
      >
        <div ref={leftRef} className="laava-island-shoulder laava-island-shoulder-left" aria-hidden style={{ left: reach.w / 2 }} />
        <div ref={rightRef} className="laava-island-shoulder laava-island-shoulder-right" aria-hidden style={{ left: reach.w / 2 }} />
        <div ref={surfaceRef} data-no-hit className="laava-surface laava-island-surface" style={{ width: STAGE.w, height: STAGE.h, left: reach.w / 2 - STAGE.w / 2 }}>
          {layer('bead', <button type="button" className="size-full cursor-pointer" aria-label="Summon AskLaava" onClick={onOpen} />)}

          {layer(
            'pill',
            <button type="button" onClick={onOpen} aria-label={`Open AskLaava. ${status.label}`} className="flex size-full items-center gap-2 px-3 text-left">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-white p-0.5">
                <img src="/logo.png" alt="" className="size-full object-contain" />
              </span>
              {/* Status uses a shape (dot) plus text, never colour alone. */}
              <span className={`size-2 shrink-0 rounded-full ${DOT[status.tone]}`} aria-hidden />
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium" aria-live="polite">
                {status.label}
              </span>
              <ChevronDown className="size-4 shrink-0 text-[var(--laava-muted)]" aria-hidden />
            </button>
          )}

          {layer('notice', notice)}

          {layer('peek', peek)}

          {(['chat', 'agents', 'settings'] as const).map((name) =>
            layer(
              name,
              <>
                <div className="flex h-12 shrink-0 items-center gap-2 pl-4 pr-2">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-white p-0.5">
                    <img src="/logo.png" alt="" className="size-full object-contain" />
                  </span>
                  <span className="text-[13px] font-semibold tracking-tight">AskLaava</span>
                  {status.tone !== 'idle' && <span className="min-w-0 truncate text-[12px] text-[var(--laava-muted)]">· {status.label}</span>}
                  <div role="tablist" aria-label="AskLaava" className="ml-auto flex items-center gap-0.5">
                    <button type="button" role="tab" aria-selected={tab === 'chat'} aria-label="Chat" title="Chat" className={tabButton} onClick={() => onTab('chat')}>
                      <MessageCircle className="size-4" />
                    </button>
                    <button type="button" role="tab" aria-selected={tab === 'agents'} aria-label={working ? `Agents, ${working} working` : 'Agents'} title="Agents" className={tabButton} onClick={() => onTab('agents')}>
                      <Bot className="size-4" />
                      {working > 0 && <span className="absolute right-1 top-1 size-2 rounded-full bg-[var(--laava-status-working)]" aria-hidden />}
                    </button>
                    <button type="button" role="tab" aria-selected={tab === 'settings'} aria-label="Settings" title="Settings" className={tabButton} onClick={() => onTab('settings')}>
                      <SettingsIcon className="size-4" />
                    </button>
                  </div>
                  <span className="mx-1 h-4 w-px bg-[var(--laava-border)]" aria-hidden />
                  <button type="button" onClick={onClose} className={tabButton} aria-label="Hide AskLaava" title="Hide (Esc steps down)">
                    <X className="size-4" />
                  </button>
                </div>
                <div className="min-h-0 flex-1">{name === 'chat' ? chat : name === 'agents' ? agents : settings}</div>
              </>,
              'flex flex-col'
            )
          )}
        </div>
      </div>
    </div>
  );
};
