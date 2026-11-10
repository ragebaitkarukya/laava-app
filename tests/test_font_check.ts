import { chromium } from '@playwright/test';
import fs from 'fs';

async function main() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage();
  
  const fontB64 = fs.readFileSync('public/fonts/Caveat-Bold.ttf').toString('base64');
  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        @font-face {
          font-family: 'Caveat';
          src: url(data:font/truetype;charset=utf-8;base64,${fontB64}) format('truetype');
          font-weight: 700;
        }
      </style>
    </head>
    <body>
      <div style="font-family: 'Caveat'; font-weight: 700; font-size: 26px;">Test Caveat</div>
    </body>
    </html>
  `;
  await page.setContent(html);
  
  const res = await page.evaluate(async () => {
    await document.fonts.load('700 26px Caveat');
    await document.fonts.ready;
    const fonts: any[] = [];
    document.fonts.forEach(f => fonts.push({ family: f.family, status: f.status, weight: f.weight }));
    
    // Canvas text metric check
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    ctx.font = '700 26px Caveat';
    const caveatWidth = ctx.measureText('Learn patterns, make predictions').width;
    ctx.font = '700 26px monospace';
    const monoWidth = ctx.measureText('Learn patterns, make predictions').width;
    
    return {
      fonts,
      caveatLoaded: fonts.some(f => f.family === 'Caveat' && f.status === 'loaded'),
      fakeLoaded: fonts.some(f => f.family === 'NonExistentFallbackFont12345'),
      caveatWidth,
      monoWidth,
      widthDiffersFromFallback: Math.abs(caveatWidth - monoWidth) > 30,
    };
  });
  console.log('Result:', res);
  await browser.close();
}

main();
