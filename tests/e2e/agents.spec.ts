import { test, expect, type Page, type Route } from '@playwright/test';
import { askInChat } from './helpers/model-replay.ts';

/**
 * Background agents in the real companion UI, with the model proxy replaced by a script.
 * An agent request is the one that carries `tools`; its scripted answer depends on how many
 * tool results the conversation already holds. Every other request is the chat (or the
 * sketch, which declines). In the browser preview "open in browser" is window.open (recorded
 * here instead of opening a tab), and the YouTube lookup fails because it needs the desktop app.
 */
type Turn = { call: [name: string, args: object] } | { say: string; afterMs?: number };

async function scriptModel(page: Page, agentTurns: Turn[], chatReply = 'Four.') {
  await page.addInitScript(() => {
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = (url) => {
      (window as unknown as { __opened: string[] }).__opened.push(String(url));
      return null;
    };
  });
  await page.route('**/chat/completions', async (route: Route) => {
    const body = route.request().postDataJSON() as { tools?: unknown; messages: { role: string; content: unknown }[] };
    if (!body.tools) {
      const isSketch = JSON.stringify(body.messages[0]).includes("AskLaava's visual explainer");
      const sse = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: `${sse(isSketch ? 'NONE' : chatReply)}data: [DONE]\n\n` });
    }
    const turn = agentTurns[body.messages.filter((m) => m.role === 'tool').length] ?? { say: 'NOT_A_TASK' };
    if ('say' in turn && turn.afterMs) await new Promise((r) => setTimeout(r, turn.afterMs));
    const message =
      'call' in turn
        ? { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: turn.call[0], arguments: JSON.stringify(turn.call[1]) } }] }
        : { role: 'assistant', content: turn.say };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ message, finish_reason: 'stop' }] }) }).catch(() => {});
  });
}

const WATCH = 'https://www.youtube.com/watch?v=5hG_nAYEC2g';
const card = (page: Page) => page.getByRole('status', { name: /^Agent:/ });

