/**
 * Real models, real drawings. Each subject goes through the real lesson
 * pipeline (the real instructions, the models in DRAWING_ROUTES through the
 * deployed route (tests/live/route.ts), the real compiler) and what was drawn is saved as a picture,
 * with how long the first stroke took. Nothing is stored or scripted: this is
 * how to see what a live drawing of something looks like today.
 *
 *   pnpm exec vitest run --config vitest.live.config.ts tests/live/drawing.live.ts
 *   DRAW_OUT=some/folder  DRAW_SUBJECTS="a nephron|guard cells"  DRAW_MODEL=gemini-3.5-flash  DRAW_REASONING=low
 *
 * It spends model quota (one drawing request per subject), so it is not part of the unit run.
 * The pictures land in DRAW_OUT (default test-results/drawings); look at them.
 */

import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { streamLesson, type LessonResult } from '../../src/lib/lesson-stream.ts';
import { signIn } from './route.ts';
import { CANVAS } from '../../src/lib/diagram/compile.ts';
import type { SlipPadEvent } from '../../src/lib/drawing-engine/protocol.ts';

const OUT = process.env.DRAW_OUT ?? 'test-results/drawings';
const SUBJECTS = (process.env.DRAW_SUBJECTS ?? 'a nephron|guard cells and the stoma|chlorophyll|a neuron|the human heart|a plant cell').split('|');
/** DRAW_FILES=a.ndjson|b.ndjson: drawings already written (a model's answer, or a sheet by hand), drawn through the same pipeline with no model asked. */
const FILES = process.env.DRAW_FILES?.split('|').filter(Boolean) ?? [];

type SceneObject = Extract<SlipPadEvent, { t: 'object.add' }>['obj'];
const COLOUR: Record<string, string> = { primary: '#2563eb', secondary: '#0284c7', output: '#16a34a', error: '#dc2626', context: '#64748b', emphasis: '#d97706', structure: '#7c3aed', ink: '#1f2937' };
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** The drawn objects as a plain SVG: enough to look at shapes and labels (no pen animation, no hand wobble). */
function toSvg(title: string, objects: SceneObject[]): string {
  const body = objects
    .map((o) => {
      const c = COLOUR[o.role] ?? '#1f2937';
      if (o.type === 'path') return `<path d="${o.d}" fill="${o.fill ? c : 'none'}" fill-opacity="${o.fillOpacity ?? 0.15}" stroke="${c}" stroke-width="${o.width}" stroke-linecap="round" stroke-linejoin="round"${o.dash === 'dashed' ? ' stroke-dasharray="6 5"' : ''}/>`;
      if (o.type === 'ellipse') return `<ellipse cx="${o.center[0]}" cy="${o.center[1]}" rx="${o.rx}" ry="${o.ry}" fill="${o.fill ? c : 'none'}" fill-opacity="0.2" stroke="${c}" stroke-width="1.8"/>`;
      if (o.type === 'text') return `<text x="${o.at[0]}" y="${o.at[1]}" font-size="${o.px ?? 13}" font-weight="${o.bold ? 700 : 400}" text-anchor="${o.anchor}" fill="#1f2937" font-family="Segoe UI, Arial">${esc(o.text)}</text>`;
      return '';
    })
    .join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CANVAS.w} ${CANVAS.h}" width="${CANVAS.w * 2}" height="${CANVAS.h * 2}"><rect width="100%" height="100%" fill="#fdfbf7"/>${body}<text x="8" y="${CANVAS.h - 6}" font-size="9" fill="#94a3b8" font-family="Segoe UI, Arial">${esc(title)}</text></svg>`;
}

interface Drawn {
  subject: string;
  result: LessonResult;
  objects: SceneObject[];
  written: string;
  firstTextMs: number | null;
}

