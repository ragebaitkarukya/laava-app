/**
 * Compiles the model's drawing language (see spec.ts) into SlipPad protocol
 * events, which the existing validator, assembler and pen animation consume.
 *
 * - A lesson may hold up to three cards; each is its own scene.
 * - A card's title is drawn as soon as the card arrives (not before: a lesson
 *   whose card is broken must emit nothing, so the next model is tried).
 * - A card is laid out by deterministic code and fitted into a fixed canvas
 *   (scaled down only when it cannot fit), so text never overlaps and sizes
 *   are consistent from card to card.
 * - Each step draws the parts it names, plus what they need first (axes
 *   before a curve) and connections whose ends are now both drawn (edges).
 * - At the end, anything no step showed is drawn, so nothing is lost.
 */

import { CardSchema, DrawingPartSchema, LineSchema, type Card } from './spec';
import { Sketch, toSceneObject, CONTENT_AREA, type Box, type Part, type Pt } from './sketch';
import { FONT, formatScience } from './text';
import { layoutFlow } from './layouts/flow';
import { layoutCycle, layoutSequence, layoutNetwork, layoutCompare, layoutSteps, layoutTimeline } from './layouts/basic';
import { layoutPlot } from './layouts/plot';
import { layoutGeometry } from './layouts/geometry';
import { layoutReaction, layoutMolecules } from './layouts/chem';
import { drawPart, drawingFrame, drawingView, noLabels, withPoints, type DrawingLabels, type DrawingView } from './layouts/drawing';
import { layoutCircuit } from './layouts/circuit';
import { layoutAtom } from './layouts/atom';
import { layoutOptics } from './layouts/optics';
import { SLIPPAD_CONFIG } from '../drawing-engine/config';

export const CANVAS = { w: 640, h: 380 } as const;
const MARGIN = 20;
const TITLE_BASELINE = 34;
const CONTENT_TOP = 56;
const AREA = { x: MARGIN, y: CONTENT_TOP, ...CONTENT_AREA };
const MAX_GROUP = SLIPPAD_CONFIG.limits.maxObjectsPerGroup;
const MAX_NARRATION = SLIPPAD_CONFIG.limits.maxNarrationLength;
/** Small pictures may grow this much to use the card; text stays proportionate to the title. */
const MAX_UPSCALE = 1.25;
/**
 * A picture that would have to shrink below this to fit the usual canvas gets a taller canvas instead (the card
 * grows to match), up to MAX_CANVAS_H: a tall flowchart shrunk to half its size had text too small to read
 * (owner, 2026-11-13).
 */
export const READABLE_SCALE = 0.9;
export const MAX_CANVAS_H = 640;
const BOTTOM = CANVAS.h - CONTENT_TOP - CONTENT_AREA.h;

/** Protocol event without the envelope (v/seq/scene are stamped by the event stream). */
export type EventBody = Record<string, unknown> & { t: string };

export interface Laid {
  sketch: Sketch;
  /** Uniform scale applied to fit the canvas (1 = natural size). */
  k: number;
  map: (p: Pt) => Pt;
  /** The canvas this card is drawn on: the usual one, or a taller one for a picture that would otherwise be too small. */
  canvas: { w: number; h: number };
}

function draw(card: Card, compact = false): Sketch {
  const sketch = new Sketch();
  switch (card.kind) {
    case 'flow': layoutFlow(card, sketch, compact); break;
    case 'cycle': layoutCycle(card, sketch); break;
    case 'sequence': layoutSequence(card, sketch); break;
    case 'plot': layoutPlot(card, sketch); break;
    case 'network': layoutNetwork(card, sketch); break;
    case 'compare': layoutCompare(card, sketch); break;
    case 'steps': layoutSteps(card, sketch); break;
    case 'timeline': layoutTimeline(card, sketch); break;
    case 'geometry': layoutGeometry(card, sketch); break;
    case 'reaction': layoutReaction(card, sketch); break;
    case 'molecule': layoutMolecules(card, sketch); break;
    case 'circuit': layoutCircuit(card, sketch); break;
    case 'atom': layoutAtom(card, sketch); break;
    case 'optics': layoutOptics(card, sketch); break;
  }
  return sketch;
}

