/**
 * The island: AskLaava's only surface, a black shape hanging from the top
 * centre of the screen.
 *
 *   bead      a small bar; all there is when nothing is going on
 *   pill      one line of status (an agent at work, a reply streaming)
 *   notice    what an agent just finished, for a few seconds
 *   home / chat / settings   the open island; the top bar switches between them
 *
 * It opens when the pointer has rested on it for a moment (passing over it
 * does nothing), on a click, or on the shortcut, and it opens on the view it
 * was last on. It closes about a second after the pointer has left, unless
 * the user is typing in it. While it is open the top of the screen darkens
 * slightly behind it.
 *
 * Every view is laid out once at its own final size and stays mounted; moving
 * between views fades one out and one in while the shape's clipping edge
 * springs from the old size to the new (see islandMotion.ts). Nothing is laid
 * out again during the move, which is what keeps it smooth.
 */

import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { ChevronDown, House, MessageCircle, Settings as SettingsIcon } from 'lucide-react';
import type { SurfaceMode } from '../../lib/assistant-surface';
import { reportHitRegionsNow } from '../../lib/desktop-shell';
import { upgradePanel } from '../../lib/upgrade-panel';
import { UpgradePanel } from './UpgradePanel';
import { useSettings } from '../../lib/settings';
import { playSound } from '../../lib/sounds';
import { ActivityIcon, type IconKind } from '../agents/ActivityIcon';
import { IslandMotion, type IslandShape } from './islandMotion';
import { TypingDots } from '../chat/TypingDots';
import { UsageRing } from './UsageRing';

export type IslandTab = 'home' | 'chat' | 'settings';
export type IslandView = 'bead' | 'pill' | 'notice' | IslandTab;

/**
 * The open island is one width whatever it shows: about a third of a 1920 px screen, and when it holds
 * the chat or the jobs it is 1.27 times as wide as it is tall (the proportions the owner asked for,
 * 2026-11-12; made a little larger the same day).
 */
const OPEN_W = 620;
const CHAT_H = 490;
/** Home is short when it only greets, and only as tall as its deck of job cards needs when it has jobs (no empty space). */
export const HOME_HEIGHT = { idle: 140, jobs: 420 };
export const homeHeight = (jobs: number) => (jobs <= 0 ? HOME_HEIGHT.idle : HOME_HEIGHT.jobs);

/** The size of each view. Top corners are always square: the island is part of the screen edge. */
export const SHAPES: Record<IslandView, IslandShape> = {
  bead: { w: 88, h: 10, r: 5 },
  pill: { w: 400, h: 40, r: 20 },
  notice: { w: 480, h: 80, r: 22 },
  home: { w: OPEN_W, h: HOME_HEIGHT.idle, r: 26 },
  chat: { w: OPEN_W, h: CHAT_H, r: 28 },
  settings: { w: 880, h: 640, r: 28 },
};

const STAGE = { w: 880, h: 640 };
/** The pointer must rest on the island this long before it opens, so passing over it does nothing. */
export const OPEN_AFTER_MS = 260;
/** After the pointer leaves (and nobody is typing in it), the island stays this long, then closes. */
export const CLOSE_AFTER_MS = 700;
/** Around the bead, the area that counts as "on it": a 10 px bar is too small a target. */
const BEAD_REACH = { w: 116, h: 16 };

/** Which view shows. The open island wins, then a notice, then a status line, and last the bead. */
export function islandView(state: { surface: SurfaceMode; tab: IslandTab; notice: boolean; busy: boolean }): IslandView {
  if (state.surface === 'expanded') return state.tab;
  if (state.notice) return 'notice';
  if (state.surface === 'capsule' || state.busy) return 'pill';
  return 'bead';
}

const prefersReducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const barButton =
  'flex h-7 w-9 items-center justify-center rounded-full text-[var(--laava-muted)] transition-[background-color,color,transform] duration-150 ease-[var(--laava-ease-out)] hover:text-[var(--laava-text)] active:scale-[0.9] aria-selected:bg-[var(--laava-panel-raised)] aria-selected:text-[var(--laava-accent)]';

/** Listening: five bars that move with how loud the microphone is right now. */
function VoiceBars({ level }: { level: number }) {
  return (
    <span className="laava-voice" aria-hidden>
      {[0.55, 0.85, 1, 0.8, 0.5].map((weight, i) => (
        <i key={i} style={{ transform: `scaleY(${Math.max(0.18, Math.min(1, level * 9 * weight))})` }} />
      ))}
    </span>
  );
}

