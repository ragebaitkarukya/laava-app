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

  // 1. Wait until pill expansion completes and welcome + continue enter (around 2.8s)
  await page.waitForTimeout(3200);
  await page.screenshot({ path: `${artifactDir}/test_preloader_together.png` });
  console.log('Saved test_preloader_together.png');

  // 2. Wait for welcome text to fade away (around 4.8s total)
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${artifactDir}/test_preloader_faded_away.png` });
  console.log('Saved test_preloader_faded_away.png');

  await browser.close();
})();
