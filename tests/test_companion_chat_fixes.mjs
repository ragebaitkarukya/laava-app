import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/GC/Desktop/idea building/node_modules/.pnpm/@playwright+test@1.64.1/node_modules/@playwright/test/index.js');
const artifactDir = 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  
  await page.goto('http://localhost:1420');
  
  // Set config so app is in mascot phase
  await page.evaluate(() => {
    localStorage.setItem('laava_onboarding_completed', 'true');
    localStorage.setItem('laava_config', JSON.stringify({
      companionName: 'Laava',
      keybind: 'Alt + Space',
      userName: 'GC',
      userContext: 'Developer',
    }));
    window.location.reload();
  });

  await page.waitForTimeout(1000);

  // Click on desktop mascot to summon chat
  console.log('Summoning Companion Chat...');
  // The mascot button on desktop has title or role
  const mascot = page.locator('button[title*="Summon"], button[title*="Ask Laava"], div[title*="Laava"]').first();
  if (await mascot.isVisible()) {
    await mascot.click();
  } else {
    await page.keyboard.press('Alt+Space');
  }
  await page.waitForTimeout(800);

  // Screenshot 1: Verify header controls (NO cross button, only Minus)
  await page.screenshot({ path: `${artifactDir}/test_chat_opened_no_cross.png` });
  console.log('Saved test_chat_opened_no_cross.png');

  // Check if cross button exists
  const crossBtn = await page.$('button[title="Close"]');
  console.log('Is Close button present?', crossBtn !== null);

  // Click prompt input to expand
  const promptInputBtn = page.locator('button[aria-label="Open prompt input"]').first();
  if (await promptInputBtn.isVisible()) {
    await promptInputBtn.click();
    await page.waitForTimeout(300);
  }

  // Type a prompt and send
  const textarea = page.locator('textarea[placeholder*="Ask"]').first();
  await textarea.fill('hello');
  
  // Submit by pressing Enter
  await textarea.press('Enter');
  console.log('Sent hello...');

  // Wait 120ms to catch the thinking state immediately
  await page.waitForTimeout(120);
  await page.screenshot({ path: `${artifactDir}/test_chat_thinking_bare_dots.png` });
  console.log('Saved test_chat_thinking_bare_dots.png');

  // Wait for stream to finish
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${artifactDir}/test_chat_hello_response.png` });
  console.log('Saved test_chat_hello_response.png');

  await browser.close();
})();
