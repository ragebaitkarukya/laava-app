/**
 * How exactly does Windows' text reader find words on a screen?
 *
 * Marks on the screen (an underline under a word, a ring around a button's label) are placed from the
 * boxes Windows' text reader gives (src-tauri/src/screen_text.rs). This renders pages like the ones people
 * read and work in (a novel page, a dark article, code, an app's buttons and menus, small grey print) at
 * 1920 x 1080, has the reader read each screenshot through the same Rust code the app runs
 * (examples/ocr_probe.rs), and compares every word with the truth: where the word's letters really are
 * in the picture (the pixels that differ from the background inside the word's box on the page).
 *
 * Per page and enlargement: how many words were found with the right text, and how far each edge of the
 * reader's box is from the letters (median and 95th percentile, in screen pixels).
 *
 *   cargo build --release --example ocr_probe   (in src-tauri, once; the timings are then the app's own)
 *   node tests/desktop/measure_ocr.mjs [upscale ...]
 */
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { targetDir } from '../../scripts/target-dir.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const PROBE = ['release', 'debug'].map((p) => path.join(targetDir(ROOT), `${p}/examples/ocr_probe.exe`)).find((p) => existsSync(p));
if (!PROBE) throw new Error('build the probe first: cargo build --release --example ocr_probe (in src-tauri)');
const OUT = path.join(ROOT, 'measurements/ocr');
const UPSCALES = process.argv.slice(2).length ? process.argv.slice(2).map(Number) : [1, 1.5, 2];

const NOVEL = `The rain had not stopped for three days, and the house at the end of Larkspur Lane seemed to lean
further into the hill with every hour. Eleanor kept the lamps lit long after supper, not because she was afraid of the
dark but because the dark had lately grown impertinent, pressing its face against the windows like a curious neighbour.
Her brother called it melancholy; the doctor, more expensively, called it a disposition. She called it nothing at all,
and went on mending the quilt her grandmother had left unfinished, a labyrinth of indigo and ochre that refused to
resolve into any pattern she could name. On the fourth morning a letter arrived, its envelope softened by the damp,
its handwriting deliberate and unfamiliar. It was addressed to a woman who had died before Eleanor was born.`;

const ARTICLE = `Photosynthesis converts light energy into chemical energy stored in glucose. In the light-dependent
reactions, chlorophyll absorbs photons and splits water, releasing oxygen as a by-product. The Calvin cycle then fixes
carbon dioxide into three-carbon sugars using ATP and NADPH. Rubisco, the enzyme that catalyses the first step, is
probably the most abundant protein on Earth, yet it is surprisingly inefficient and often binds oxygen by mistake.`;

const CODE = `export async function loadUser(id: string): Promise<User | null> {
  const response = await fetch(\`/api/users/\${id}\`);
  if (!response.ok) return null;
  const data = await response.json();
  return { id: data.id, name: data.name, email: data.email };
}

function totalPrice(items: Item[]): number {
  let total = 0;
  for (const item of items) total += item.price * item.quantity;
  return total;
}`;

const PAGES = {
  novel: `<body style="margin:0;background:#f4efe6;font-family:Georgia,serif">
    <div style="width:720px;margin:60px auto;background:#fffdf8;padding:56px 64px;box-shadow:0 2px 12px #0002">
      <h2 style="font-size:26px;margin:0 0 24px">Chapter Seven</h2>
      ${NOVEL.split('\n').join(' ').split('. ').reduce((acc, s, i) => { acc[i % 2].push(s); return acc; }, [[], []]).map((p) => `<p style="font-size:18px;line-height:1.65;color:#222;margin:0 0 18px">${p.join('. ')}.</p>`).join('')}
    </div></body>`,
  dark: `<body style="margin:0;background:#16181d;font-family:'Segoe UI',sans-serif;color:#d6d9df">
    <div style="width:860px;margin:80px auto">
      <h1 style="font-size:32px;color:#fff">How plants make food</h1>
      <p style="font-size:16px;line-height:1.7">${ARTICLE.split('\n').join(' ')}</p>
      <p style="font-size:16px;line-height:1.7;color:#9aa3ad">${ARTICLE.split('\n').join(' ').split('. ').reverse().join('. ')}</p>
    </div></body>`,
  code: `<body style="margin:0;background:#1e1e1e;color:#d4d4d4">
    <div style="display:flex;height:1080px">
      <div style="width:260px;background:#252526;font:13px 'Segoe UI';padding:12px;color:#ccc;line-height:22px">EXPLORER<br>src<br>&nbsp;&nbsp;api.ts<br>&nbsp;&nbsp;users.ts<br>&nbsp;&nbsp;cart.ts<br>package.json<br>README.md</div>
      <pre style="margin:0;padding:24px;font:14px/20px Consolas,monospace">${CODE.replace(/</g, '&lt;')}</pre>
    </div></body>`,
  app: `<body style="margin:0;background:#f3f3f3;font-family:'Segoe UI',sans-serif">
    <div style="height:32px;background:#fff;display:flex;gap:18px;align-items:center;padding:0 12px;font-size:13px;border-bottom:1px solid #ddd">
      <span>File</span><span>Edit</span><span>View</span><span>Insert</span><span>Format</span><span>Tools</span><span>Help</span></div>
    <div style="display:flex;gap:8px;padding:10px 12px;background:#fafafa;border-bottom:1px solid #ddd">
      ${['New', 'Open', 'Save', 'Export', 'Share', 'Print', 'Undo', 'Redo'].map((b) => `<button style="font:12px 'Segoe UI';padding:5px 12px;border:1px solid #ccc;border-radius:4px;background:#fff">${b}</button>`).join('')}
    </div>
    <div style="display:flex">
      <div style="width:220px;padding:14px;font-size:13px;line-height:28px;color:#333">Layers<br>Background<br>Title text<br>Logo<br>Footer</div>
      <div style="flex:1;padding:24px;font-size:14px;color:#444">
        <label>Width <input value="1280" style="width:70px"></label> <label>Height <input value="720" style="width:70px"></label>
        <p style="margin-top:20px"><input type="checkbox" checked> Keep aspect ratio &nbsp; <input type="checkbox"> Show grid &nbsp; <input type="checkbox"> Snap to pixels</p>
        <button style="font:13px 'Segoe UI';padding:7px 18px;background:#0b5cd5;color:#fff;border:0;border-radius:4px">Apply changes</button>
        <button style="font:13px 'Segoe UI';padding:7px 18px;border:1px solid #bbb;border-radius:4px;background:#fff">Cancel</button>
      </div></div></body>`,
  small: `<body style="margin:0;background:#fff;font-family:Arial,sans-serif;color:#555">
    <div style="width:900px;margin:60px auto;font-size:11px;line-height:1.5">
      <table style="border-collapse:collapse;font-size:12px;color:#333">
        ${[['Plan', 'Messages', 'Tasks', 'Price'], ['Free', '17', '17', '0'], ['Plus', '500', '200', '9'], ['Team', 'Unlimited', '1000', '29']].map((r) => `<tr>${r.map((c) => `<td style="border:1px solid #ccc;padding:4px 10px">${c}</td>`).join('')}</tr>`).join('')}
      </table>
      <p style="margin-top:16px">${ARTICLE.split('\n').join(' ')}</p>
    </div></body>`,
};

