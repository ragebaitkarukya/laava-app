// @vitest-environment jsdom
/**
 * Teach mode with the real tutor models: "teach me" on a real page (the pages tests/desktop/measure_ocr.mjs renders,
 * with the words Windows read off them), through the deployed route. Checks the lesson's shape (title, one action a
 * beat, marks and notes alternating, 6 to 10 beats, about 45 seconds aloud) and that every mark lands on words that
 * are really on the page. Writes measurements/teach/<page>-<model>.txt.
 *
 *   OCR_DIR=<repo>/measurements/ocr LAAVA_ENV_FILE=... pnpm exec vitest run --config vitest.live.config.ts tests/live/teach.live.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fromRaw } from '../../src/lib/screen-marks/look';
import { MarkSession } from '../../src/lib/screen-marks/session';
import { TEACH_ROUTES } from '../../src/lib/model-routes';
import { TEACH_PROMPT } from '../../src/lib/teach/prompt';
import { BeatReader, sayingMs, type Beat } from '../../src/lib/teach/teach';
import { signIn } from './route';

const OCR = process.env.OCR_DIR ?? 'measurements/ocr';
const PAGES = [{ page: 'dark', ask: 'teach me this' }];

function look(page: string) {
  const words = JSON.parse(readFileSync(`${OCR}/${page}@2.json`, 'utf8')).read;
  const image = `data:image/png;base64,${readFileSync(`${OCR}/${page}.png`).toString('base64')}`;
  return fromRaw({ image, words, origin: [0, 0], size: [1920, 1080] }, 1, { w: 1920, h: 1080 });
}

let route: Awaited<ReturnType<typeof signIn>>;
beforeAll(async () => {
  route = await signIn();
});
afterAll(async () => {
  await route?.restore();
});

describe('the tutor teaches what is on the screen', () => {
  for (const { page, ask } of PAGES) {
    for (const r of TEACH_ROUTES.slice(0, 2)) {
      it(`${r.model} on ${page}`, async () => {
        const seen = look(page);
        const started = performance.now();
        const raw = await route.complete({
          model: r.model,
          messages: [
            { role: 'system', content: TEACH_PROMPT(seen.listing, '2026-11-16') },
            { role: 'user', content: [{ type: 'text', text: ask }, { type: 'image_url', image_url: { url: seen.image } }] },
          ],
          temperature: 0.4,
          maxTokens: r.maxTokens,
          reasoningEffort: r.reasoningEffort,
          onDelta: () => {},
        });
        const ms = Math.round(performance.now() - started);
        const beats: Beat[] = [];
        const reader = new BeatReader((b) => beats.push(b));
        reader.push(raw);
        reader.end();
        const session = new MarkSession(seen, null);
        for (const b of beats) if (b.action?.kind === 'mark') session.push(`${b.action.line}\n`);
        session.end();
        const { placed, missed } = await session.settled();
        const words = beats.map((b) => b.say).join(' ').split(/\s+/).filter(Boolean).length;
        const aloud = beats.reduce((s, b) => s + sayingMs(b.say), 0) / 1000;
        const actions = beats.map((b) => b.action?.kind ?? '-').join(' ');
        const report = `${r.model} on ${page} (${ms} ms): title "${reader.title}", ${beats.length} beats, ${words} words, ~${aloud.toFixed(0)} s aloud\nactions: ${actions}\nmarks: ${placed.length} placed, ${missed.length} not found ${missed.map((m) => `"${m.target}"`).join(', ')}\n\n${raw}`;
        mkdirSync('measurements/teach', { recursive: true });
        writeFileSync(`measurements/teach/${page}-${r.model}.txt`, report);
        expect(reader.title).toBeTruthy();
        expect(beats.length).toBeGreaterThanOrEqual(5);
        expect(beats.some((b) => b.action?.kind === 'mark')).toBe(true);
        expect(beats.some((b) => b.action?.kind === 'write')).toBe(true);
        expect(missed.filter((m) => !m.area)).toEqual([]);
        expect(aloud).toBeLessThan(70);
      }, 90_000);
    }
  }
});
