/**
 * Draws the installer's pictures in AskLaava's own look and saves them where
 * the Windows installer (NSIS) takes them from:
 *
 *   src-tauri/installer/sidebar.bmp  164 x 314, beside the welcome and finish pages
 *   src-tauri/installer/header.bmp   150 x 57, at the top of the other pages
 *
 * They are drawn as web pages (so the logo and the type are sharp) and saved
 * as 24-bit BMP, the only kind NSIS reads. Run again after changing the look.
 *
 *   node scripts/installer-art.mjs
 */
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'src-tauri/installer');
const logo = `data:image/svg+xml;base64,${Buffer.from(readFileSync(path.join(ROOT, 'public/logo.svg'), 'utf8').replace('currentColor', '#ffffff')).toString('base64')}`;

const page = (body, w, h) => `<!doctype html><html><head><style>
  html, body { margin: 0; width: ${w}px; height: ${h}px; overflow: hidden; font-family: 'Segoe UI', system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
</style></head><body>${body}</body></html>`;

const SIDEBAR = page(
  `<div style="position:relative;width:164px;height:314px;background:#000;overflow:hidden">
    <div style="position:absolute;left:-60px;top:150px;width:290px;height:290px;border-radius:50%;background:conic-gradient(from 210deg,#faedcb,#c9e4de,#c6def1,#dbcdf0,#f2c6de,#f7d9c4,#faedcb);filter:blur(46px);opacity:.55"></div>
    <div style="position:absolute;left:0;right:0;top:0;height:120px;background:linear-gradient(#000 40%,transparent)"></div>
    <img src="${logo}" style="position:absolute;left:24px;top:30px;width:40px">
    <div style="position:absolute;left:24px;top:84px;color:#fff;font-size:21px;font-weight:700;letter-spacing:-.02em">AskLaava</div>
    <div style="position:absolute;left:24px;top:114px;width:118px;color:#c9c9cf;font-size:11.5px;line-height:1.45">The AI companion that lives at the top of your screen.</div>
  </div>`,
  164,
  314
);
const HEADER = page(
  `<div style="position:relative;width:150px;height:57px;background:#fff">
    <div style="position:absolute;right:10px;top:9px;width:39px;height:39px;border-radius:11px;background:#000;display:grid;place-items:center;box-shadow:0 0 18px 2px rgba(201,228,222,.9)">
      <img src="${logo}" style="width:23px">
    </div>
  </div>`,
  150,
  57
);

/** A 24-bit, bottom-up BMP of the RGBA pixels (what NSIS can read). */
function bmp(rgba, w, h) {
  const row = Math.ceil((w * 3) / 4) * 4;
  const size = 54 + row * h;
  const out = Buffer.alloc(size);
  out.write('BM', 0);
  out.writeUInt32LE(size, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(w, 18);
  out.writeInt32LE(h, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(row * h, 34);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = (y * w + x) * 4;
      const to = 54 + (h - 1 - y) * row + x * 3;
      out[to] = rgba[from + 2];
      out[to + 1] = rgba[from + 1];
      out[to + 2] = rgba[from];
    }
  }
  return out;
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });
mkdirSync(OUT, { recursive: true });
for (const [name, html, w, h] of [['sidebar', SIDEBAR, 164, 314], ['header', HEADER, 150, 57]]) {
  const tab = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await tab.setContent(html);
  await tab.waitForTimeout(300);
  const png = await tab.screenshot({ type: 'png' });
  writeFileSync(path.join(OUT, `${name}.png`), png);
  // Read the picture's pixels back through a canvas, as RGBA, and write them as a BMP.
  const rgba = await tab.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return Array.from(ctx.getImageData(0, 0, img.width, img.height).data);
  }, png.toString('base64'));
  writeFileSync(path.join(OUT, `${name}.bmp`), bmp(rgba, w, h));
  console.log(`saved src-tauri/installer/${name}.bmp`);
  await tab.close();
}
await browser.close();
