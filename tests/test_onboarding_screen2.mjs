import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/GC/Desktop/idea building/node_modules/.pnpm/@playwright+test@1.64.1/node_modules/@playwright/test/index.js');
const artifactDir = 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto('http://localhost:1420');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  
  // Wait for continue button and click it to go to screen 2
  const continueBtn = page.locator('button:has-text("Continue")');
  await continueBtn.waitFor({ state: 'visible', timeout: 8000 });
  await continueBtn.click();

  // Wait for Auth Screen 2
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${artifactDir}/test_auth_screen2_clean.png` });
  console.log('Saved test_auth_screen2_clean.png');

  await browser.close();
})();