function fit(sketch: Sketch, b: Box = sketch.bounds(), mayGrow = true): Laid {
  const w = Math.max(1, b.maxX - b.minX);
  const h = Math.max(1, b.maxY - b.minY);
  let k = Math.min(MAX_UPSCALE, AREA.w / w, AREA.h / h);
  let areaH: number = AREA.h;
  // Too tall to be read on the usual canvas: the canvas grows downwards as far as the width allows (never past
  // natural size), and the card grows with it.
  if (mayGrow && k < READABLE_SCALE) {
    const tall = Math.min(1, AREA.w / w, (MAX_CANVAS_H - CONTENT_TOP - BOTTOM) / h);
    if (tall > k) {
      k = tall;
      areaH = Math.max(AREA.h, h * k);
    }
  }
  const ox = AREA.x + (AREA.w - w * k) / 2;
  const oy = AREA.y + (areaH - h * k) / 2;
  return { sketch, k, map: ([x, y]) => [ox + (x - b.minX) * k, oy + (y - b.minY) * k], canvas: { w: CANVAS.w, h: Math.round(CONTENT_TOP + areaH + BOTTOM) } };
}

/**
 * Lays out a card and fits it to the canvas. A flowchart is tried in both
 * directions, with normal and narrower boxes; the arrangement that ends up
 * largest on the card wins (the model's own direction on a near tie), so
 * text is shrunk as little as possible.
 */
export function layoutCard(card: Card): Laid {
  // A drawing's parts arrive one at a time, so it is fitted to its whole canvas (labels included) before any is there.
  if (card.kind === 'drawing') return fit(new Sketch(), drawingFrame(drawingView(card.box)), false);
  if (card.kind === 'flow') {
    const other = { ...card, dir: card.dir === 'LR' ? ('TB' as const) : ('LR' as const) };
    let best = fit(draw(card));
    for (const [variant, compact] of [[card, true], [other, false], [other, true]] as const) {
      if (best.k >= 1 && best.canvas.h === CANVAS.h) break;
      const laid = fit(draw(variant, compact));
      // Bigger wins; on a near tie, the one that keeps the usual card size.
      if (laid.k > best.k + 0.05 || (laid.k > best.k - 0.05 && laid.canvas.h < best.canvas.h)) best = laid;
    }
    return best;
  }
  return fit(draw(card));
}

/** A title from the card's own content, for a card that arrived without one. */
function defaultTitle(card: Card): string {
  switch (card.kind) {
    case 'reaction':
      return `${card.reactants.map((r) => r.name).join(' + ')} → ${card.products.map((p) => p.name).join(' + ')}`;
    case 'molecule':
      return card.molecules.map((m) => m.name).join(', ');
    case 'atom':
      return `${card.name ?? card.symbol} atom`;
    case 'optics':
      return `Image formed by a ${card.element.replace('-', ' ')}`;
    case 'compare':
      return card.columns.map((c) => c.title).join(' vs ');
    case 'flow':
      return card.nodes.length >= 2 ? `${card.nodes[0].text} → ${card.nodes[card.nodes.length - 1].text}` : '';
    case 'cycle':
      return card.center ?? '';
    default:
      return '';
  }
}

