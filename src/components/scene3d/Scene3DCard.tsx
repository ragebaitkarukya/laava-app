/**
 * Live 3D: the card. The SlipPad's paper card, with a 3D model in place of the drawing: its title bar to drag it by,
 * the model building part by part while AskLaava explains (each caption under it as it is written), follow-up topics
 * as chips, and a close button. Drag on the model to spin it, scroll to zoom.
 */

import { useState } from 'react';
import { GripVertical, Rotate3d, X } from 'lucide-react';
import { useDraggable } from '../ui/useDraggable';
import { Scene3DView } from './Scene3DView';
import type { SceneLine } from '../../lib/scene3d/protocol';

const SIZE = { w: 720, h: 520 };
const paperButton = 'flex size-8 items-center justify-center rounded-full transition-colors duration-150 hover:bg-black/5 hover:text-[var(--laava-ink)] disabled:opacity-40';

export interface Scene3DCardProps {
  lines: readonly SceneLine[];
  visible: boolean;
  /** Where cards gather: the card sits up and to the left of it. */
  dockPosition: { x: number; y: number };
  onClose: () => void;
  /** A follow-up chip was clicked: ask about that topic. */
  onAsk?: (topic: string) => void;
  /** While the model is still writing it (the card says so in its corner). */
  building?: boolean;
}

export function Scene3DCard({ lines, visible, dockPosition, onClose, onAsk, building }: Scene3DCardProps) {
  const [caption, setCaption] = useState('');
  const title = lines.find((l): l is Extract<SceneLine, { t: 'scene' }> => l.t === 'scene')?.title ?? '3D';
  const chips = lines.find((l): l is Extract<SceneLine, { t: 'done' }> => l.t === 'done')?.chips ?? [];
  const drag = useDraggable({
    storageKey: 'laava.scene3d.position',
    size: SIZE,
    defaultPosition: { x: Math.max(16, dockPosition.x - SIZE.w), y: Math.max(16, dockPosition.y - SIZE.h) },
  });

  return (
    <div
      ref={drag.elementRef}
      data-hit-region
      data-scene3d
      data-building={building || undefined}
      className={`fixed z-50 select-none duration-200 ease-[var(--laava-ease-out)] ${drag.dragging ? 'transition-[opacity,transform,visibility]' : 'transition-[opacity,transform,visibility,left,top]'} ${
        visible ? 'visible translate-y-0 scale-100 opacity-100' : 'invisible translate-y-2 scale-[0.98] opacity-0'
      }`}
      aria-hidden={!visible}
      style={{ left: `${drag.position.x}px`, top: `${drag.position.y}px`, width: `${SIZE.w}px`, height: `${SIZE.h}px` }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="laava-surface relative flex h-full w-full flex-col overflow-hidden rounded-[var(--laava-radius-paper)] border border-[var(--laava-paper-border)] bg-[var(--laava-paper)] text-[var(--laava-ink)] shadow-[var(--laava-shadow-paper)]">
        <div
          {...drag.handleProps}
          tabIndex={0}
          role="group"
          aria-label="3D card title bar. Drag, or use arrow keys, to move the card."
          className={`relative flex h-9 shrink-0 select-none items-center gap-2 border-b border-[var(--laava-paper-border)] bg-[rgb(34_37_45/3%)] pl-2.5 pr-1 touch-none ${drag.dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        >
          <GripVertical className="size-4 shrink-0 text-[var(--laava-ink-muted)]" aria-hidden />
          <div className="ml-auto flex items-center gap-0.5 text-[var(--laava-ink-muted)]">
            <span className="mr-1 flex items-center gap-1 text-[11px]" title="Drag the model to turn it; scroll to zoom">
              <Rotate3d className={`size-3.5 ${building ? 'animate-pulse' : ''}`} aria-hidden />
              {building ? 'Building…' : 'Drag to turn'}
            </span>
            <button type="button" onClick={onClose} aria-label="Close card (Esc)" title="Close (Esc)" className={paperButton}>
              <X className="size-4" />
            </button>
          </div>
        </div>

        <div className="laava-3d-stage relative min-h-0 flex-1">
          <Scene3DView lines={lines} active={visible} onCaption={setCaption} />
          <h3 className="pointer-events-none absolute left-4 top-3 text-[22px] font-bold leading-tight text-[var(--laava-ink)]" style={{ fontFamily: "'Patrick Hand', 'Caveat', cursive" }}>
            {title}
          </h3>
        </div>

        <div className="h-9 shrink-0 truncate border-t border-[var(--laava-paper-border)] px-4 py-2 text-[13px] leading-snug text-[var(--laava-ink-muted)]" data-caption>
          {caption}
        </div>
        <div className="flex h-11 shrink-0 items-center gap-2 overflow-hidden border-t border-[var(--laava-paper-border)] px-4">
          {chips.map((chip) => (
            <button
              key={chip}
              type="button"
              title={`Ask about ${chip}`}
              onClick={() => onAsk?.(chip)}
              className="inline-flex shrink-0 items-center rounded-full border border-[var(--laava-paper-border)] bg-white px-3 py-1 text-[12px] font-medium text-[var(--laava-ink)] transition-[border-color,transform] duration-150 hover:border-[var(--laava-paper-accent)] active:scale-[0.97]"
            >
              {chip}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
