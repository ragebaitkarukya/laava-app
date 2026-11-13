/**
 * Draws AskLaava's app icon from the real logo (public/logo.svg): the mark in white on a black rounded tile, the
 * island's colours. Writes src-tauri/icons/source.png (1024 x 1024); `pnpm tauri icon src-tauri/icons/source.png`
 * then makes every size Windows and the installer use.
 *
 *   node scripts/app-icon.mjs
 */
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const svg = readFileSync('public/logo.svg', 'utf8').replace('<svg ', '<svg width="720" height="613" style="color:#fff" ');
const browser = await chromium.launch({ channel: 'msedge' }); // the Edge every Windows PC has
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
await page.setContent(`<html><body style="margin:0;background:transparent">
  <div style="width:1024px;height:1024px;border-radius:230px;background:radial-gradient(circle at 30% 20%,#222 0%,#050505 70%);display:grid;place-items:center">
    <div style="transform:translate(-8px,10px)">${svg}</div>
  </div></body></html>`);
await page.screenshot({ path: 'src-tauri/icons/source.png', omitBackground: true });
await browser.close();
console.log('src-tauri/icons/source.png');
