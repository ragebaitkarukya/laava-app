/**
 * Compiles the model's drawing language (see spec.ts) into SlipPad protocol
 * events, which the existing validator, assembler and pen animation consume.
 *
 * - The title is drawn as soon as a valid card arrives (not before: a lesson
 *   whose card is broken must emit nothing, so the next model is tried).
 * - A card is laid out by deterministic code and fitted into a fixed canvas
 *   (scaled down only when it cannot fit), so text never overlaps and sizes
 *   are consistent from card to card.
 * - Each step draws the parts it names, plus what they need first (axes
 *   before a curve) and connections whose ends are now both drawn (edges).
 * - At the end, anything no step showed is drawn, so nothing is lost.
 */

import { CardSchema, LineSchema, type Card } from './spec';
import { Sketch, toSceneObject, CONTENT_AREA, type Part, type Pt } from './sketch';
import { FONT, formatScience } from './text';
import { layoutFlow } from './layouts/flow';
import { layoutCycle, layoutSequence, layoutNetwork, layoutCompare, layoutSteps, layoutTimeline } from './layouts/basic';
import { layoutPlot } from './layouts/plot';
import { layoutGeometry } from './layouts/geometry';
import { layoutReaction } from './layouts/chem';
import { layoutIllustration } from './layouts/illustration';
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

/** Protocol event without the envelope (v/seq/scene are stamped by the event stream). */
export type EventBody = Record<string, unknown> & { t: string };

export interface Laid {
  sketch: Sketch;
  /** Uniform scale applied to fit the canvas (1 = natural size). */
  k: number;
  map: (p: Pt) => Pt;
}

function draw(card: Card): Sketch {
  const sketch = new Sketch();
  switch (card.kind) {
    case 'flow': layoutFlow(card, sketch); break;
    case 'cycle': layoutCycle(card, sketch); break;
    case 'sequence': layoutSequence(card, sketch); break;
    case 'plot': layoutPlot(card, sketch); break;
    case 'network': layoutNetwork(card, sketch); break;
    case 'compare': layoutCompare(card, sketch); break;
    case 'steps': layoutSteps(card, sketch); break;
    case 'timeline': layoutTimeline(card, sketch); break;
    case 'geometry': layoutGeometry(card, sketch); break;
    case 'reaction': layoutReaction(card, sketch); break;
    case 'illustration': layoutIllustration(card, sketch); break;
  }
  return sketch;
}

function fit(sketch: Sketch): Laid {
  const b = sketch.bounds();
  const w = Math.max(1, b.maxX - b.minX);
  const h = Math.max(1, b.maxY - b.minY);
  const k = Math.min(MAX_UPSCALE, AREA.w / w, AREA.h / h);
  const ox = AREA.x + (AREA.w - w * k) / 2;
  const oy = AREA.y + (AREA.h - h * k) / 2;
  return { sketch, k, map: ([x, y]) => [ox + (x - b.minX) * k, oy + (y - b.minY) * k] };
}

