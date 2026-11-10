import { test, expect } from '@playwright/test';
import { installModelReplay, askInChat } from './helpers/model-replay.ts';

test('the conversation keeps its dotted background once there are messages, and the user bubble is light', async ({ page }) => {
  await installModelReplay(page, { lessonLines: ['NONE'], intervalMs: 5 });
  await page.goto('/?phase=mascot');
  await askInChat(page, 'thanks, now explain entropy briefly');
  const conversation = page.getByRole('region', { name: 'Conversation' });
  await expect(conversation.locator('.laava-bubble-in')).toHaveCount(1, { timeout: 15_000 });
  expect(await conversation.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('radial-gradient');

  const bubble = await conversation.locator('.laava-bubble-out').first().evaluate((el) => {
    const s = getComputedStyle(el);
    return { background: s.backgroundImage, color: s.color };
  });
  // White fading to a light grey, with dark text on it.
  expect(bubble.background).toContain('rgb(255, 255, 255)');
  expect(bubble.color).toBe('rgb(18, 20, 26)');
});