test('an errand runs as an agent: its card, the page it opens, the status line and the notice', async ({ page }) => {
  await scriptModel(page, [{ call: ['open_in_browser', { url: WATCH }] }, { say: 'Playing “How I Saved the World’s Largest Minecraft Server” by Wemmbu in Chrome.', afterMs: 400 }]);
  await page.goto('/?phase=mascot');
  await askInChat(page, 'open youtube and play the latest video by wemmbu');

  // The page is opened at its exact address, and the panel steps down to the capsule so it is not in the way.
  await expect.poll(() => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual([WATCH]);
  const capsule = page.getByRole('button', { name: /^Open AskLaava/ });
  await expect(capsule).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Prompt' })).toBeHidden();

  // Finished with the island closed: it shows what was done (in place of the status line, for a few seconds).
  const toast = page.getByRole('status').filter({ has: page.getByRole('button', { name: /Agent finished/ }) });
  await expect(toast).toContainText('Playing “How I Saved the World’s Largest Minecraft Server” by Wemmbu in Chrome.');
  await expect(capsule).toBeHidden();

  // Clicking the notification opens the conversation: the card is there, with the log of what it did.
  await toast.getByRole('button', { name: /Agent finished/ }).click();
  await expect(toast).toBeHidden();
  await expect(card(page)).toHaveAttribute('data-agent-status', 'done');
  await expect(card(page)).toContainText('Open youtube and play the latest video by wemmbu');
  await expect(card(page)).toContainText('Done');
  const log = card(page).getByRole('list', { name: 'What the agent did' });
  await expect(log).toBeHidden();
  await card(page).getByRole('button', { name: /What it did · 1 step/ }).click();
  await expect(log.getByRole('listitem')).toHaveText(/Opened youtube\.com\/watch\?v=5hG_nAYEC2g in your browser/);
});

test('the chat stays usable while an agent works, and Stop really stops it', async ({ page }) => {
  let agentRequests = 0;
  await scriptModel(page, [{ call: ['youtube_latest_video', { channel: 'wemmbu' }] }, { say: 'Should never be shown.', afterMs: 4000 }]);
  page.on('request', (req) => {
    if (req.url().includes('/chat/completions') && req.postData()?.includes('"tools"')) agentRequests++;
  });
  await page.goto('/?phase=mascot');
  await askInChat(page, 'play the latest video by wemmbu');

  // The agent is waiting on its model; the lookup's failure is already in its log. Its tile is lit while it works.
  await expect(card(page)).toHaveAttribute('data-agent-status', 'running');
  await expect(card(page).locator('.laava-track-tile')).toHaveAttribute('data-lit', 'true');

  // A chat question is answered while the agent is still running.
  const prompt = page.getByRole('textbox', { name: 'Prompt' });
  await prompt.fill('what is 2 + 2?');
  await prompt.press('Enter');
  await expect(page.getByText('Four.')).toBeVisible();
  await expect(card(page)).toHaveAttribute('data-agent-status', 'running');

  await card(page).getByRole('button', { name: 'Stop' }).click();
  await expect(card(page)).toHaveAttribute('data-agent-status', 'stopped');
  await expect(card(page).locator('.laava-track-tile')).toHaveAttribute('data-lit', 'false');
  await expect(card(page)).toContainText('Stopped before it finished.');
  await expect(card(page).getByRole('button', { name: 'Try again' })).toBeVisible();

  // Nothing more happens after the stop: no late result, and no further request to the model.
  const requestsAtStop = agentRequests;
  await page.waitForTimeout(4500);
  await expect(card(page)).toHaveAttribute('data-agent-status', 'stopped');
  await expect(page.getByText('Should never be shown.')).toHaveCount(0);
  expect(agentRequests).toBe(requestsAtStop);
});

test('several agents at once each keep their own card', async ({ page }) => {
  await scriptModel(page, [{ call: ['youtube_latest_video', { channel: 'wemmbu' }] }, { say: "YouTube couldn't be reached from the browser preview.", afterMs: 1500 }]);
  await page.goto('/?phase=mascot');
  await askInChat(page, 'play the latest video by wemmbu');
  const prompt = page.getByRole('textbox', { name: 'Prompt' });
  await prompt.fill('and put on the newest one by veritasium');
  await prompt.press('Enter');

  await expect(card(page)).toHaveCount(2);
  // Home shows how many are running and both of them, each on its own track, in the order they were asked.
  await page.getByRole('tab', { name: 'Home' }).click();
  await expect(page.locator('[data-layer="home"]').getByText('2 jobs running')).toBeVisible();
  const tracks = page.getByRole('list', { name: 'Jobs' }).getByRole('status', { name: /^Agent:/ });
  await expect(tracks).toHaveCount(2);
  await expect(tracks.nth(0)).toContainText('Play the latest video by wemmbu');
  await expect(tracks.nth(1)).toContainText('And put on the newest one by veritasium');
  // Home grew by a row for each: the last track is inside the island. Home has no field to type in (asking is done in the chat).
  const island = await page.locator('[data-hit-region]').boundingBox();
  const last = await tracks.nth(1).boundingBox();
  expect(last!.y + last!.height).toBeLessThan(island!.y + island!.height);
  await expect(page.locator('[data-layer="home"]').getByRole('textbox')).toHaveCount(0);
  // Each job has its own pastel.
  const colours = await tracks.evaluateAll((all) => all.map((el) => getComputedStyle(el).getPropertyValue('--job').trim()));
  expect(new Set(colours).size).toBe(2);
  await page.locator('[data-layer="home"]').getByRole('tab', { name: 'Chat' }).click();
  // Each finishes as failed (its only step failed) with the agent's own explanation, and offers a retry.
  const inChat = page.locator('[data-layer="chat"]').getByRole('status', { name: /^Agent:/ });
  await expect(inChat).toHaveCount(2);
  for (const one of await inChat.all()) {
    await expect(one).toHaveAttribute('data-agent-status', 'failed');
    await expect(one).toContainText("YouTube couldn't be reached from the browser preview.");
    await expect(one.getByRole('button', { name: 'Try again' })).toBeVisible();
  }
});

test('a message that only sounds like a task is answered in chat, with no agent', async ({ page }) => {
  await scriptModel(page, [{ say: 'NOT_A_TASK' }], 'Twist the lid while holding the jar under hot water.');
  await page.goto('/?phase=mascot');
  await askInChat(page, 'how do I open a stuck jar?');
  await expect(page.getByText('Twist the lid while holding the jar under hot water.')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});
