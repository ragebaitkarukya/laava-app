import { test, expect, type Page } from '@playwright/test';
import { askInChat } from './helpers/model-replay.ts';

/**
 * Marking a part of the screen: hold Alt and brush over it with the left
 * button. A trail of pastel specks follows, the corners of the marked box show
 * for a moment, and from then on AskLaava is told its picture is only that
 * part, until Alt + a plain click clears it. (In the browser preview the
 * picture itself is a stand-in; the cut-out is made by the desktop shell.)
 */

/** Records what the chat model is sent, and answers it. */
async function watchChat(page: Page) {
  const sent: { system: string; hasPicture: boolean }[] = [];
  await page.route('**/chat/completions', async (route) => {
    const body = route.request().postDataJSON() as { tools?: unknown; messages: { role: string; content: unknown }[] };
    const sse = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
    if (body.tools) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'NOT_A_TASK' } }] }) });
    const system = String(body.messages[0].content);
    if (system.includes("AskLaava's visual explainer")) return route.fulfill({ status: 200, contentType: 'text/event-stream', body: `${sse('NONE')}data: [DONE]\n\n` });
    sent.push({ system, hasPicture: JSON.stringify(body.messages.at(-1)).includes('image_url') });
    return route.fulfill({ status: 200, contentType: 'text/event-stream', body: `${sse('It says hello.')}data: [DONE]\n\n` });
  });
  return sent;
}

async function brush(page: Page, from: [number, number], to: [number, number]) {
  await page.keyboard.down('Alt');
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move((from[0] + to[0]) / 2, from[1], { steps: 6 });
  await page.mouse.move(...to, { steps: 6 });
}

test('Alt and a brush marks a part of the screen, with a trail of specks and corners that fade', async ({ page }) => {
  await page.goto('/?phase=mascot');
  await page.waitForTimeout(600);
  await brush(page, [300, 300], [620, 480]);

  // While brushing: the canvas has specks painted on it, in more than one colour.
  const painted = await page.locator('canvas').first().evaluate((canvas: HTMLCanvasElement) => {
    const data = canvas.getContext('2d')!.getImageData(280, 280, 380, 240).data;
    const colours = new Set<string>();
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 120) colours.add(`${data[i] >> 5},${data[i + 1] >> 5},${data[i + 2] >> 5}`);
    return colours.size;
  });
  expect(painted).toBeGreaterThan(1);

  await page.mouse.up();
  await page.keyboard.up('Alt');
  // The corners of the mark show, around what was brushed, and then go.
  const corners = page.getByRole('status', { name: /^Marked/ });
  await expect(corners).toBeVisible();
  const box = (await corners.boundingBox())!;
  expect(box.x).toBeLessThan(300);
  expect(box.x + box.width).toBeGreaterThan(620);
  expect(box.y + box.height).toBeGreaterThan(480);
  await expect(corners).toHaveCount(0, { timeout: 3000 });
  // The specks are gone too: the canvas is clear and nothing is running.
  await expect
    .poll(() => page.locator('canvas').first().evaluate((canvas: HTMLCanvasElement) => canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => i % 4 === 3 && v > 0)), { timeout: 3000 })
    .toBe(false);
});

test('with a part marked, the model is told its picture is only that part; clearing it ends that', async ({ page }) => {
  const sent = await watchChat(page);
  await page.goto('/?phase=mascot');
  await page.waitForTimeout(600);
  await brush(page, [300, 300], [620, 480]);
  await page.mouse.up();
  await page.keyboard.up('Alt');

  await askInChat(page, 'hello there');
  await expect(page.getByText('It says hello.')).toBeVisible();
  // "hello there" would never send the screen on its own; a mark always does.
  expect(sent[0].hasPicture).toBe(true);
  expect(sent[0].system).toContain('only the part of the screen the user marked');
  const chip = page.getByRole('status').filter({ hasText: 'Looking only at the part you marked' });
  await expect(chip).toBeVisible();

  // The chip's own button clears the mark.
  await chip.getByRole('button', { name: 'Look at the whole screen again' }).click();
  await expect(chip).toHaveCount(0);
  const prompt = page.getByRole('textbox', { name: 'Prompt' });
  await prompt.fill('hello again');
  await prompt.press('Enter');
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].hasPicture).toBe(false);
  expect(sent[1].system).not.toContain('only the part of the screen');
});

test('Alt and a plain click clears the mark', async ({ page }) => {
  await page.goto('/?phase=mascot');
  await page.waitForTimeout(600);
  await brush(page, [300, 300], [620, 480]);
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.keyboard.press('Alt+Space');
  const chip = page.getByRole('status').filter({ hasText: 'Looking only at the part you marked' });
  await expect(chip).toBeVisible();

  await page.keyboard.down('Alt');
  await page.mouse.click(900, 700);
  await page.keyboard.up('Alt');
  await expect(chip).toHaveCount(0);
});