const normalise = (id: string) => id.trim().toLowerCase().replace(/\s*(->|→|=>|-)\s*>?/g, '>').replace(/\s+/g, '');

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max * 0.6))}…`;
}

export interface CompilerIssue {
  line: string;
  error: string;
}

/** At most this many cards per lesson. */
export const MAX_CARDS = 3;

interface CardState {
  scene: string;
  laid: Laid;
  shown: Set<string>;
  byKey: Map<string, Part>;
  beat: number;
  title: string;
  /** False until something of the card is on the page: a drawing begins with its first part that can be drawn. */
  begun: boolean;
  /** A drawing in progress: where its labels stand so far, and the part of the model's canvas it occupies. */
  labels?: DrawingLabels;
  view?: DrawingView;
  /** A drawing's named points (its joints), which its parts may use instead of numbers. */
  points?: Map<string, Pt>;
  /** Each part's closed outline drawn so far, by its id: layers line them, and a line running alongside one becomes one. */
  outlines?: Map<string, Pt[]>;
}

/**
 * Compiles a lesson that may hold several cards. Each card line starts a new
 * card (its own scene, `card-1`, `card-2`...); the title line before it names
 * it; step lines apply to the latest card; chips go to the last card.
 */
export class DiagramCompiler {
  private pendingTitle = '';
  /** Points named before the drawing's card line: they belong to the next drawing. */
  private pendingPoints = new Map<string, Pt>();
  private objects = 0;
  private groups = 0;
  private readonly cards: CardState[] = [];

  constructor(
    private readonly emitEvent: (event: EventBody) => void,
    private readonly onIssue: (issue: CompilerIssue) => void = () => {}
  ) {}

  private get current(): CardState | undefined {
    return this.cards[this.cards.length - 1];
  }

  private emit(card: CardState, event: EventBody): void {
    this.emitEvent({ ...event, scene: card.scene });
  }

  /** Handles one parsed JSON line from the model. Unknown or invalid lines are reported and skipped. */
  line(raw: unknown, source = ''): void {
    const parsed = LineSchema.safeParse(raw);
    if (!parsed.success) {
      this.onIssue({ line: source, error: parsed.error.issues[0]?.message ?? 'invalid line' });
      return;
    }
    const line = parsed.data;
    switch (line.t) {
      case 'title':
        this.pendingTitle = line.text;
        break;
      case 'plan':
        break;
      case 'card':
        this.card(raw, source);
        break;
      case 'points': {
        const into = this.current?.points ?? this.pendingPoints;
        for (const [name, p] of Object.entries(line.p))
          if (Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])) into.set(name, [p[0], p[1]]);
        break;
      }
      case 'part':
        this.part(raw, source);
        break;
      case 'step':
        this.step(line.show, line.say);
        break;
      case 'chips':
        if (line.options.length >= 2 && this.current) {
          this.emit(this.current, { t: 'chips.add', options: line.options.slice(0, 3).map((o) => clip(o, 40)) });
        }
        break;
    }
  }

  /** Finishes every card: draws what no step showed, then ends its scene. */
  end(): void {
    for (const card of this.cards) this.finish(card);
    this.cards.length = 0;
  }

  private finish(card: CardState): void {
    if (!card.begun) return; // a drawing none of whose parts could be drawn: nothing was shown, nothing to end
    const rest = card.laid.sketch.parts.filter((p) => !card.shown.has(p.id)).map((p) => p.id);
    this.reveal(card, rest, '');
    this.emit(card, { t: 'scene.end' });
  }

  private card(raw: unknown, source: string): void {
    if (this.cards.length >= MAX_CARDS) return;
    const parsed = CardSchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      this.onIssue({ line: source, error: `card: ${issue?.path.join('.')} ${issue?.message}` });
      return;
    }
    const inlineTitle = typeof (raw as { title?: unknown }).title === 'string' ? (raw as { title: string }).title : '';
    const title = inlineTitle || this.pendingTitle || defaultTitle(parsed.data);
    this.pendingTitle = '';

    const laid = layoutCard(parsed.data);
    const card: CardState = { scene: `card-${this.cards.length + 1}`, laid, shown: new Set(), byKey: new Map(), beat: 0, title, begun: false };
    if (parsed.data.kind === 'drawing') {
      card.labels = noLabels();
      card.view = drawingView(parsed.data.box);
      card.points = this.pendingPoints;
      this.pendingPoints = new Map();
      this.cards.push(card);
      for (const part of parsed.data.parts) this.part(part, source);
      return;
    }
    if (!laid.sketch.parts.length) {
      // Nothing of the card could be drawn: as with a card that fails its schema, emit nothing so the next model is tried.
      this.onIssue({ line: source, error: 'card: nothing in it could be drawn' });
      return;
    }
    for (const part of laid.sketch.parts) card.byKey.set(normalise(part.id), part);
    this.cards.push(card);
    this.begin(card, title);
  }

  /** One part of the drawing in progress: drawn at once, with its label and what is said about it. */
  private part(raw: unknown, source: string): void {
    // A model that goes straight to its parts has opened a drawing without saying so.
    if (!this.current?.labels) this.card({ t: 'card', kind: 'drawing' }, source);
    const card = this.current;
    if (!card?.labels || !card.view) return;
    const unknown = new Set<string>();
    const parsed = DrawingPartSchema.safeParse(withPoints(raw, card.points ?? new Map(), unknown));
    if (unknown.size) this.onIssue({ line: source, error: `part: points never named: ${[...unknown].join(', ')}` });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      this.onIssue({ line: source, error: `part: ${issue?.path.join('.')} ${issue?.message}` });
      return;
    }
    const shapes = drawPart(parsed.data, card.laid.sketch.parts.length, card.labels, card.view, (card.outlines ??= new Map()));
    if (!shapes.length) {
      this.onIssue({ line: source, error: `part ${parsed.data.id}: none of its shapes could be drawn` });
      return;
    }
    if (!card.begun) this.begin(card, card.title);
    const id = card.laid.sketch.has(parsed.data.id) ? `${parsed.data.id}-${card.laid.sketch.parts.length + 1}` : parsed.data.id;
    const part = card.laid.sketch.part(id);
    part.shapes.push(...shapes);
    card.byKey.set(normalise(id), part);
    this.reveal(card, [id], parsed.data.say ?? '');
  }

  private begin(card: CardState, title: string): void {
    card.begun = true;
    const text = clip(formatScience(title || 'Sketch'), SLIPPAD_CONFIG.limits.maxTitleLength);
    this.emit(card, { t: 'scene.begin', title: text, canvas: { ...card.laid.canvas }, mode: 'card' });
    if (title) {
      const group = this.openGroup(card);
      const id = this.nextId();
      this.emit(card, {
        t: 'object.add',
        group,
        obj: { type: 'text', id, role: 'primary', at: [MARGIN, TITLE_BASELINE], text: clip(text, SLIPPAD_CONFIG.limits.maxTextChars), size: 'h1', anchor: 'start', px: FONT.title, bold: true },
      });
      this.emit(card, { t: 'group.commit', group, ids: [id] });
    }
  }

  private step(show: string[], say: string): void {
    const card = this.current;
    if (!card) return;
    const wanted = show.map((s) => card.byKey.get(normalise(s))?.id).filter((id): id is string => !!id);
    this.reveal(card, wanted, say);
  }

  /** Emits the parts (with what they need and what they complete) as one beat. */
  private reveal(card: CardState, ids: string[], say: string): void {
    const { laid, shown } = card;
    const parts = new Map(laid.sketch.parts.map((p) => [p.id, p]));
    const order: Part[] = [];
    const take = (id: string) => {
      const part = parts.get(id);
      if (!part || shown.has(id)) return;
      for (const need of part.needs) take(need);
      if (shown.has(id)) return;
      shown.add(id);
      order.push(part);
    };
    ids.forEach(take);
    // Connections whose ends are now all drawn.
    let added = true;
    while (added) {
      added = false;
      for (const part of laid.sketch.parts) {
        if (!shown.has(part.id) && part.after.length && part.after.every((a) => shown.has(a))) {
          take(part.id);
          added = true;
        }
      }
    }
    const objects = order.flatMap((p) => p.shapes.map((s) => toSceneObject(s, this.nextId(), laid.map, laid.k)));
    if (!objects.length) return;

    card.beat++;
    for (let i = 0; i < objects.length; i += MAX_GROUP) {
      const chunk = objects.slice(i, i + MAX_GROUP);
      const group = this.openGroup(card);
      for (const obj of chunk) this.emit(card, { t: 'object.add', group, obj: obj as unknown as Record<string, unknown> });
      if (i === 0 && say.trim()) this.emit(card, { t: 'narration.add', beat: card.beat, text: clip(say.trim(), MAX_NARRATION) });
      this.emit(card, { t: 'group.commit', group, ids: chunk.map((o) => o.id) });
    }
  }

  private openGroup(card: CardState): string {
    const group = `g${++this.groups}`;
    this.emit(card, { t: 'group.begin', group, beat: Math.max(1, card.beat) });
    return group;
  }

  private nextId(): string {
    return `o${++this.objects}`;
  }
}
