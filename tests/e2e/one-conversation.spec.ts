import { test, expect, type Page, type Route } from '@playwright/test';
import { askInChat } from './helpers/model-replay.ts';

/**
 * One conversation for good (owner, 2026-11-14): no History and no New chat; quit AskLaava and start it again
 * and the same chat opens with every message still there. Copies that kept separate chats have them merged.
 */
async function scriptModel(page: Page, reply: string) {
  await page.route('**/chat/completions', async (route: Route) => {
    const body = route.request().postDataJSON() as { tools?: unknown; messages: unknown[] };
    if (body.tools) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'NOT_A_TASK' }, finish_reason: 'stop' }] }) });
    const isSketch = JSON.stringify(body.messages[0]).includes("AskLaava's visual explainer");
    const sse = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
    return route.fulfill({ status: 200, contentType: 'text/event-stream', body: `${sse(isSketch ? 'NONE' : reply)}data: [DONE]\n\n` });
  });
}

const bubbles = (page: Page) => page.locator('.laava-bubble-in');

test('the chat has no History and no New chat, and every message is still there after AskLaava starts again', async ({ page }) => {
  await scriptModel(page, 'Paris is the capital of France.');
  await page.goto('/?phase=mascot');
  await askInChat(page, 'what is the capital of france?');
  await expect(bubbles(page).last()).toHaveText('Paris is the capital of France.');
  await expect(page.getByRole('button', { name: /history/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /new chat/i })).toHaveCount(0);

  // Quit and start again: the same conversation, and the next message carries on in it.
  await page.reload();
  await scriptModel(page, 'About 2.1 million people live in Paris.');
  await askInChat(page, 'how many people live there?');
  await expect(page.getByText('what is the capital of france?')).toBeVisible();
  await expect(bubbles(page)).toHaveText(['Paris is the capital of France.', 'About 2.1 million people live in Paris.']);
  await page.reload();
  await page.locator('.laava-island').getByRole('button', { name: /^(?:Summon AskLaava|Open AskLaava)/ }).first().click({ force: true });
  await expect(bubbles(page)).toHaveCount(2);
});

test('separate chats kept by an older copy become the one conversation, oldest first', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('laava.conversation')) return;
    localStorage.setItem(
      'laava.chats',
      JSON.stringify([
        { id: 'b', title: 'later', updatedAt: 2000, entries: [{ id: 'u2', role: 'user', content: 'the later question', timestamp: 2000 }, { id: 'a2', role: 'assistant', content: 'The later answer.', timestamp: 2001 }] },
        { id: 'a', title: 'first', updatedAt: 1000, entries: [{ id: 'u1', role: 'user', content: 'the first question', timestamp: 1000 }, { id: 'a1', role: 'assistant', content: 'The first answer.', timestamp: 1001 }] },
      ])
    );
  });
  await page.goto('/?phase=mascot');
  await page.locator('.laava-island').getByRole('button', { name: /^(?:Summon AskLaava|Open AskLaava)/ }).first().click({ force: true });
  await expect(bubbles(page)).toHaveText(['The first answer.', 'The later answer.']);
  expect(await page.evaluate(() => localStorage.getItem('laava.chats'))).toBeNull();
});
