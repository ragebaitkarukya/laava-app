/**
 * Can the chat models read a video's title off a screenshot, and is it the
 * picture's size or the model that limits them?
 *
 * A page laid out like a video site (title in 20 px bold, small print in
 * 12-14 px, a browser tab with the title in 12 px) is rendered at 1920 x 1080
 * and handed to each model as a JPEG at several sizes and qualities, including
 * the one the app sends today (1600 px wide, quality 75). The titles are made
 * up, so a model cannot know them. Each answer is compared with the title.
 *
 * One request at a time, on purpose: parallel bursts trip the free-tier limits.
 *
 *   node tests/measure_screen_reading.mjs [model ...]
 */
import { chromium } from '@playwright/test';

const API_KEY = 'freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca';
const BASE_URL = 'http://127.0.0.1:31415/v1';
const MODELS = process.argv.slice(2).length ? process.argv.slice(2) : ['qwen3.8-27b', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'];
const REASONING_OFF = /^gemini-3(\.[56])?-flash$|^gemini-3-flash-preview/;

const TITLES = ['Quiet Harbors at 4 AM: Field Notes, Part 7', 'Why the Okapi Never Learned to Whistle', 'Rebuilding a 1962 Vostok Clock (No Talking)'];
const VARIANTS = [
  { name: '1600 px, quality 75 (sent today)', width: 1600, quality: 0.75 },
  { name: '1920 px, quality 75', width: 1920, quality: 0.75 },
  { name: '1920 px, quality 90', width: 1920, quality: 0.9 },
  { name: '1280 px, quality 75', width: 1280, quality: 0.75 },
];

const pageHtml = (title) => `<!doctype html><meta charset="utf-8"><title>${title} - VidTube</title>
<style>
  body { margin: 0; font-family: Roboto, 'Segoe UI', Arial, sans-serif; background: #0f0f0f; color: #f1f1f1; }
  .tabs { height: 41px; background: #202124; display: flex; align-items: end; padding-left: 8px; }
  .tab { width: 240px; height: 34px; background: #35363a; border-radius: 8px 8px 0 0; font-size: 12px; line-height: 34px; padding: 0 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .bar { height: 46px; background: #35363a; display: flex; align-items: center; padding-left: 110px; font-size: 14px; color: #bdc1c6; }
  .top { height: 56px; display: flex; align-items: center; padding: 0 24px; font-size: 20px; font-weight: 700; }
  .wrap { display: flex; gap: 24px; padding: 0 24px; }
  .player { width: 1280px; height: 720px; background: linear-gradient(135deg, #24443a, #513a5e 60%, #7a5a2e); border-radius: 12px; }
  h1 { font-size: 20px; line-height: 28px; font-weight: 700; margin: 12px 0 8px; }
  .meta { font-size: 14px; color: #aaa; }
  .side div { width: 400px; height: 94px; margin-bottom: 8px; background: #272727; border-radius: 8px; font-size: 14px; padding: 8px; box-sizing: border-box; }
</style>
<div class="tabs"><div class="tab">${title} - VidTube</div></div>
<div class="bar">vidtube.example/watch?v=k3x9QpL2</div>
<div class="top">VidTube</div>
<div class="wrap"><div><div class="player"></div><h1>${title}</h1><div class="meta">Lantern Room · 48K subscribers · 212,904 views · 3 weeks ago</div></div>
<div class="side"><div>Tide tables explained in nine minutes</div><div>A slow walk through the salt marsh</div><div>Mending nets: a beginner's guide</div><div>The lighthouse keeper's breakfast</div></div></div>`;

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });

/** The page as a JPEG data URL at the given width and quality, scaled the way a screenshot would be. */
async function shot(title, { width, quality }) {
  await page.setContent(pageHtml(title));
  const png = (await page.screenshot({ type: 'png' })).toString('base64');
  return page.evaluate(
    async ({ png, width, quality }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = Math.round((img.height * width) / img.width);
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'medium';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', quality);
    },
    { png, width, quality }
  );
}

async function ask(model, image) {
  const started = performance.now();
  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 80,
      stream: false,
      ...(REASONING_OFF.test(model) ? { reasoning_effort: 'none' } : {}),
      messages: [{ role: 'user', content: [{ type: 'text', text: 'This is a screenshot of my screen. What is the exact title of the video that is open? Reply with the title only.' }, { type: 'image_url', image_url: { url: image } }] }],
    }),
    signal: AbortSignal.timeout(40000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { text: ((await res.json()).choices?.[0]?.message?.content ?? '').trim(), ms: Math.round(performance.now() - started) };
}

const same = (a, b) => a.toLowerCase().replace(/[^a-z0-9]+/g, '') === b.toLowerCase().replace(/[^a-z0-9]+/g, '');

for (const model of MODELS) {
  console.log(`\n${model}`);
  for (const variant of VARIANTS) {
    let right = 0;
    const notes = [];
    for (const title of TITLES) {
      const image = await shot(title, variant);
      try {
        const { text, ms } = await ask(model, image);
        const ok = same(text.replace(/^["“]|["”]$/g, ''), title);
        if (ok) right++;
        notes.push(ok ? `${ms} ms` : `WRONG after ${ms} ms: "${text.slice(0, 70)}"`);
        if (variant === VARIANTS[0] && title === TITLES[0]) console.log(`  (a 1600 px JPEG is ${Math.round((image.length * 0.75) / 1024)} KB)`);
      } catch (err) {
        notes.push(`failed: ${err.message}`);
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
    console.log(`  ${variant.name.padEnd(34)} ${right} of ${TITLES.length} titles read   ${notes.join(' | ')}`);
  }
}
await browser.close();
