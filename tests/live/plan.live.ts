/**
 * The free plan on the live server (owner, 2026-11-16: 14 agent messages, 7 voice messages a month, one thing said
 * counts once). Signed in as the project's first user; their usage is put back afterwards. Spends two short replies
 * and two short phrases of voice.
 *
 *   LAAVA_ENV_FILE=... pnpm exec vitest run --config vitest.live.config.ts tests/live/plan.live.ts
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { ROUTE, signIn } from './route';

let route: Awaited<ReturnType<typeof signIn>>;
beforeAll(async () => {
  route = await signIn();
});
afterAll(async () => {
  await route?.restore();
});
const auth = () => ({ Authorization: `Bearer ${route.token}` });
const usage = async () => (await (await fetch(`${ROUTE}/usage`, { headers: auth() })).json()) as { tasks: { used: number; limit: number }; voice: { used: number; limit: number }; resetsAt: string };
const reply = (kind: string, turn: string) =>
  fetch(`${ROUTE}/chat/completions`, {
    method: 'POST',
    headers: { ...auth(), 'Content-Type': 'application/json', 'x-laava-kind': kind, 'x-laava-turn': turn },
    body: JSON.stringify({ model: 'qwen3.8-27b', messages: [{ role: 'user', content: 'Say hi in two words.' }], max_tokens: 10, stream: false }),
  });
const speak = (turn: string) => fetch(ROUTE.replace(/\/model$/, '/voice/speak'), { method: 'POST', headers: { ...auth(), 'Content-Type': 'application/json', 'x-laava-turn': turn }, body: JSON.stringify({ text: 'Hi there.' }) });

it('counts a spoken reply as a voice message and a typed one as an agent message, once each', async () => {
  const log: string[] = [];
  const start = await usage();
  log.push(`plan: ${start.tasks.limit} agent, ${start.voice.limit} voice; used ${start.tasks.used} agent, ${start.voice.used} voice`);
  expect(start.tasks.limit).toBe(14);
  expect(start.voice.limit).toBe(7);
  const t1 = `turn-live-${Date.now()}`;
  const t2 = `turn-live-${Date.now() + 1}`;

  const spokenReply = await reply('voice', t1);
  await spokenReply.text();
  const spokenAudio = await speak(t1);
  await spokenAudio.text();
  const again = await speak(t1);
  await again.text();
  const afterVoice = await usage();
  log.push(`spoken reply: ${spokenReply.status}, its voice: ${spokenAudio.status} and ${again.status}; now ${afterVoice.tasks.used} agent, ${afterVoice.voice.used} voice`);

  const typedReply = await reply('message', t2);
  await typedReply.text();
  const typedAudio = await speak(t2);
  await typedAudio.text();
  const afterTyped = await usage();
  log.push(`typed reply: ${typedReply.status}, asked to speak it: ${typedAudio.status}; now ${afterTyped.tasks.used} agent, ${afterTyped.voice.used} voice`);
  writeFileSync('measurements/plan-live.txt', log.join('\n'));

  expect(spokenReply.status).toBe(200);
  expect(spokenAudio.status).toBe(200);
  expect(afterVoice.voice.used).toBe(start.voice.used + 1);
  expect(afterVoice.tasks.used).toBe(start.tasks.used);
  expect(typedReply.status).toBe(200);
  expect(typedAudio.status).toBe(402);
  expect(afterTyped.tasks.used).toBe(start.tasks.used + 1);
  expect(afterTyped.voice.used).toBe(start.voice.used + 1);
}, 90_000);
