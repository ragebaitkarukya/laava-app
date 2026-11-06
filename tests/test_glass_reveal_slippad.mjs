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
  console.log('--- Launching Playwright for Liquid Glass Logo Reveal & SlipPad Verification ---');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  page.on('console', msg => console.log('PAGE LOG:', msg.text()));
  page.on('pageerror', err => console.log('PAGE ERROR:', err.message));

  console.log('Navigating to http://localhost:1420 ...');
  await page.goto('http://localhost:1420', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);

  // 1. Advance through Preloader -> Auth
  const continueBtn = page.locator('button:has-text("Continue")');
  await continueBtn.waitFor({ state: 'visible', timeout: 5000 });
  await continueBtn.click();
  await page.waitForTimeout(600);

  // 2. Click "Continue with Google" -> Setup Step 1
  const googleBtn = page.locator('button:has-text("Continue with Google")');
  await googleBtn.waitFor({ state: 'visible', timeout: 5000 });
  await googleBtn.click();
  await page.waitForTimeout(600);

  // Step 1 -> Step 2
  const step1Btn = page.locator('button:has-text("Continue")');
  await step1Btn.click();
  await page.waitForTimeout(400);

  // Step 2 -> Step 3
  const step2Btn = page.locator('button:has-text("Continue")');
  await step2Btn.click();
  await page.waitForTimeout(400);

  // Step 3: Fill name "GC" -> Launch Desktop Companion
  const nameInput = page.locator('input[placeholder="e.g. Alex"]');
  await nameInput.fill('GC');
  await page.waitForTimeout(200);

  const completeBtn = page.locator('button:has-text("Complete Setup")');
  await completeBtn.click();
  await page.waitForTimeout(1000);

  // 3. Hover over Mascot
  console.log('Locating mascot...');
  const mascot = page.locator('[data-testid="desktop-mascot"]');
  await mascot.waitFor({ state: 'visible', timeout: 5000 });
  await mascot.hover();
  await page.waitForTimeout(600);

  // 4. Click Slip-Pad button
  console.log('Clicking ✎ Slip-Pad pill button...');
  const slipPadBtn = page.locator('[data-testid="open-slippad-btn"]');
  await slipPadBtn.click();

  // Capture immediately while isGenerating is active to see Liquid Glass Reveal!
  await page.waitForTimeout(1200);
  await page.screenshot({
    path: `${artifactDir}/slippad_glass_reveal_loading.png`,
    fullPage: false,
  });
  console.log('Captured slippad_glass_reveal_loading.png!');

  // Capture again at 2.5s into the glass reveal animation
  await page.waitForTimeout(1300);
  await page.screenshot({
    path: `${artifactDir}/slippad_glass_reveal_animating.png`,
    fullPage: false,
  });
  console.log('Captured slippad_glass_reveal_animating.png!');

  // Now wait for generation to complete (up to 45s for FreeLLMAPI)
  console.log('Waiting for live SlipPad content generation to complete...');
  const canvas = page.locator('[data-testid="handwritten-canvas"]');
  await canvas.waitFor({ state: 'visible', timeout: 45000 });
  console.log('Handwritten canvas rendered!');

  // Wait 4s for real-time SVG ink strokes and cursive text to animate in
  await page.waitForTimeout(4000);
  await page.screenshot({
    path: `${artifactDir}/slippad_live_content_rendered.png`,
    fullPage: false,
  });
  console.log('Captured slippad_live_content_rendered.png!');

  // Now submit a specific query: "explain pythagorean theorem with a diagram and steps"
  const promptInput = page.locator('[data-testid="slippad-prompt-input"]');
  await promptInput.fill('explain pythagorean theorem with a diagram and steps');
  const drawBtn = page.locator('[data-testid="slippad-draw-btn"]');
  await drawBtn.click();

  // Capture loading state again
  await page.waitForTimeout(1000);
  await page.screenshot({
    path: `${artifactDir}/slippad_glass_reveal_pythagorean_loading.png`,
    fullPage: false,
  });
  console.log('Captured slippad_glass_reveal_pythagorean_loading.png!');

  // Wait for the new diagram to generate
  await canvas.waitFor({ state: 'visible', timeout: 45000 });
  await page.waitForTimeout(6000); // let drawing finish

  await page.screenshot({
    path: `${artifactDir}/slippad_pythagorean_live_drawn.png`,
    fullPage: false,
  });
  console.log('Captured slippad_pythagorean_live_drawn.png!');

  await browser.close();
  console.log('--- SlipPad Glass Reveal & Live AI Drawing Test Finished Successfully! ---');
})();
