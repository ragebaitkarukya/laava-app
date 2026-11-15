/**
 * The SlipPad's pen: how a drawn group's SVG nodes are prepared, how long each stroke takes, and how a stroke or
 * a line of handwriting looks part-way drawn. Shared by the SlipPad's card (SlipPadCanvas2D) and the marks drawn
 * on the screen (ScreenInk), so both are drawn by the same hand at the same pace.
 *
 * Animated nodes carry `anim-stroke` / `anim-text`; a fill (`anim-fill`) placed just before its stroke fades in as
 * the stroke closes, and one placed just before a text (the paper behind a note) appears as the writing starts.
 */

import { SLIPPAD_CONFIG } from '../../lib/drawing-engine/config.ts';

interface DrawItemBase<G> {
  id: string;
  type: string;
  group: G;
  durationMs: number;
  startedAt?: number;
}

export interface StrokeItem<G> extends DrawItemBase<G> {
  kind: 'stroke';
  el: SVGGeometryElement;
  length: number;
  /** Patterned strokes (leader lines) reveal by opacity, keeping their dash pattern. */
  dashed: boolean;
  fill: SVGElement | null;
}

export interface TextItem<G> extends DrawItemBase<G> {
  kind: 'text';
  el: SVGTextElement;
  fullText: string;
  /** Measured when the item starts drawing, so the webfont has had time to load. */
  box?: { x: number; y: number; width: number; height: number };
  fill: SVGElement | null;
}

export type DrawItem<G> = StrokeItem<G> | TextItem<G>;

/**
 * How long a pen takes to draw a stroke: a short pen-down plus its length at
 * about 700 px/s, so a ribosome dot takes ~0.1 s and a cell outline under a
 * second (it used to be a fixed 380 ms per circle and at least 400 ms per line).
 */
export function strokeDurationMs(length: number): number {
  return Math.max(70, Math.min(900, 60 + length * SLIPPAD_CONFIG.timing.penMsPerPx));
}

const fillBefore = (el: Element): SVGElement | null => {
  const prev = el.previousElementSibling;
  return prev instanceof SVGElement && prev.classList.contains('anim-fill') ? prev : null;
};

/** Measures, hides, and returns the animatable nodes of one group, in document order. */
export function prepareGroup<G>(layer: Element, group: G, groupId: string): DrawItem<G>[] {
  const items: DrawItem<G>[] = [];
  layer.querySelectorAll<SVGGeometryElement | SVGTextElement>('.anim-stroke, .anim-text').forEach((el, i) => {
    const id = el.id || `${groupId}#${i}`;
    if (el instanceof SVGTextElement) {
      const fullText = el.textContent ?? '';
      el.style.opacity = '0';
      items.push({
        kind: 'text',
        id,
        type: el.classList.contains('text-h1') ? 'title' : 'text',
        group,
        el,
        fullText,
        fill: fillBefore(el),
        // A note may say how long it takes to write (a lesson's notes, written at the pace they are said).
        durationMs: Number(el.dataset.ms) || Math.max(1, fullText.length) * SLIPPAD_CONFIG.timing.textMsPerChar,
      });
      return;
    }
    let length = 100;
    try {
      length = el.getTotalLength();
    } catch {
      // Unrenderable geometry keeps the nominal length.
    }
    const dashed = el.hasAttribute('stroke-dasharray');
    if (!dashed) {
      el.style.strokeDasharray = `${length}`;
      el.style.strokeDashoffset = `${length}`;
    }
    el.style.opacity = '0';
    const tag = el.tagName.toLowerCase();
    items.push({
      kind: 'stroke',
      id,
      type: tag === 'ellipse' || tag === 'circle' ? 'circle' : tag,
      group,
      el,
      length,
      dashed,
      fill: fillBefore(el),
      durationMs: strokeDurationMs(length),
    });
  });
  return items;
}

/** Draws `item` at `progress` (0..1) and returns the pen tip in SVG user units. */
export function drawAt<G>(item: DrawItem<G>, progress: number): { x: number; y: number } | null {
  item.el.style.opacity = '1';
  if (item.kind === 'text') {
    if (item.fill) item.fill.style.opacity = `${Math.min(1, progress * 6)}`;
    if (!item.box) {
      const b = item.el.getBBox(); // full text is still in place on the first frame
      item.box = { x: b.x, y: b.y, width: b.width, height: b.height };
    }
    const chars = Math.floor(progress * item.fullText.length);
    item.el.textContent = progress >= 1 ? item.fullText : item.fullText.slice(0, Math.max(1, chars));
    if (item.box.width <= 0) return null;
    return { x: item.box.x + item.box.width * (chars / Math.max(1, item.fullText.length)), y: item.box.y + item.box.height };
  }

  if (item.dashed) item.el.style.opacity = `${progress}`;
  else item.el.style.strokeDashoffset = `${item.length * (1 - progress)}`;
  if (item.fill && progress > 0.8) item.fill.style.opacity = `${(progress - 0.8) / 0.2}`;
  try {
    return item.el.getPointAtLength(item.length * progress);
  } catch {
    return null;
  }
}
