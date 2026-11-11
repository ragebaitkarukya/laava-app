import { test, expect } from '@playwright/test';
import { DIAGRAM_CARDS } from '../fixtures/diagram-cards.ts';
import { installModelReplay, askInChat } from './helpers/model-replay.ts';

/**
 * The follow-up chips under a card are buttons: clicking one asks about that
 * topic in the chat (as the user's next message), which gets a reply and a
 * new sketch like any other question.
 */
test('clicking a follow-up chip asks about that topic in the chat', async ({ page }) => {
  const lines = [...DIAGRAM_CARDS.cell, { t: 'chips', options: ['Mitochondria function', 'Plant vs animal cell'] }];
  await installModelReplay(page, { lessonLines: lines.map((l) => JSON.stringify(l)), intervalMs: 10, chatReply: 'Here is the idea.' });
  await page.setViewportSize({ width: 1400, height: 860 });
  await page.goto('/?phase=mascot');
  await askInChat(page, 'What is inside a cell?');
  await expect(page.locator('svg[role="img"][data-complete="true"]')).toHaveCount(1, { timeout: 30_000 });

  const conversation = page.getByRole('region', { name: 'Conversation' });
  const userBubbles = conversation.locator('.laava-bubble-out');
  await expect(userBubbles).toHaveCount(1);
  const lessonRequests: string[] = [];
  await page.exposeFunction('__noteLesson', (body: string) => lessonRequests.push(body));
  await page.evaluate(() => {
    const f = window.fetch;
    window.fetch = (input, init) => {
      if (typeof init?.body === 'string' && init.body.includes("AskLaava's visual explainer")) (window as any).__noteLesson(init.body);
      return f(input, init);
    };
  });

  await page.getByRole('button', { name: 'Mitochondria function' }).click();

  // The topic is sent as the user's message, answered in chat, and sketched with the conversation as context.
  await expect(userBubbles).toHaveCount(2);
  await expect(userBubbles.nth(1)).toHaveText('Mitochondria function');
  await expect(conversation.locator('.laava-bubble-in')).toHaveCount(2, { timeout: 15_000 });
  await expect.poll(() => lessonRequests.length).toBe(1);
  expect(lessonRequests[0]).toContain('Latest message: Mitochondria function');
  expect(lessonRequests[0]).toContain('What is inside a cell?');
});

test('the conversation keeps its dotted background once there are messages, and the user bubble is light', async ({ page }) => {
  await installModelReplay(page, { lessonLines: ['NONE'], intervalMs: 5 });
  await page.goto('/?phase=mascot');
  await askInChat(page, 'thanks, now explain entropy briefly');
  const conversation = page.getByRole('region', { name: 'Conversation' });
  await expect(conversation.locator('.laava-bubble-in')).toHaveCount(1, { timeout: 15_000 });
  expect(await conversation.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('radial-gradient');
  // The composer names the assistant, without a doubled "Ask".
  await expect(page.getByRole('textbox', { name: 'Prompt' }).filter({ visible: true })).toHaveAttribute('placeholder', 'AskLaava…');

  const bubble = await conversation.locator('.laava-bubble-out').first().evaluate((el) => {
    const s = getComputedStyle(el);
    return { background: s.backgroundImage, color: s.color };
  });
  // Plain white (the owner asked for white in place of the warm off-white on 2026-11-12), with near-black text on it.
  expect(bubble.background).toContain('rgb(255, 255, 255)');
  expect(bubble.color).toBe('rgb(17, 17, 17)');
});