/** Lays out a card and fits it to the canvas. A flowchart is tried in both directions; the larger fit wins. */
export function layoutCard(card: Card): Laid {
  if (card.kind === 'flow') {
    const other = { ...card, dir: card.dir === 'LR' ? ('TB' as const) : ('LR' as const) };
    const a = fit(draw(card));
    const b = fit(draw(other));
    return b.k > a.k + 0.05 ? b : a;
  }
  return fit(draw(card));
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

export class DiagramCompiler {
  private started = false;
  private pendingTitle = '';
  private beat = 0;
  private objects = 0;
  private groups = 0;
  private laid: Laid | null = null;
  private readonly shown = new Set<string>();
  private readonly byKey = new Map<string, Part>();

  constructor(
    private readonly emit: (event: EventBody) => void,
    private readonly onIssue: (issue: CompilerIssue) => void = () => {}
  ) {}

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
        this.pendingTitle ||= line.text;
        break;
      case 'card':
        this.card(raw, source);
        break;
      case 'step':
        this.step(line.show, line.say);
        break;
      case 'chips':
        if (line.options.length >= 2 && this.started) {
          this.emit({ t: 'chips.add', options: line.options.slice(0, 3).map((o) => clip(o, 40)) });
        }
        break;
    }
  }

  /** Draws whatever no step showed, then ends the scene. */
  end(): void {
    if (!this.started) return;
    if (this.laid) {
      const rest = this.laid.sketch.parts.filter((p) => !this.shown.has(p.id)).map((p) => p.id);
      this.reveal(rest, '');
    }
    this.emit({ t: 'scene.end' });
  }

  private begin(title: string): void {
    if (this.started) return;
    this.started = true;
    const text = clip(formatScience(title || 'Sketch'), SLIPPAD_CONFIG.limits.maxTitleLength);
    this.emit({ t: 'scene.begin', title: text, canvas: { ...CANVAS }, mode: 'card' });
    if (title) {
      const group = this.openGroup();
      const id = this.nextId();
      this.emit({
        t: 'object.add',
        group,
        obj: { type: 'text', id, role: 'primary', at: [MARGIN, TITLE_BASELINE], text: clip(text, SLIPPAD_CONFIG.limits.maxTextChars), size: 'h1', anchor: 'start', px: FONT.title, bold: true },
      });
      this.emit({ t: 'group.commit', group, ids: [id] });
    }
  }

  private card(raw: unknown, source: string): void {
    if (this.laid) return; // one picture per lesson
    const parsed = CardSchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      this.onIssue({ line: source, error: `card: ${issue?.path.join('.')} ${issue?.message}` });
      return;
    }
    this.laid = layoutCard(parsed.data);
    this.begin(this.pendingTitle);
    for (const part of this.laid.sketch.parts) this.byKey.set(normalise(part.id), part);
  }

  private step(show: string[], say: string): void {
    if (!this.laid) return;
    const wanted = show.map((s) => this.byKey.get(normalise(s))?.id).filter((id): id is string => !!id);
    this.reveal(wanted, say);
  }

  /** Emits the parts (with what they need and what they complete) as one beat. */
  private reveal(ids: string[], say: string): void {
    const laid = this.laid!;
    const parts = new Map(laid.sketch.parts.map((p) => [p.id, p]));
    const order: Part[] = [];
    const take = (id: string) => {
      const part = parts.get(id);
      if (!part || this.shown.has(id)) return;
      for (const need of part.needs) take(need);
      if (this.shown.has(id)) return;
      this.shown.add(id);
      order.push(part);
    };
    ids.forEach(take);
    // Connections whose ends are now all drawn.
    let added = true;
    while (added) {
      added = false;
      for (const part of laid.sketch.parts) {
        if (!this.shown.has(part.id) && part.after.length && part.after.every((a) => this.shown.has(a))) {
          take(part.id);
          added = true;
        }
      }
    }
    const objects = order.flatMap((p) => p.shapes.map((s) => toSceneObject(s, this.nextId(), laid.map, laid.k)));
    if (!objects.length) return;

    this.beat++;
    for (let i = 0; i < objects.length; i += MAX_GROUP) {
      const chunk = objects.slice(i, i + MAX_GROUP);
      const group = this.openGroup();
      for (const obj of chunk) this.emit({ t: 'object.add', group, obj: obj as unknown as Record<string, unknown> });
      if (i === 0 && say.trim()) this.emit({ t: 'narration.add', beat: this.beat, text: clip(say.trim(), MAX_NARRATION) });
      this.emit({ t: 'group.commit', group, ids: chunk.map((o) => o.id) });
    }
  }

  private openGroup(): string {
    const group = `g${++this.groups}`;
    this.emit({ t: 'group.begin', group, beat: Math.max(1, this.beat) });
    return group;
  }

  private nextId(): string {
    return `o${++this.objects}`;
  }
}
