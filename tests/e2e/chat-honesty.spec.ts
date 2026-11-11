import { test, expect, type Page, type Route } from '@playwright/test';
import { askInChat } from './helpers/model-replay.ts';

/**
 * The owner's report: "close spotify" was answered "closed" while Spotify
 * stayed open. Chat cannot act, so a chat reply that claims an action is
 * never shown; the user reads that nothing was done instead.
 *
 * The model proxy is scripted: the agent model (the request carrying `tools`)
 * declines the message, and the chat model answers with `chatReply`, word by
 * word as a real one does.
 */
async function scriptModel(page: Page, chatReply: string, agentAnswer: 'NOT_A_TASK' | 'busy' = 'NOT_A_TASK') {
  await page.route('**/chat/completions', async (route: Route) => {
    const body = route.request().postDataJSON() as { tools?: unknown; messages: unknown[] };
    if (body.tools) {
      if (agentAnswer === 'busy') return route.fulfill({ status: 429, body: 'busy' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'NOT_A_TASK' }, finish_reason: 'stop' }] }) });
    }
    const isSketch = JSON.stringify(body.messages[0]).includes("AskLaava's visual explainer");
    const sse = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
    const words = isSketch ? ['NONE'] : chatReply.split(/(?<= )/);
    return route.fulfill({ status: 200, contentType: 'text/event-stream', body: `${words.map(sse).join('')}data: [DONE]\n\n` });
  });
}

const bubbles = (page: Page) => page.locator('.laava-bubble-in');

test('"close spotify" with no agent to do it gets a plain "nothing was done", never "closed"', async ({ page }) => {
  await scriptModel(page, 'Closed Spotify for you. Enjoy the quiet!');
  await page.goto('/?phase=mascot');
  await askInChat(page, 'close spotify');
  await expect(bubbles(page).last()).toHaveText("I can't do that one yet, so nothing was changed on your computer.");
  await expect(page.getByText(/Closed Spotify for you/)).toHaveCount(0);
  await expect(page.getByRole('status', { name: /^Agent:/ })).toHaveCount(0);
});

test('the claim is never on screen, not even while the reply arrives', async ({ page }) => {
  await scriptModel(page, "I've opened Spotify and it's now playing Apocalypse.");
  await page.goto('/?phase=mascot');
  // Watch every piece of text the conversation ever shows.
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __seen: string[] }).__seen = seen;
    new MutationObserver(() => seen.push(document.body.innerText)).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await askInChat(page, 'open spotify and play apocalypse');
  await expect(bubbles(page).last()).toHaveText("I can't do that one yet, so nothing was changed on your computer.");
  const everShown = await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen.join('\n'));
  expect(everShown).not.toMatch(/opened Spotify|now playing/i);
});

test('an honest reply to a message that sounded like a task is shown as it is', async ({ page }) => {
  await scriptModel(page, 'To close an app yourself, click the X at its top right.');
  await page.goto('/?phase=mascot');
  await askInChat(page, 'how do I close an app?');
  await expect(bubbles(page).last()).toHaveText('To close an app yourself, click the X at its top right.');
});

test('when the agents cannot be asked just now, a claim is replaced by "nothing was done, ask again"', async ({ page }) => {
  test.setTimeout(90_000);
  await scriptModel(page, 'Done! Spotify is closed.', 'busy');
  await page.goto('/?phase=mascot');
  await askInChat(page, 'close spotify');
  await expect(bubbles(page).last()).toHaveText("I couldn't get to that just now, so nothing was done. Ask me again in a minute.", { timeout: 60_000 });
});

test('ordinary conversation still streams word by word', async ({ page }) => {
  await scriptModel(page, 'The sky is blue because air scatters blue light the most.');
  await page.goto('/?phase=mascot');
  await askInChat(page, 'why is the sky blue?');
  await expect(bubbles(page).last()).toHaveText('The sky is blue because air scatters blue light the most.');
});
