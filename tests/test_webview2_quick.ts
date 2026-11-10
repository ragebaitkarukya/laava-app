import { chromium } from '@playwright/test';

async function main() {
  const browser = await chromium.launch({
    channel: 'msedge',
    headless: false,
    args: [
      '--enable-gpu',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--window-size=1000,600'
    ]
  });
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
  await page.setContent('<h1>Testing Headed Edge rAF</h1>');

  const client = await page.context().newCDPSession(page);
  console.log('CDP session connected successfully');

  const deltas: number[] = await page.evaluate(`
    new Promise((resolve) => {
      const times = [];
      let count = 0;
      function frame(t) {
        times.push(t);
        count++;
        if (count < 200) {
          requestAnimationFrame(frame);
        } else {
          const diffs = [];
          for (let i = 1; i < times.length; i++) {
            diffs.push(times[i] - times[i - 1]);
          }
          resolve(diffs);
        }
      }
      requestAnimationFrame(frame);
    })
  `);

  await browser.close();

  console.log('Total frames:', deltas.length);
  const avg = deltas.reduce((a, b) => a + b, 0) / deltas.length;
  console.log('Avg delta:', avg.toFixed(4), 'ms');
  console.log('Estimated refresh rate:', (1000 / avg).toFixed(2), 'Hz');
  console.log('First 15 raw deltas:', deltas.slice(0, 15));
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
