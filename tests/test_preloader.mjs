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
  await page.waitForTimeout(3800);
  await page.screenshot({ path: `${artifactDir}/test_hero_preloader_continue.png` });
  console.log('Saved test_hero_preloader_updated.png');
  await browser.close();
})();
