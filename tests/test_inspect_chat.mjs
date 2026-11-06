import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/GC/Desktop/idea building/node_modules/.pnpm/@playwright+test@1.64.1/node_modules/@playwright/test/index.js');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto('http://localhost:1420');
  await page.waitForTimeout(600);
  await page.locator('button:has-text("Continue")').click();
  await page.waitForTimeout(400);
  await page.locator('button:has-text("Continue with Google")').click();
  await page.waitForTimeout(400);
  await page.locator('button:has-text("Continue")').click();
  await page.waitForTimeout(300);
  await page.locator('button:has-text("Continue")').click();
  await page.waitForTimeout(300);
  await page.locator('input[placeholder="e.g. Alex"]').fill('GC');
  await page.locator('button:has-text("Complete Setup")').click();
  await page.waitForTimeout(1000);

  // Click on mascot to open Companion Chat
  const mascot = page.locator('[data-testid="desktop-mascot"]');
  await mascot.click();
  await page.waitForTimeout(800);

  // Click starter button
  const starter = page.locator('button:has-text("Scaffold a state machine for this flow")').first();
  await starter.click();

  // Capture immediately after sending (while thinking)
  await page.waitForTimeout(350);
  await page.screenshot({ path: 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8/companion_chat_thinking_dots.png' });

  await browser.close();
  console.log('Saved companion_chat_thinking_dots.png');
})();
