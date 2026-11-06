import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/GC/Desktop/idea building/node_modules/.pnpm/@playwright+test@1.64.1/node_modules/@playwright/test/index.js');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  page.on('console', msg => console.log('PAGE LOG:', msg.text()));
  page.on('pageerror', err => console.log('PAGE ERROR:', err.message));

  await page.goto('http://localhost:1420');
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

  // ── Step 1: Mascot Floating on Desktop (Idle state) ──
  await page.screenshot({
    path: 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8/genie_1_mascot_idle.png'
  });
  console.log('Saved genie_1_mascot_idle.png');

  // ── Step 2: Click Mascot to trigger macOS Genie Open ──
  const mascot = page.locator('[data-testid="desktop-mascot"]');
  await mascot.click();

  // Capture mid-genie opening
  await page.waitForTimeout(180);
  await page.screenshot({
    path: 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8/genie_2_opening_scanlines.png'
  });
  console.log('Saved genie_2_opening_scanlines.png');

  // Wait for open animation to complete fully and autonomous greeting to arrive
  await page.waitForTimeout(1600);

  // ── Step 3: Chat Window Open in Light-Mode Glassmorphism (Mascot GONE) ──
  await page.screenshot({
    path: 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8/genie_3_chat_open_lightmode.png'
  });
  console.log('Saved genie_3_chat_open_lightmode.png');

  // ── Step 4: Click a Starter Prompt and stream reply ──
  const starterBtn = page.locator('.z-40 button:has-text("Critique this visual craft & spacing")').first();
  await starterBtn.click();
  console.log('Sent prompt. Streaming response...');

  // Wait for streaming tokens to flow in
  await page.waitForTimeout(9000);

  await page.screenshot({
    path: 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8/genie_4_active_conversation.png'
  });
  console.log('Saved genie_4_active_conversation.png');

  // ── Step 5: Expand the input pill in Light Mode ──
  const promptPill = page.locator('.z-40 button[aria-label="Open prompt input"]').first();
  await promptPill.click();
  await page.waitForTimeout(500);

  const textarea = page.locator('.z-40 textarea').first();
  await textarea.fill('How should I design the edge caching layer?');
  await page.waitForTimeout(500);

  await page.screenshot({
    path: 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8/genie_5_input_expanded_lightmode.png'
  });
  console.log('Saved genie_5_input_expanded_lightmode.png');

  // ── Step 6: Click Minimize Button to trigger macOS Genie Suction ──
  const minimizeBtn = page.locator('.z-40 button[title*="Minimize"]').first();
  await minimizeBtn.click();

  // Capture mid-genie suction
  await page.waitForTimeout(180);
  await page.screenshot({
    path: 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8/genie_6_minimizing_scanlines.png'
  });
  console.log('Saved genie_6_minimizing_scanlines.png');

  // Wait for minimize animation to complete fully (DUR = 500ms)
  await page.waitForTimeout(700);

  // ── Step 7: Mascot reappeared at its exact coordinates ──
  await page.screenshot({
    path: 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8/genie_7_mascot_reappeared.png'
  });
  console.log('Saved genie_7_mascot_reappeared.png');

  await browser.close();
})();
