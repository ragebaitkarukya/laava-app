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
      companionName: 'AskLaava',
      keybind: 'Alt + Space',
      userName: 'GC',
      userContext: 'Developer',
    }));
    window.location.reload();
  });

  await page.waitForTimeout(1000);

  // 1. Open Companion Chat to verify disclaimer line below input
  console.log('Summoning Companion Chat...');
  await page.keyboard.press('Alt+Space');
  await page.waitForTimeout(600);

  await page.screenshot({ path: `${artifactDir}/test_chat_disclaimer_line.png` });
  console.log('Saved test_chat_disclaimer_line.png');

  // Minimize chat
  await page.keyboard.press('Alt+Space');
  await page.waitForTimeout(400);

  // 2. Open SlipPad to verify glass reveal at usual size with NO blue hint
  console.log('Opening SlipPad...');
  await page.keyboard.press('Alt+N');
  await page.waitForTimeout(600);

  const input = page.locator('input[placeholder*="Ask Laava"]').first();
  await input.waitFor({ state: 'visible', timeout: 5000 });
  await input.fill('explain neuron firing');
  await input.press('Enter');
  console.log('Submitted prompt in SlipPad...');

  await page.waitForTimeout(600);
  await page.screenshot({ path: `${artifactDir}/test_slippad_glass_usual_no_blue.png` });
  console.log('Saved test_slippad_glass_usual_no_blue.png');

  await browser.close();
})();
