import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/GC/Desktop/idea building/node_modules/.pnpm/@playwright+test@1.64.1/node_modules/@playwright/test/index.js');
const artifactDir = 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

  // 1. Preloader Screen
  console.log('Capturing Preloader screen...');
  await page.goto('http://localhost:1420');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForTimeout(3200); // pill expanded, welcome + continue both visible
  await page.screenshot({ path: `${artifactDir}/current_preloader_aligned_2x.png` });

  // 2. Auth Screen
  console.log('Capturing Auth screen...');
  const continueBtn = await page.$('button:has-text("Continue")');
  if (continueBtn) {
    await continueBtn.click();
    await page.waitForTimeout(1000);
  }
  await page.screenshot({ path: `${artifactDir}/current_auth_screen_2x.png` });

  // 3. Setup / Mascot / Chat Screen
  console.log('Capturing Chat Companion screen...');
  await page.evaluate(() => {
    localStorage.setItem('laava_config', JSON.stringify({
      companionName: 'AskLaava',
      keybind: 'Alt + Space',
      userName: 'GC',
      userContext: 'Designer & Engineer'
    }));
    localStorage.setItem('laava_onboarding_completed', 'true');
  });
  await page.reload();
  await page.waitForTimeout(1000);

  // Click mascot with force: true
  const mascot = page.locator('img[alt="Laava Mascot"]').first();
  await mascot.click({ force: true });
  await page.waitForTimeout(1500); // wait for genie open animation

  await page.screenshot({ path: `${artifactDir}/current_companion_chat_2x.png` });
  console.log('Saved current_companion_chat_2x.png');

  await browser.close();
  console.log('Done capturing screenshots!');
})();