/**
 * What AskLaava is doing in a conversation, shown on the pill's right as one colour glowing in from its edge, with a
 * small sign of it (owner, 2026-11-16, from his reference): listening blue, bars with the microphone; thinking purple,
 * three dots; speaking orange, a little equaliser.
 */
export type Mood = 'listening' | 'thinking' | 'speaking';
/**
 * The glow on the pill's right edge, and on a notice: every state that is something happening has its own colour,
 * AskLaava's own (owner, 2026-11-16: not HeyClicky's): the three moods, jobs at work, a sketch or 3D model being
 * made, done, a failure, a question waiting.
 */
export type Glow = Mood | 'working' | 'making' | 'done' | 'error' | 'asking';
/** Where the glow sits and how it moves (laava-tokens.css): sweep (the default, the owner's pick), wrap, orbit or twin. */
export type GlowShape = 'sweep' | 'wrap' | 'orbit' | 'twin';

function GlowEdge({ glow, shape }: { glow: Glow; shape: GlowShape }) {
  return <span className="laava-glow" data-glow={glow} data-shape={shape} aria-hidden />;
}

function MoodSign({ mood, level }: { mood: Mood; level?: number }) {
  return (
    <span className="laava-mood" data-mood={mood} aria-hidden>
      {mood === 'listening'
        ? [0.6, 1, 0.75, 0.9].map((w, i) => <i key={i} style={{ transform: `scaleY(${Math.max(0.25, Math.min(1, (level ?? 0.05) * 9 * w))})` }} />)
        : mood === 'thinking'
          ? [0, 1, 2].map((i) => <b key={i} />)
          : [0, 1, 2, 3].map((i) => <i key={i} />)}
    </span>
  );
}

export interface IslandProps {
  surface: SurfaceMode;
  tab: IslandTab;
  onTab: (tab: IslandTab) => void;
  /** Open the island. `byPointer` is true when the pointer resting on it did so: nothing takes the keyboard then. */
  onOpen: (byPointer: boolean) => void;
  onClose: () => void;
  /** One line for the pill: what is going on right now. `count` is how many jobs are at work; `glyph` the drawing of how the last one ended. */
  status: { label: string; tone: 'idle' | 'working' | 'done' | 'error'; count?: number; glyph?: IconKind; voice?: number; mood?: Mood; glow?: Glow };
  /** The glow on a notice (what it is about: done, a failure, a question). */
  noticeGlow?: Glow | null;
  /** Where the glow sits and how it moves. */
  glowShape?: GlowShape;
  /** Something is at work: the bead becomes the pill even when the island was put away. */
  busy: boolean;
  /** Kept open whatever the pointer does (the introduction tour opens it and shows things in it). */
  held?: boolean;
  /** How many jobs Home shows; with any, it is as tall as the chat. */
  homeRows: number;
  /** A finished job to show, when there is one and the island is not open. */
  notice: React.ReactNode | null;
  home: React.ReactNode;
  chat: React.ReactNode;
  settings: React.ReactNode;
}

const DOT: Record<IslandProps['status']['tone'], string> = {
  idle: 'bg-[var(--laava-muted)]',
  working: 'bg-[var(--laava-status-working)] animate-pulse',
  done: 'bg-[var(--laava-status-working)]',
  error: 'bg-[var(--laava-status-error)]',
};

