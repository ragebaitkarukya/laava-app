import { openTheChat } from './helpers/model-replay.ts';
import { test, expect, type Page } from '@playwright/test';

/**
 * Dictation through the real mic button, with the browser's stand-in
 * microphone (a steady test tone) and the two services scripted: the
 * transcription route returns what was "heard", the chat route tidies it.
 * What is checked is everything in between: the button records, stops,
 * sends the recording, and the tidied words land in the field, unsent.
 */
test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } });

interface Script {
  heard: string;
  tidied: string;
  transcriptionStatus?: number;
}

async function script(page: Page, s: Script) {
  const seen = { audioBytes: 0, tidyAsked: '' };
  await page.route('**/audio/transcriptions', async (route) => {
    seen.audioBytes = route.request().postDataBuffer()?.length ?? 0;
    await route.fulfill({ status: s.transcriptionStatus ?? 200, contentType: 'application/json', body: JSON.stringify({ text: s.heard }) });
  });
  await page.route('**/chat/completions', async (route) => {
    const body = route.request().postDataJSON() as { messages: { content: unknown }[] };
    seen.tidyAsked = String(body.messages.at(-1)?.content ?? '');
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: `data: ${JSON.stringify({ choices: [{ delta: { content: s.tidied } }] })}\n\ndata: [DONE]\n\n` });
  });
  return seen;
}

