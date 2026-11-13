import { test, expect } from '@playwright/test';
import { installModelReplay, askInChat, openTheChat } from './helpers/model-replay.ts';

test('the assistant panel collapses and hides without losing the conversation or draft', async ({ page }) => {
  await installModelReplay(page, { lessonLines: ['NONE'], intervalMs: 5, chatReply: 'Photosynthesis turns light into sugar.' });
  await page.goto('/?phase=mascot');

  const prompt = page.getByRole('textbox', { name: 'Prompt' });
  const panel = page.getByRole('region', { name: 'AskLaava' }).or(page.locator('section[aria-label="AskLaava"]'));
  const capsule = page.getByRole('button', { name: /^Open AskLaava/ });

  // Explicit open focuses the composer.
  await askInChat(page, 'What is photosynthesis?');
  await expect(page.getByText('Photosynthesis turns light into sugar.')).toBeVisible();
  await expect(prompt).toBeFocused();

  // A draft survives collapse -> reopen.
  await prompt.fill('a half-written follow-up');
  await page.keyboard.press('Escape');
  await expect(capsule).toBeVisible();
  await expect(panel).toBeHidden();
  await capsule.click();
  await expect(prompt).toHaveValue('a half-written follow-up');
  await expect(prompt).toBeFocused();
  await expect(page.getByText('Photosynthesis turns light into sugar.')).toBeVisible();

  // Escape twice hides everything; a click on the island brings the same conversation back.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(capsule).toBeHidden();
  await expect(panel).toBeHidden();
  await openTheChat(page);
  await expect(page.getByText('Photosynthesis turns light into sugar.')).toBeVisible();
  await expect(prompt).toHaveValue('a half-written follow-up');
});

test('a reply keeps streaming while the panel is collapsed, and the capsule reports it without opening', async ({ page }) => {
  const longReply = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ');
  await installModelReplay(page, { lessonLines: ['NONE'], intervalMs: 5, chatReply: longReply });
  await page.goto('/?phase=mascot');
  await askInChat(page, 'Tell me a long story');

  await page.keyboard.press('Escape'); // collapse while the reply streams
  const capsule = page.getByRole('button', { name: /^Open AskLaava/ });
  await expect(capsule).toContainText(/Replying|Thinking/);
  await expect(capsule).toContainText(`Ask AskLaava`, { timeout: 10_000 }); // reply finished while collapsed
  await expect(page.getByRole('textbox', { name: 'Prompt' })).toBeHidden(); // it did not reopen itself

  await capsule.click();
  await expect(page.getByText('word59')).toBeVisible();
});

test('the conversation follows a long reply to the end, but not after the reader scrolls up', async ({ page }) => {
  const longReply = Array.from({ length: 220 }, (_, i) => `token${i}`).join(' ');
  await installModelReplay(page, { lessonLines: ['NONE'], intervalMs: 5, chatReply: longReply });
  await page.goto('/?phase=mascot');
  const log = page.locator('section[aria-label="AskLaava"] [aria-label="Conversation"]');
  const gap = () => log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);

  await askInChat(page, 'Tell me a long story');
  await expect(page.getByText('token219')).toBeAttached({ timeout: 15_000 });
  await expect.poll(gap).toBeLessThan(2);

  // Reader scrolls up during a second long reply: it must stay where they put it.
  await askInChat(page, 'Another long story');
  // Once the reply is well past the bottom of the view (within 48 px counts as still at the bottom).
  await expect.poll(() => log.evaluate((el) => el.scrollHeight - el.clientHeight), { timeout: 10_000 }).toBeGreaterThan(160);
  await log.evaluate((el) => (el.scrollTop = 0));
  await expect(page.getByText('token219').nth(1)).toBeAttached({ timeout: 15_000 });
  expect(await log.evaluate((el) => el.scrollTop)).toBe(0);
});
