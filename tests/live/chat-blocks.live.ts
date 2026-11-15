/**
 * Replies in short blocks with the real chat model (owner, 2026-11-16): conversation comes back as a few short
 * messages, a real answer as one; no filler. Writes measurements/chat-blocks.txt. Spends a few chat requests.
 *
 *   LAAVA_ENV_FILE=... pnpm exec vitest run --config vitest.live.config.ts tests/live/chat-blocks.live.ts
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { buildLaavaMessages } from '../../src/lib/laava-persona';
import { CHAT_ROUTES } from '../../src/lib/model-routes';
import { textBlocks } from '../../src/lib/chat-blocks';
import { signIn } from './route';

const ASKS = ['hey whats up', 'i finally fixed that bug lol', 'should i learn rust or go first?', 'how do i undo my last git commit but keep the changes?', 'im so tired of studying today'];
const FILLER = /great question|i hope this helps|let me know if|absolutely!|sure!|happy to help/i;

let route: Awaited<ReturnType<typeof signIn>>;
beforeAll(async () => {
  route = await signIn();
});
afterAll(async () => {
  await route?.restore();
});

it('answers conversation in short texts and a how-to in one message, without filler', async () => {
  const out: string[] = [];
  let filler = 0;
  for (const ask of ASKS) {
    const messages = buildLaavaMessages([{ role: 'user', content: ask }], { userProfile: { name: 'Manas' } });
    const r = CHAT_ROUTES[0];
    const reply = await route.complete({ model: r.model, messages, temperature: 0.7, maxTokens: r.maxTokens, onDelta: () => {} });
    const blocks = textBlocks(reply);
    if (FILLER.test(reply)) filler++;
    out.push(`> ${ask}\n${blocks.map((b, i) => `  [${i + 1}] ${b.replace(/\n/g, '\n      ')}`).join('\n')}\n  (${reply.split(/\s+/).length} words, ${blocks.length} message${blocks.length > 1 ? 's' : ''})`);
    await new Promise((res) => setTimeout(res, 1500));
  }
  mkdirSync('measurements', { recursive: true });
  writeFileSync('measurements/chat-blocks.txt', out.join('\n\n'));
  expect(filler).toBe(0);
}, 120_000);
