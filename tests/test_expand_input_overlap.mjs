import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/GC/Desktop/idea building/node_modules/.pnpm/@playwright+test@1.64.1/node_modules/@playwright/test/index.js');
const artifactDir = 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  
  await page.goto('http://localhost:1420');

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

  // Summon chat
  await page.keyboard.press('Alt+Space');
  await page.waitForTimeout(600);

  // Screenshot 1: Collapsed input pill - verify NO separation line!
  await page.screenshot({ path: `${artifactDir}/test_chat_no_separation_line.png` });
  console.log('Saved test_chat_no_separation_line.png');

  // Click prompt input
  const promptBtn = page.locator('button[aria-label="Open prompt input"]').first();
  await promptBtn.click();
  await page.waitForTimeout(200);

  // Send a greeting
  const textarea = page.locator('textarea[placeholder*="Ask"]').first();
  await textarea.fill('hello');
  await textarea.press('Enter');

  // Wait for response
  await page.waitForTimeout(2500);

  // Click prompt input to expand
  console.log('Expanding prompt input...');
  const collapsedBtn = page.locator('button[aria-label="Open prompt input"]').first();
  await collapsedBtn.click();
  await page.waitForTimeout(300);

  // Screenshot 2: Expanded input - verify chat moved up
  await page.screenshot({ path: `${artifactDir}/test_chat_moved_up_expanded.png` });
  console.log('Saved test_chat_moved_up_expanded.png');

  // Now simulate user typing multiple lines into textarea
  console.log('Typing multiple lines in prompt input...');
  await textarea.fill('Can you explain Pythagorean theorem in full detail?\nLine 2: with mathematical proof and geometric intuition\nLine 3: and draw a visual step by step diagram?');
  
  await page.waitForTimeout(400);

  // Screenshot 3: As user types multiple lines, chat shifts upward in real time
  await page.screenshot({ path: `${artifactDir}/test_chat_moved_up_multiline.png` });
  console.log('Saved test_chat_moved_up_multiline.png');

  await browser.close();
})();
