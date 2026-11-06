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
  console.log('--- Launching Playwright for Slip-Pad Verification ---');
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

  // 3. Hover over the Mascot to reveal the quick pill
  console.log('Locating mascot...');
  const mascot = page.locator('[data-testid="desktop-mascot"]');
  await mascot.waitFor({ state: 'visible', timeout: 5000 });
  await mascot.hover();
  await page.waitForTimeout(600);

  await page.screenshot({
    path: `${artifactDir}/slippad_1_hover_mascot.png`,
    fullPage: false,
  });
  console.log('Saved slippad_1_hover_mascot.png');

  // 4. Click the Slip-Pad button
  console.log('Clicking ✎ Slip-Pad pill button...');
  const slipPadBtn = page.locator('[data-testid="open-slippad-btn"]');
  await slipPadBtn.click();

  // Wait for slip-pad to slide open and generate content
  console.log('Waiting for handwritten diagram canvas to appear (allowing up to 35s for local FreeLLMAPI generation)...');
  const canvas = page.locator('[data-testid="handwritten-canvas"]');
  await canvas.waitFor({ state: 'visible', timeout: 35000 });
  await page.waitForTimeout(1000);

  await page.screenshot({
    path: `${artifactDir}/slippad_2_handwritten_diagram_open.png`,
    fullPage: false,
  });
  console.log('Saved slippad_2_handwritten_diagram_open.png');

  // 5. Click "Copy Markdown" button
  console.log('Testing Copy Markdown button...');
  const copyBtn = page.locator('button[title="Copy as Markdown"]');
  if (await copyBtn.count() > 0) {
    await copyBtn.click();
    await page.waitForTimeout(400);
    await page.screenshot({
      path: `${artifactDir}/slippad_3_copied_markdown.png`,
      fullPage: false,
    });
    console.log('Saved slippad_3_copied_markdown.png');
  }

  // 6. Test minimizing back into mascot via Minimize button
  console.log('Minimizing Slip-Pad back into mascot...');
  const minimizeBtn = page.locator('button[title="Minimize into Mascot (Esc)"]');
  if (await minimizeBtn.count() > 0) {
    await minimizeBtn.click();
  } else {
    await page.keyboard.press('Escape');
  }

  await page.waitForTimeout(800);
  await page.screenshot({
    path: `${artifactDir}/slippad_4_slid_back_to_mascot.png`,
    fullPage: false,
  });
  console.log('Saved slippad_4_slid_back_to_mascot.png');

  await browser.close();
  console.log('--- Slip-Pad Verification Complete ---');
})().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
