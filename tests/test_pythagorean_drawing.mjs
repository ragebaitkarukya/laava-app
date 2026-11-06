import { createRequire } from 'module';
const require = createRequire(import.meta.url);

let chromium;
try {
  const pw = await import('@playwright/test');
  chromium = pw.chromium;
} catch {
  try {
    chromium = require('C:/Users/GC/Desktop/idea building/node_modules/.pnpm/@playwright+test@1.64.1/node_modules/@playwright/test/index.js').chromium;
  } catch (e) {
    console.error('Failed to load chromium from playwright:', e);
    process.exit(1);
  }
}

const artifactDir = 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8';

(async () => {
  console.log('--- Launching Playwright for Pythagorean Real-Time Drawing Test ---');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  page.on('console', msg => console.log('PAGE LOG:', msg.text()));
  page.on('pageerror', err => console.log('PAGE ERROR:', err.message));

  console.log('Navigating to http://localhost:1420 ...');
  await page.goto('http://localhost:1420', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);

  // 1. Advance through Preloader -> Auth -> Setup
  const continueBtn = page.locator('button:has-text("Continue")');
  await continueBtn.waitFor({ state: 'visible', timeout: 5000 });
  await continueBtn.click();
  await page.waitForTimeout(600);

  const googleBtn = page.locator('button:has-text("Continue with Google")');
  await googleBtn.waitFor({ state: 'visible', timeout: 5000 });
  await googleBtn.click();
  await page.waitForTimeout(600);

  const step1Btn = page.locator('button:has-text("Continue")');
  await step1Btn.click();
  await page.waitForTimeout(400);

  const step2Btn = page.locator('button:has-text("Continue")');
  await step2Btn.click();
  await page.waitForTimeout(400);

  const nameInput = page.locator('input[placeholder="e.g. Alex"]');
  await nameInput.fill('GC');
  await page.waitForTimeout(200);

  const completeBtn = page.locator('button:has-text("Complete Setup")');
  await completeBtn.click();
  await page.waitForTimeout(1000);

  // 2. Locate Mascot and open Slip-Pad
  console.log('Locating mascot...');
  const mascot = page.locator('[data-testid="desktop-mascot"]');
  await mascot.waitFor({ state: 'visible', timeout: 5000 });
  await mascot.hover();
  await page.waitForTimeout(500);

  const slipPadBtn = page.locator('[data-testid="open-slippad-btn"]');
  await slipPadBtn.click();
  await page.waitForTimeout(1000);

  // 3. Ask Laava: "explain pythagorean theorem with a diagram and steps"
  console.log('Writing prompt: "explain pythagorean theorem with a diagram and steps"...');
  const promptInput = page.locator('[data-testid="slippad-prompt-input"]');
  await promptInput.waitFor({ state: 'visible', timeout: 5000 });
  await promptInput.fill('explain pythagorean theorem with a diagram and steps');
  await page.waitForTimeout(200);

  const drawBtn = page.locator('[data-testid="slippad-draw-btn"]');
  await drawBtn.click();

  // 4. Wait for AI to return dynamic notes & SVG, then capture drawing in progress
  console.log('Waiting for AI to generate dynamic notes & vector sketch...');
  await page.waitForSelector('[data-testid="handwritten-canvas"]', { timeout: 25000 });

  console.log('Capturing real-time drawing in progress with fountain pen nib...');
  await page.waitForTimeout(1200);
  await page.screenshot({
    path: `${artifactDir}/pythagorean_1_drawing_in_progress.png`,
    fullPage: false,
  });
  console.log('Saved pythagorean_1_drawing_in_progress.png');

  // 5. Wait for full drawing and cursive steps to complete
  console.log('Waiting for complete geometric proof and handwritten steps...');
  await page.waitForTimeout(3600);

  // Scroll canvas to top to ensure complete view of diagram and steps
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="handwritten-canvas"]');
    if (el) el.scrollTop = 0;
  });
  await page.waitForTimeout(300);

  await page.screenshot({
    path: `${artifactDir}/pythagorean_2_full_drawing_completed.png`,
    fullPage: false,
  });
  console.log('Saved pythagorean_2_full_drawing_completed.png');

  // 6. Test switching ink color to Carbon Black
  console.log('Switching ink color to Carbon Black...');
  const blackInkBtn = page.locator('button[title="Carbon Black"]');
  if (await blackInkBtn.count() > 0) {
    await blackInkBtn.click();
    await page.waitForTimeout(400);
  }

  // 7. Click Replay to test real-time replay
  console.log('Testing Replay Hand Drawing button...');
  const replayBtn = page.locator('button[title="Replay Hand Drawing from Scratch"]');
  if (await replayBtn.count() > 0) {
    await replayBtn.click();
    await page.waitForTimeout(1800);
    await page.screenshot({
      path: `${artifactDir}/pythagorean_3_carbon_ink_replay.png`,
      fullPage: false,
    });
    console.log('Saved pythagorean_3_carbon_ink_replay.png');
  }

  await browser.close();
  console.log('--- Pythagorean Real-Time Drawing Verification Complete ---');
})().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