/** In the page: every word's box, and the box of its letters (pixels unlike the background) in the screenshot. */
async function truth(page, png) {
  return page.evaluate(async (dataUrl) => {
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const words = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const m of node.textContent.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        const r = range.getBoundingClientRect();
        if (r.width < 2 || r.bottom > img.height) continue;
        const x0 = Math.max(0, Math.floor(r.left) - 1), y0 = Math.max(0, Math.floor(r.top) - 1);
        const w = Math.min(img.width - x0, Math.ceil(r.width) + 2), h = Math.min(img.height - y0, Math.ceil(r.height) + 2);
        const data = ctx.getImageData(x0, y0, w, h).data;
        // The background: the most common colour around the edge of the box.
        const counts = new Map();
        const at = (x, y) => { const i = (y * w + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
        for (let x = 0; x < w; x++) for (const y of [0, h - 1]) { const k = at(x, y).join(); counts.set(k, (counts.get(k) ?? 0) + 1); }
        const bg = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const c = at(x, y);
          if (Math.abs(c[0] - bg[0]) + Math.abs(c[1] - bg[1]) + Math.abs(c[2] - bg[2]) > 90) {
            minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
          }
        }
        if (minX === Infinity) continue;
        words.push({ text: m[0], ink: { x: x0 + minX, y: y0 + minY, w: maxX - minX + 1, h: maxY - minY + 1 } });
      }
    }
    return words;
  }, `data:image/png;base64,${png.toString('base64')}`);
}

const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : NaN; };

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
const rows = [];
for (const [name, html] of Object.entries(PAGES)) {
  await page.setContent(`<!doctype html><html>${html}</html>`);
  await page.waitForTimeout(200);
  const png = await page.screenshot();
  const file = path.join(OUT, `${name}.png`);
  writeFileSync(file, png);
  const truthWords = await truth(page, png);
  for (const upscale of UPSCALES) {
    const read = JSON.parse(execFileSync(PROBE, [file, String(upscale)], { encoding: 'utf8' }));
    const used = new Set();
    let found = 0, exact = 0;
    const edges = { left: [], right: [], top: [], bottom: [] };
    for (const t of truthWords) {
      const cx = t.ink.x + t.ink.w / 2, cy = t.ink.y + t.ink.h / 2;
      let best = -1, bestD = 30;
      read.words.forEach((o, i) => {
        if (used.has(i) || norm(o.text) !== norm(t.text) || !norm(t.text)) return;
        const d = Math.hypot(o.x + o.w / 2 - cx, o.y + o.h / 2 - cy);
        if (d < bestD) { best = i; bestD = d; }
      });
      if (best < 0) continue;
      used.add(best);
      found++;
      const o = read.words[best];
      if (o.text === t.text) exact++;
      edges.left.push(Math.abs(o.x - t.ink.x));
      edges.right.push(Math.abs(o.x + o.w - (t.ink.x + t.ink.w)));
      edges.top.push(Math.abs(o.y - t.ink.y));
      edges.bottom.push(Math.abs(o.y + o.h - (t.ink.y + t.ink.h)));
    }
    const fmt = (xs) => `${pct(xs, 0.5).toFixed(1)}/${pct(xs, 0.95).toFixed(1)}`;
    rows.push({ page: name, upscale, words: truthWords.length, found: `${found} (${Math.round((100 * found) / truthWords.length)}%)`, exactText: exact, ms: read.ms, left: fmt(edges.left), right: fmt(edges.right), top: fmt(edges.top), bottom: fmt(edges.bottom) });
    writeFileSync(path.join(OUT, `${name}@${upscale}.json`), JSON.stringify({ truth: truthWords, read: read.words }, null, 1));
  }
}
await browser.close();
console.log('edge distances are median/95th percentile in screen pixels');
console.table(rows);
