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

  const mascot = page.locator('[data-testid="desktop-mascot"]');
  await mascot.hover();
  await page.locator('[data-testid="open-slippad-btn"]').click();
  await page.locator('[data-testid="handwritten-canvas"]').waitFor({ state: 'visible', timeout: 45000 });
  await page.waitForTimeout(2000);

  const promptInput = page.locator('[data-testid="slippad-prompt-input"]');
  await promptInput.fill('explain pythagorean theorem with a diagram and steps');
  await page.locator('[data-testid="slippad-draw-btn"]').click();

  await page.locator('[data-testid="handwritten-canvas"]').waitFor({ state: 'visible', timeout: 45000 });
  await page.waitForTimeout(6000);

  // Scroll down in handwritten canvas
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="handwritten-canvas"]');
    if (el) el.scrollTop = 380;
  });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8/slippad_pythagorean_scrolled.png' });
  await browser.close();
  console.log('Done scrolled screenshot');
})();