async function openChat(page: Page) {
  await page.goto('/?phase=mascot');
  const prompt = page.getByRole('textbox', { name: 'Prompt' }).filter({ visible: true });
  await expect(async () => {
    if (!(await prompt.isVisible())) await openTheChat(page);
    await expect(prompt).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  return prompt;
}

test('what is said lands in the field as what was meant, and is not sent', async ({ page }) => {
  const seen = await script(page, { heard: 'Open the, uh, the calculator. No no no open Spotify and play Apocalypse.', tidied: 'Open Spotify and play Apocalypse.' });
  const prompt = await openChat(page);
  await prompt.fill('Hey,');

  await page.getByRole('button', { name: 'Dictate' }).click();
  const mic = page.locator('[data-dictation]');
  await expect(mic).toHaveAttribute('data-dictation', 'listening');
  await expect(page.getByText("Listening. I'll stop when you pause, or press stop.")).toBeVisible();
  // The ring around the button follows the microphone: with the stand-in tone playing it is wider than at rest.
  // (Read from the width the app asked for, and often: the tone comes and goes, and the ring eases between widths.)
  await expect.poll(() => mic.evaluate((el: HTMLElement) => parseInt(el.style.boxShadow.match(/(\d+)px\s*$/)?.[1] ?? el.style.boxShadow.match(/ (\d+)px /)?.[1] ?? '0', 10)), { timeout: 4000, intervals: [40] }).toBeGreaterThan(3);
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Stop dictation' }).click();

  // The words are added to what was already typed, and nothing has been sent.
  await expect(prompt).toHaveValue('Hey, Open Spotify and play Apocalypse.');
  await expect(mic).toHaveAttribute('data-dictation', 'off');
  expect(seen.audioBytes).toBeGreaterThan(1500); // a real recording was uploaded
  expect(seen.tidyAsked).toContain('Open the, uh, the calculator. No no no open Spotify');
  await expect(page.locator('.laava-bubble-out')).toHaveCount(0);
});

test('if the tidy step answers instead of tidying, the words as heard are used', async ({ page }) => {
  await script(page, { heard: 'What is the capital of France?', tidied: 'The capital of France is Paris, which is also its largest city.' });
  const prompt = await openChat(page);
  await page.getByRole('button', { name: 'Dictate' }).click();
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Stop dictation' }).click();
  await expect(prompt).toHaveValue('What is the capital of France?', { timeout: 15_000 });
});

test('a failure to transcribe is said plainly and leaves the field as it was', async ({ page }) => {
  await script(page, { heard: '', tidied: '', transcriptionStatus: 500 });
  const prompt = await openChat(page);
  await prompt.fill('Keep this');
  await page.getByRole('button', { name: 'Dictate' }).click();
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Stop dictation' }).click();
  await expect(page.getByRole('alert')).toContainText("I couldn't write that down. Say it once more.");
  await expect(prompt).toHaveValue('Keep this');
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByRole('button', { name: 'Dictate' })).toBeEnabled();
});

test('Alt + Space held listens right on the island, and what was said is asked, with the chat opening on it', async ({ page }) => {
  await script(page, { heard: 'uh what is the the capital of France', tidied: 'What is the capital of France?' });
  await page.goto('/?phase=mascot');
  await page.waitForTimeout(800);
  await page.keyboard.down('Alt');
  await page.keyboard.press('Space');
  // Listening while the keys are held: the island says so and its bars move; the chat stays closed.
  const island = page.locator('.laava-island');
  await expect(island).toHaveAttribute('data-view', 'pill');
  await expect(island.getByText('Listening…')).toBeVisible();
  await expect(island.locator('.laava-voice i')).toHaveCount(5);
  await expect(page.getByRole('textbox', { name: 'Prompt' }).filter({ visible: true })).toHaveCount(0);
  await page.waitForTimeout(1200);
  // Letting go ends it; the question is asked and the chat opens on it.
  await page.keyboard.up('Alt');
  await expect(island).toHaveAttribute('data-view', 'chat', { timeout: 10_000 });
  await expect(page.locator('[data-layer="chat"]').getByText('What is the capital of France?', { exact: true })).toBeVisible();
});

test('a quick press of Alt + Space never leaves it listening (owner, 2026-11-14: "it still listened")', async ({ page }) => {
  await script(page, { heard: 'hello', tidied: 'Hello.' });
  await page.goto('/?phase=mascot');
  await page.waitForTimeout(800);
  // Pressed and let go at once, before the microphone has even opened.
  await page.keyboard.press('Alt+Space');
  await page.waitForTimeout(1500);
  await expect(page.locator('.laava-island').getByText('Listening…')).toHaveCount(0);
});

test('Alt + Space, then a brush with Alt still held: it listens, and the question is about the part marked', async ({ page }) => {
  await script(page, { heard: 'what is this', tidied: 'What is this?' });
  await page.goto('/?phase=mascot');
  await page.waitForTimeout(800);
  await page.keyboard.down('Alt');
  await page.keyboard.press('Space');
  const island = page.locator('.laava-island');
  await expect(island.getByText('Listening…')).toBeVisible();
  // Still holding Alt: brush over a part of the screen.
  await page.mouse.move(300, 300);
  await page.mouse.down();
  await page.mouse.move(460, 300, { steps: 6 });
  await page.mouse.move(620, 480, { steps: 6 });
  await page.mouse.up();
  await expect(island.getByText('Listening…')).toBeVisible();
  await page.waitForTimeout(800);
  await page.keyboard.press('Space');
  await page.keyboard.up('Alt');
  await expect(island).toHaveAttribute('data-view', 'chat', { timeout: 10_000 });
  await expect(page.getByRole('status').filter({ hasText: 'Looking only at the part you marked' })).toBeVisible();
});

test('hold to talk: Alt + Space held, then Alt let go, ends the listening at once and asks', async ({ page }) => {
  await script(page, { heard: 'what time is it in tokyo', tidied: 'What time is it in Tokyo?' });
  await page.goto('/?phase=mascot');
  await page.waitForTimeout(800);
  await page.keyboard.down('Alt');
  await page.keyboard.press('Space');
  const island = page.locator('.laava-island');
  await expect(island.getByText('Listening…')).toBeVisible();
  await page.waitForTimeout(1200); // talking, keys held
  await page.keyboard.up('Alt'); // let go: no second press
  await expect(island).toHaveAttribute('data-view', 'chat', { timeout: 10_000 });
  await expect(page.locator('[data-layer="chat"]').getByText('What time is it in Tokyo?', { exact: true })).toBeVisible();
});