async function draw(subject: string): Promise<Drawn> {
  const objects: SceneObject[] = [];
  let written = '';
  let firstTextMs: number | null = null;
  const t0 = performance.now();
  const result = await streamLesson([{ role: 'user', content: `draw ${subject}` }], {
    intent: 'must-draw',
    onEvent: (event) => {
      if (event.t === 'object.add') objects.push(event.obj);
    },
    complete: (request) =>
      FILES.includes(subject)
        ? (async () => {
            const text = readFileSync(subject, 'utf8');
            firstTextMs = 0;
            written = text;
            request.onDelta(text);
            return text;
          })()
        : route.complete({
        ...request,
        ...(process.env.DRAW_MODEL ? { model: process.env.DRAW_MODEL } : {}),
        ...(process.env.DRAW_REASONING ? { reasoningEffort: process.env.DRAW_REASONING as 'none' | 'low' } : {}),
        onDelta: (delta) => {
          firstTextMs ??= performance.now() - t0;
          written += delta;
          request.onDelta(delta);
        },
      }),
  });
  return { subject, result, objects, written, firstTextMs };
}

const lines: string[] = [];
let route: Awaited<ReturnType<typeof signIn>>;
beforeAll(async () => {
  if (!FILES.length) route = await signIn();
});
const svgs: [name: string, svg: string][] = [];

afterAll(async () => {
  await route?.restore();
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: CANVAS.w * 2, height: CANVAS.h * 2 } });
  for (const [name, svg] of svgs) {
    await page.setContent(`<body style="margin:0">${svg}</body>`);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  }
  await browser.close();
  writeFileSync(path.join(OUT, 'summary.txt'), `${lines.join('\n')}\n`);
  console.log(`\n${lines.join('\n')}\n\npictures in ${OUT}`);
}, 120_000);

describe('live drawings', () => {
  for (const subject of FILES.length ? FILES : SUBJECTS) {
    it(`draws ${subject}`, async () => {
      if (!FILES.length) await new Promise((resolve) => setTimeout(resolve, Number(process.env.DRAW_PAUSE_MS ?? 3000)));
      const drawn = await draw(subject);
      const name = path.basename(subject).replace(/\.ndjson$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const attempt = drawn.result.attempts[drawn.result.attempts.length - 1];
      // The model that really drew it: DRAW_MODEL overrides every route's, a replayed file had none.
      const drewWith = FILES.length ? 'replayed file' : process.env.DRAW_MODEL ?? attempt?.model ?? '?';
      const labels = drawn.objects.filter((o) => o.type === 'text').length - 1;
      lines.push(
        `${subject.padEnd(28)} ${drawn.result.drew ? 'drew' : 'NOTHING'} with ${drewWith}: first word ${Math.round(drawn.firstTextMs ?? -1)} ms, first stroke ${Math.round(drawn.result.timings.firstCommitMs ?? -1)} ms, done ${Math.round(drawn.result.timings.totalMs)} ms; ${drawn.objects.length} objects, ${labels} labels` +
          (drawn.result.attempts.length > 1 ? `; tried first: ${drawn.result.attempts.slice(0, -1).map((a) => `${a.model} (${a.outcome}${a.error ? `: ${a.error.slice(0, 90)}` : ''})`).join(', ')}` : '') +
          (drawn.result.issues.length ? `; ${drawn.result.issues.length} lines dropped: ${drawn.result.issues[0].errors[0]?.slice(0, 80)}` : '')
      );
      svgs.push([name, toSvg(`${subject} · ${drewWith}`, drawn.objects)]);
      mkdirSync(OUT, { recursive: true });
      writeFileSync(path.join(OUT, `${name}.txt`), drawn.written);
      expect(drawn.result.drew, 'something should have been drawn').toBe(true);
      // A drawing has several labelled parts, and all of it is on the card.
      expect(labels).toBeGreaterThanOrEqual(3);
      const xs = drawn.objects.flatMap((o) => (o.type === 'path' ? (o.d.match(/-?\d+\.?\d*/g) ?? []).map(Number) : o.type === 'ellipse' ? [o.center[0], o.center[1]] : []));
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(-4);
      expect(Math.max(...xs)).toBeLessThanOrEqual(CANVAS.w + 4);
    });
  }
});
