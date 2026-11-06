import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/GC/Desktop/idea building/node_modules/.pnpm/@playwright+test@1.64.1/node_modules/@playwright/test/index.js');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  
  await page.goto('http://localhost:1420');
  await page.waitForTimeout(500);

  // 1. Advance through Preloader -> Screen 2 (Claude Auth)
  const continueBtn = page.locator('button:has-text("Continue")');
  await continueBtn.waitFor({ state: 'visible', timeout: 5000 });
  await continueBtn.click();
  await page.waitForTimeout(1000);

  // 2. Click "Continue with Google" -> advances to Setup Step 1
  const googleBtn = page.locator('button:has-text("Continue with Google")');
  await googleBtn.waitFor({ state: 'visible', timeout: 5000 });
  await googleBtn.click();
  await page.waitForTimeout(600);

  // Advance Setup Step 1 -> Step 2
  const step1Continue = page.locator('button:has-text("Continue")');
  await step1Continue.click();
  await page.waitForTimeout(600);

  // Advance Setup Step 2 -> Step 3
  const step2Continue = page.locator('button:has-text("Continue")');
  await step2Continue.click();
  await page.waitForTimeout(600);

  // Step 3 -> Click "Complete Setup"
  const completeBtn = page.locator('button:has-text("Complete Setup")');
  await completeBtn.click();
  await page.waitForTimeout(800);

  // Capture Mascot Screen
  await page.screenshot({
    path: 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8/screen4_mascot_favicon_circle.png'
  });
  console.log('Saved screen4_mascot_favicon_circle.png');

  // Also drag the mascot to test dragging
  const mascot = page.locator('img[alt="Laava Mascot"]').locator('..');
  const box = await mascot.boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x - 300, box.y - 150, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    await page.screenshot({
      path: 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8/screen4_mascot_dragged_new.png'
    });
    console.log('Saved screen4_mascot_dragged_new.png');
  }

  await browser.close();
})();