export const Island: React.FC<IslandProps> = ({ surface, tab, onTab, onOpen, onClose, status, busy, held = false, homeRows, notice, noticeGlow = null, glowShape = 'sweep', home, chat, settings }) => {
  const heldRef = useRef(held);
  heldRef.current = held;
  const { openOnHover } = useSettings();
  const view = islandView({ surface, tab, notice: notice !== null, busy });
  const open = surface === 'expanded';
  const homeH = homeHeight(homeRows);
  const shape = view === 'home' ? { ...SHAPES.home, h: homeH } : SHAPES[view];
  // Something happening glows; an idle pill does not.
  const pillGlow: Glow | null = status.mood ?? status.glow ?? (status.tone === 'working' ? 'working' : status.tone === 'done' ? 'done' : status.tone === 'error' ? 'error' : null);

  const rootRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const motionRef = useRef<IslandMotion | null>(null);

  // One spring drives the clipping edge, every frame, with no layout.
  useLayoutEffect(() => {
    const apply = ({ w, h, r }: IslandShape) => {
      const side = (STAGE.w - w) / 2;
      if (surfaceRef.current) surfaceRef.current.style.clipPath = `inset(0px ${side}px ${STAGE.h - h}px ${side}px round 0px 0px ${r}px ${r}px)`;
    };
    motionRef.current = new IslandMotion(SHAPES.bead, apply, prefersReducedMotion);
    (window as unknown as { __islandMotion?: IslandMotion }).__islandMotion = motionRef.current;
    return () => motionRef.current?.stop();
  }, []);
  useLayoutEffect(() => motionRef.current?.retarget(shape), [shape.w, shape.h, shape.r]); // eslint-disable-line react-hooks/exhaustive-deps -- the numbers are the shape

  // Opening on a rest, closing a while after leaving. Typing in the island (focus inside it) keeps it open.
  const pointerInside = useRef(false);
  const timer = useRef(0);
  const closeIfLeft = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      // Kept open only while the user is in the middle of writing something (text in the field), not merely because
      // the field still has the cursor after a message was sent: jobs go on in the background either way.
      const field = document.activeElement as HTMLTextAreaElement | HTMLInputElement | null;
      const typing = document.hasFocus() && !!rootRef.current?.contains(field) && typeof field?.value === 'string' && field.value.trim() !== '';
      if (!pointerInside.current && !typing && !heldRef.current) onClose();
    }, CLOSE_AFTER_MS);
  }, [onClose]);
  const onEnter = () => {
    pointerInside.current = true;
    window.clearTimeout(timer.current);
    if (!open && openOnHover)
      timer.current = window.setTimeout(() => {
        onOpen(true);
        // Opening under the pointer is felt as well as seen: a short buzz of sound and a tiny shake of the island.
        playSound('open');
        const root = rootRef.current;
        if (root && !prefersReducedMotion()) {
          root.dataset.buzz = 'false';
          void root.offsetWidth; // restart the shake if it is still running
          root.dataset.buzz = 'true';
        }
      }, OPEN_AFTER_MS);
  };
  const onLeave = () => {
    pointerInside.current = false;
    window.clearTimeout(timer.current);
    if (open) closeIfLeft();
  };
  // Once open, losing the keyboard (a click in another app, or out of the field) starts the same countdown.
  useEffect(() => {
    if (!open) return;
    closeIfLeft();
    const root = rootRef.current;
    window.addEventListener('blur', closeIfLeft);
    root?.addEventListener('focusout', closeIfLeft);
    return () => {
      window.clearTimeout(timer.current);
      window.removeEventListener('blur', closeIfLeft);
      root?.removeEventListener('focusout', closeIfLeft);
    };
  }, [open, closeIfLeft]);

  const reach = view === 'bead' ? BEAD_REACH : { w: shape.w + 12, h: shape.h + 8 };
  // The shell is told of a new size at once, so a click on the part that has just opened is not passed to the app underneath.
  useLayoutEffect(() => reportHitRegionsNow(), [reach.w, reach.h]);

  const layer = (name: IslandView, children: React.ReactNode, height = SHAPES[name].h, className = '') => (
    <div key={name} className={`laava-island-layer ${className}`} data-layer={name} data-active={view === name} inert={view !== name} style={{ width: SHAPES[name].w, height, marginLeft: -SHAPES[name].w / 2 }}>
      {children}
    </div>
  );

  const topBar = (
    <div className="flex h-12 shrink-0 items-center px-3.5">
      <div role="tablist" aria-label="AskLaava" className="flex items-center rounded-full bg-[var(--laava-chip)] p-0.5">
        <button type="button" role="tab" aria-selected={tab === 'home'} aria-label="Home" title="Home" className={barButton} onClick={() => onTab('home')}>
          <House className="size-[15px]" />
        </button>
        <button type="button" role="tab" aria-selected={tab === 'chat'} aria-label="Chat" title="Chat" className={barButton} onClick={() => onTab('chat')}>
          <MessageCircle className="size-[15px]" />
        </button>
      </div>
      <span className="ml-auto mr-1.5">{open && <UsageRing />}</span>
      <button type="button" className="laava-upgrade-pill mr-1.5" onClick={() => upgradePanel.set(true)}>
        Upgrade
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'settings'}
        aria-label="Settings"
        title="Settings"
        className={`${barButton} w-7 bg-[var(--laava-chip)] aria-selected:bg-[var(--laava-panel-raised)]`}
        onClick={() => onTab(tab === 'settings' ? 'home' : 'settings')}
      >
        <SettingsIcon className="size-[15px]" />
      </button>
    </div>
  );

  return (
    <>
      {/* While the island is open, the top of the screen darkens a little behind it. */}
      {/* A light shade near the top, only behind Home's job cards. None for the chat or anything else: a dark shade over a
          video playing underneath made it look dimmed and blurred (owner, 2026-11-13). */}
      <div className="laava-island-shade" data-on={view === 'home' && homeRows > 0} aria-hidden />
      <UpgradePanel />
      <div ref={rootRef} className="laava-island pointer-events-none fixed left-1/2 top-0 z-40" style={{ width: 0, height: 0 }} data-view={view}>
        {/* What the shell is told is "the UI" (clicks pass through everywhere else), and what the pointer rests on. */}
        <div data-hit-region className="pointer-events-auto absolute top-0" style={{ width: reach.w, height: reach.h, marginLeft: -reach.w / 2 }} onPointerEnter={onEnter} onPointerLeave={onLeave} onClick={open ? undefined : () => onOpen(false)}>
          <div ref={surfaceRef} data-no-hit className="laava-surface laava-island-surface" style={{ width: STAGE.w, height: STAGE.h, left: reach.w / 2 - STAGE.w / 2 }}>
            {layer('bead', <button type="button" className="size-full cursor-pointer" aria-label="Summon AskLaava" onClick={() => onOpen(false)} />)}

            {layer(
              'pill',
              <button type="button" onClick={() => onOpen(false)} aria-label={`Open AskLaava. ${status.count ? `${status.count} ` : ''}${status.label}`} className="relative flex size-full items-center gap-2.5 px-4 text-left">
                {/* Jobs at work: how many, as a number. A job that ended: one drawing. Anything else: a dot. Never colour alone: the text says it too. */}
                {status.mood ? null : status.voice !== undefined ? (
                  <VoiceBars level={status.voice} />
                ) : status.count ? (
                  <span key={status.count} className="laava-pill-count">
                    {status.count}
                  </span>
                ) : status.glyph ? (
                  <span className={`laava-pill-glyphs ${status.tone === 'error' ? '!text-[var(--laava-status-error)]' : ''}`}>
                    <ActivityIcon kind={status.glyph} size={18} />
                  </span>
                ) : (
                  <span className={`size-2 shrink-0 rounded-full ${DOT[status.tone]}`} aria-hidden />
                )}
                <span className={`min-w-0 flex-1 truncate font-medium ${status.mood ? "pl-2 text-[14px] tracking-[0.01em]" : "text-[13px]"}`} aria-live="polite">
                  {status.label}
                </span>
                {status.mood ? (
                  <MoodSign mood={status.mood} level={status.voice} />
                ) : status.tone === 'working' ? (
                  <TypingDots pastel />
                ) : (
                  <ChevronDown className="relative size-4 shrink-0 text-[var(--laava-muted)]" aria-hidden />
                )}
                {pillGlow && <GlowEdge glow={pillGlow} shape={glowShape} />}
              </button>
            )}

            {layer(
              'notice',
              <>
                {notice && noticeGlow && <GlowEdge glow={noticeGlow} shape={glowShape} />}
                <div className="laava-glow-above size-full">{notice}</div>
              </>
            )}

            {layer(
              'home',
              <>
                {topBar}
                <div className="min-h-0 flex-1">{home}</div>
              </>,
              homeH,
              'laava-island-home flex flex-col'
            )}
            {layer(
              'chat',
              <>
                {topBar}
                <div className="min-h-0 flex-1">{chat}</div>
              </>,
              SHAPES.chat.h,
              'flex flex-col'
            )}
            {layer(
              'settings',
              <>
                {topBar}
                <div className="min-h-0 flex-1">{settings}</div>
              </>,
              SHAPES.settings.h,
              'flex flex-col'
            )}
          </div>
        </div>
      </div>
    </>
  );
};
