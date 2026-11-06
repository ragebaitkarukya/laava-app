import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/GC/Desktop/idea building/node_modules/.pnpm/@playwright+test@1.64.1/node_modules/@playwright/test/index.js');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  
  page.on('console', msg => console.log('PAGE LOG:', msg.text()));
  page.on('pageerror', err => console.log('PAGE ERROR:', err.message));

  await page.goto('http://localhost:1420');
  await page.waitForTimeout(500);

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

  // Step 3 -> Launch Mascot
  const completeBtn = page.locator('button:has-text("Complete Setup")');
  await completeBtn.click();
  await page.waitForTimeout(1000);

  // Capture Desktop with Mascot (Image 1 comparison)
  await page.screenshot({
    path: 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8/desktop_mascot_on_wallpaper.png'
  });
  console.log('Saved desktop_mascot_on_wallpaper.png');

  // 3. Click the Mascot Token to summon the Centered Chat Window
  const mascot = page.locator('[data-testid="desktop-mascot"]');
  await mascot.click();
  await page.waitForTimeout(1000);

  // Capture Centered Classy Window with AI Chat Input (Image 2 comparison)
  await page.screenshot({
    path: 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8/centered_chat_window_open.png'
  });
  console.log('Saved centered_chat_window_open.png');

  // 4. Click a quick starter prompt: "Critique this visual craft & spacing"
  const starterBtn = page.locator('button:has-text("Critique this visual craft & spacing")');
  await starterBtn.click();
  console.log('Sent prompt. Streaming response...');

  // Wait for streaming tokens to flow in
  await page.waitForTimeout(7000);

  // Capture Chat Box in active streaming state
  await page.screenshot({
    path: 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8/chat_box_streaming_reply.png'
  });
  console.log('Saved chat_box_streaming_reply.png');

  // 5. Click the collapsed prompt input bar to expand it
  const promptPill = page.locator('button[aria-label="Open prompt input"]');
  await promptPill.click();
  await page.waitForTimeout(600);

  // Type in the textarea
  const textarea = page.locator('textarea');
  await textarea.fill('How should I design the edge caching layer?');
  await page.waitForTimeout(600);

  // Capture Chat Input focused and expanded
  await page.screenshot({
    path: 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8/chat_input_focused_expanded.png'
  });
  console.log('Saved chat_input_focused_expanded.png');

  await browser.close();
})();
