/**
 * Real chat models, real screens: does the chat model mark the screen as asked, in the form the app reads, and
 * does every mark land on words that are really there?
 *
 * The screens are the pages tests/desktop/measure_ocr.mjs renders (a novel page, code, an app's toolbar), with the
 * words Windows' text reader read from them (measurements/ocr/<page>@2.json): exactly what the app sends. Each
 * question goes to the chat models the app uses for questions about the screen, through the deployed route,
 * signed in as the project's first user (a one-time link made with the service-role key in .env.server.local);
 * that user's usage is put back as it was afterwards.
 *
 *   node tests/desktop/measure_ocr.mjs 2        (once, to make the pages and their words)
 *   pnpm exec vitest run --config vitest.live.config.ts tests/live/screen-marks.live.ts
 *
 * Spends model quota: six requests with a screenshot.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { buildLaavaMessages } from '../../src/lib/laava-persona';
import { readSseDeltas } from '../../src/lib/freellmapi';
import { MARKING_CHAT_ROUTES } from '../../src/lib/model-routes';
import { fromRaw } from '../../src/lib/screen-marks/look';
import { MarkSession } from '../../src/lib/screen-marks/session';

const env = Object.fromEntries(
  readFileSync(new URL('../../.env.server.local', import.meta.url), 'utf8')
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()])
);
const ROUTE = `${env.SUPABASE_URL}/functions/v1/model`;
const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { auth: { persistSession: false } });

let token = '';
let userId = '';
let before: { messages: number; tasks: number; follow_left: number } | null = null;
const report: string[] = [];

beforeAll(async () => {
  const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1 });
  const user = list?.users?.[0];
  if (!user?.email) throw new Error('nobody has signed in to this project yet');
  userId = user.id;
  const { data: link } = await admin.auth.admin.generateLink({ type: 'magiclink', email: user.email });
  const { data: session } = await anon.auth.verifyOtp({ type: 'magiclink', token_hash: link.properties!.hashed_token });
  token = session.session!.access_token;
  ({ data: before } = await admin.from('usage').select('messages, tasks, follow_left').eq('user_id', userId).maybeSingle());
});

afterAll(async () => {
  if (before) await admin.from('usage').update(before).eq('user_id', userId);
  mkdirSync('measurements', { recursive: true });
  writeFileSync('measurements/screen-marks-live.txt', report.join('\n\n'));
  console.log(`\n${report.join('\n\n')}`);
});

const SCENES = [
  { page: 'novel', ask: 'Mark the vocabulary and interesting words on this page', min: 3 },
  { page: 'code', ask: 'Underline the line that checks whether the request worked', min: 1 },
  { page: 'app', ask: 'Where is the export button?', min: 1 },
];
const MODELS = MARKING_CHAT_ROUTES.slice(0, 2);

function look(page: string) {
  const ocr = `measurements/ocr/${page}@2.json`;
  if (!existsSync(ocr)) throw new Error(`run node tests/desktop/measure_ocr.mjs 2 first (${ocr} is missing)`);
  const words = JSON.parse(readFileSync(ocr, 'utf8')).read;
  const image = `data:image/png;base64,${readFileSync(`measurements/ocr/${page}.png`).toString('base64')}`;
  return fromRaw({ image, words, origin: [0, 0], size: [1920, 1080] }, 1, { w: 1920, h: 1080 });
}

describe('the chat model marks the screen', () => {
  for (const scene of SCENES) {
    for (const route of MODELS) {
      it(`${route.model}: "${scene.ask}"`, async () => {
        const seen = look(scene.page);
        const session = new MarkSession(seen, null);
        const messages = buildLaavaMessages([{ role: 'user', content: scene.ask }], { screenSnapshot: seen.image, marksListing: seen.listing, userProfile: { name: 'Manas' } });
        const t0 = performance.now();
        const res = await fetch(`${ROUTE}/chat/completions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-laava-kind': 'follow' },
          body: JSON.stringify({ model: route.model, messages, stream: true, temperature: 0.7, max_tokens: route.maxTokens, ...(route.reasoningEffort ? { reasoning_effort: route.reasoningEffort } : {}) }),
        });
        expect(res.ok, `${res.status} ${res.ok ? '' : await res.text()}`).toBe(true);
        let raw = '';
        let shown = '';
        for await (const delta of readSseDeltas(res.body!)) {
          raw += delta;
          shown += session.push(delta);
        }
        shown += session.end();
        const { placed, missed } = await session.settled();
        const markLines = raw.split('\n').filter((l) => l.trim().startsWith('!'));
        report.push(
          `${route.model} on ${scene.page}: "${scene.ask}" (${Math.round(performance.now() - t0)} ms)\n` +
            `  marks: ${markLines.length} written, ${placed.length} placed, ${missed.length} not found${missed.length ? ` (${missed.map((m) => `"${m.target}"`).join(', ')})` : ''}\n` +
            markLines.map((l) => `    ${l.trim()}`).join('\n') +
            `\n  reply: ${shown.trim().slice(0, 240)}`
        );
        expect(placed.length).toBeGreaterThanOrEqual(scene.min);
        expect(missed.filter((m) => !m.area)).toEqual([]);
        expect(shown).not.toMatch(/^\s*!(?:circle|underline|highlight|box|arrow)/m);
      });
    }
  }
});
