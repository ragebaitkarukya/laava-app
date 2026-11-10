import fs from 'fs';
import path from 'path';
import { chromium } from '@playwright/test';

const ARTIFACTS_DIR = 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8';

async function main() {
  console.log('================================================================');
  console.log('RUNNING BLANK rAF CALIBRATION PAGE (1000 FRAMES)');
  console.log('================================================================\n');

  const browser = await chromium.launch({
    channel: 'msedge',
    headless: false, // Run in real visible window on primary display
    args: ['--window-size=800,600', '--window-position=100,100']
  });

  const page = await browser.newPage();
  const filePath = path.resolve('tests/calibration_raf_counter.html');
  await page.goto(`file:///${filePath.replace(/\\/g, '/')}`);

  // Wait for 1000 frames to complete (~8-10 seconds)
  await page.waitForFunction(() => (window as any).__rafStats !== undefined, { timeout: 25000 });

  const stats = await page.evaluate(() => (window as any).__rafStats);
  console.log('[Blank rAF Calibration Results]');
  console.log(`  Total Frames: ${stats.totalFrames}`);
  console.log(`  p50: ${stats.p50.toFixed(2)} ms (${(1000 / stats.p50).toFixed(1)} fps)`);
  console.log(`  p95: ${stats.p95.toFixed(2)} ms`);
  console.log(`  p99: ${stats.p99.toFixed(2)} ms`);
  console.log(`  Mean: ${stats.mean.toFixed(2)} ms (${(1000 / stats.mean).toFixed(1)} fps)`);

  const outPath = path.join(ARTIFACTS_DIR, 'phase2_blank_raf_calibration.json');
  fs.writeFileSync(outPath, JSON.stringify(stats, null, 2));
  console.log(`Saved blank rAF calibration to: ${outPath}`);

  await browser.close();
}

main().catch(err => {
  console.error('Calibration failed:', err);
  process.exit(1);
});
