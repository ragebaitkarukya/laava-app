import { test, expect, type Page } from '@playwright/test';
import { REFERENCE_NEURAL_NET_EVENTS } from '../fixtures/reference_neural_net.events.ts';
import { installModelReplay, askInChat } from './helpers/model-replay.ts';

const lessonLines = REFERENCE_NEURAL_NET_EVENTS.slice(0, 12).map(({ v: _v, seq: _seq, scene: _scene, ...body }) => JSON.stringify(body));

async function openCard(page: Page) {
  await installModelReplay(page, { lessonLines, intervalMs: 10 });
  await page.goto('/?phase=mascot');
  await askInChat(page, 'Draw a neural network');
  const handle = page.getByRole('group', { name: /SlipPad title bar/ });
  await expect(handle).toBeVisible();
  return handle;
}

test('the SlipPad card moves with its title bar, by keyboard, and remembers where it was put', async ({ page }) => {
  const handle = await openCard(page);
  const before = (await handle.boundingBox())!;
  const svgBefore = await page.locator('svg g[data-group]').first().evaluate((g) => (g as SVGGElement).getScreenCTM()!.f);

  // Drag by the title bar (away from its buttons).
  const grabX = before.x + before.width / 2;
  const grabY = before.y + before.height / 2;
  await page.mouse.move(grabX, grabY);
  await page.mouse.down();
  await page.mouse.move(grabX + 150, grabY + 60, { steps: 8 });
  await page.mouse.up();

  const after = (await handle.boundingBox())!;
  expect(after.x).toBeCloseTo(before.x + 150, 0);
  expect(after.y).toBeCloseTo(before.y + 60, 0);
  // The drawing moved with the card (its SVG transform follows the card).
  const svgAfter = await page.locator('svg g[data-group]').first().evaluate((g) => (g as SVGGElement).getScreenCTM()!.f);
  expect(svgAfter - svgBefore).toBeCloseTo(60, 0);

  // Arrow keys move it 16 px when the title bar has focus.
  await handle.focus();
  await page.keyboard.press('ArrowRight');
  // The card glides to its new spot; wait for it to settle.
  await expect.poll(async () => Math.round((await handle.boundingBox())!.x)).toBe(Math.round(after.x + 16));

  // Dragging far off-screen keeps the card fully inside the window.
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(-2000, -2000, { steps: 4 });
  await page.mouse.up();
  const pinned = (await handle.boundingBox())!;
  // The card sits at the 8 px margin; the title bar is inside its 1 px border.
  expect(pinned.x).toBeGreaterThanOrEqual(8);
  expect(pinned.x).toBeLessThanOrEqual(10);
  expect(pinned.y).toBeGreaterThanOrEqual(8);
  expect(pinned.y).toBeLessThanOrEqual(10);

  // The position survives a reload.
  await page.reload();
  await askInChat(page, 'Draw a neural network');
  await expect(handle).toBeVisible();
  expect(await handle.boundingBox()).toMatchObject({ x: pinned.x, y: pinned.y });
});
