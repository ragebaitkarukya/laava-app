import { test, expect, type Page, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { askInChat } from './helpers/model-replay.ts';

/**
 * Live 3D (owner, 2026-11-14): built only when asked for in so many words; otherwise, for a real thing worth turning
 * round, AskLaava answers as usual and asks under its reply "Make it in 3D?". Yes builds it on a card of its own.
 */
const FAN = readFileSync(new URL('../../src/lib/scene3d/examples/fan.ndjson', import.meta.url), 'utf8');

/** The chat model replies with `reply`; the sketch model draws nothing; the 3D builder writes the fan. */
async function scriptModels(page: Page, reply: string, asked: string[]) {
  await page.route('**/chat/completions', async (route: Route) => {
    const body = route.request().postDataJSON() as { tools?: unknown; messages: unknown[] };
    if (body.tools) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'NOT_A_TASK' }, finish_reason: 'stop' }] }) });
    const system = JSON.stringify(body.messages[0]);
    const kind = system.includes("AskLaava's 3D builder") ? '3d' : system.includes("AskLaava's visual explainer") ? 'sketch' : 'chat';
    asked.push(kind);
    const sse = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
    const answer = kind === '3d' ? FAN.split(/(?<=\n)/).map(sse).join('') : sse(kind === 'sketch' ? 'NONE' : reply);
    return route.fulfill({ status: 200, contentType: 'text/event-stream', body: `${answer}data: [DONE]\n\n` });
  });
}

test('a reply about a real thing asks "Make it in 3D?"; yes builds it on its own card, with no reply asked for', async ({ page }) => {
  const asked: string[] = [];
  await scriptModels(page, 'A desk fan pushes air with spinning blades.\n[3D?]', asked);
  await page.goto('/?phase=mascot');
  await askInChat(page, 'how does a desk fan work?');
  const reply = page.locator('.laava-bubble-in').last();
  await expect(reply).toHaveText('A desk fan pushes air with spinning blades.');
  const offer = page.locator('[data-offer-3d]');
  await expect(offer).toContainText('Make it in 3D?');
  expect(asked.filter((k) => k === '3d')).toHaveLength(0);

  await offer.getByRole('button', { name: 'Yes' }).click();
  await expect(offer).toHaveCount(0);
  await expect(page.locator('.laava-bubble-in').last()).toHaveText('Building it in 3D.');
  const card = page.locator('[data-scene3d]');
  await expect(card).toBeVisible({ timeout: 15000 });
  await expect(card).toContainText('How a desk fan works');
  await expect(card.getByRole('button', { name: 'How an electric motor spins' })).toBeVisible();
  await expect(card.locator('canvas')).toHaveCount(1);
  await expect(card.locator('.laava-3d-label').first()).toBeVisible();
  // The yes was answered here: one reply from the chat model in all, and one build.
  expect(asked.filter((k) => k === 'chat')).toHaveLength(1);
  expect(asked.filter((k) => k === '3d')).toHaveLength(1);
});

test('"no" takes the question away, and nothing is built', async ({ page }) => {
  const asked: string[] = [];
  await scriptModels(page, 'Its blades push the air forward.\n[3D?]', asked);
  await page.goto('/?phase=mascot');
  await askInChat(page, 'how does a fan cool you?');
  await page.locator('[data-offer-3d]').getByRole('button', { name: 'No' }).click();
  await expect(page.locator('[data-offer-3d]')).toHaveCount(0);
  await expect(page.locator('[data-scene3d]')).toHaveCount(0);
  expect(asked).not.toContain('3d');
});

test('asking for 3D builds it at once, with no SlipPad sketch and no offer', async ({ page }) => {
  const asked: string[] = [];
  await scriptModels(page, 'Here it is: the motor turns the blades.\n[3D?]', asked);
  await page.goto('/?phase=mascot');
  await askInChat(page, 'show me a desk fan in 3D');
  await expect(page.locator('[data-scene3d]')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('[data-offer-3d]')).toHaveCount(0);
  expect(asked).not.toContain('sketch');
});
