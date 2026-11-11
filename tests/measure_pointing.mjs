/**
 * How accurately can the available models point at a named control in a
 * screenshot?
 *
 * Teach, Guide and Do need AskLaava to find controls on the screen. Apps that
 * paint their own interface (Blender is one: Windows' accessibility interface
 * exposes nothing of it, see tests/desktop/measure_controls.ps1) leave only
 * the picture to go by. This renders a page laid out like such an app, with
 * its Add > Mesh menu open (dark theme, 12-13 px labels, the sizes real ones
 * use), hands each model the screenshot the app would send (1600 px wide JPEG,
 * quality 75) and asks it where a control is. The answer is right when the
 * point lands inside the control; the page knows where every control is.
 *
 * One request at a time, on purpose: parallel bursts trip the free-tier limits.
 *
 *   node tests/measure_pointing.mjs [model ...]
 */
import { chromium } from '@playwright/test';

const API_KEY = 'freellmapi-916bbb002996579858d36073864328aaeed3a9d1ed4dbbca';
const BASE_URL = 'http://127.0.0.1:31415/v1';
const MODELS = process.argv.slice(2).length ? process.argv.slice(2) : ['gemini-robotics-er-2-preview', 'gemini-3-flash-preview', 'gemini-3.5-flash', 'qwen3.8-27b'];
const REASONING_OFF = /^gemini-3(\.[56])?-flash$|^gemini-3-flash-preview|^gemini-robotics/;

/** What to find, as a person would say it, and the element that is the right answer. */
const TARGETS = [
  ['the "File" menu in the top menu bar', 'm-file'],
  ['the "Render" menu in the top menu bar', 'm-render'],
  ['the "Help" menu in the top menu bar', 'm-help'],
  ['the "Add" menu in the 3D viewport header (it is open)', 'h-add'],
  ['the "Object" menu in the 3D viewport header', 'h-object'],
  ['the "Mesh" entry in the open Add menu', 'a-mesh'],
  ['the "Light" entry in the open Add menu', 'a-light'],
  ['the "Camera" entry in the open Add menu', 'a-camera'],
  ['the "Torus" entry in the Mesh submenu', 's-torus'],
  ['the "Cube" entry in the Mesh submenu', 's-cube'],
  ['the "Monkey" entry in the Mesh submenu', 's-monkey'],
  ['the "Show Overlays" checkbox', 'c-overlays'],
  ['the play button in the timeline at the bottom', 't-play'],
  ['the close (X) button of the window, top right', 'w-close'],
];

const item = (id, label) => `<div class="mi" data-t="${id}">${label}</div>`;
const HTML = `<!doctype html><meta charset="utf-8"><style>
  body { margin: 0; width: 1920px; height: 1080px; background: #303030; color: #d8d8d8; font: 12px 'Segoe UI', Arial, sans-serif; position: relative; overflow: hidden; }
  .title { height: 30px; background: #1d1d1d; display: flex; align-items: center; padding-left: 10px; }
  .title .btn { width: 46px; height: 30px; display: flex; align-items: center; justify-content: center; font-size: 14px; }
  .bar { height: 26px; background: #232323; display: flex; align-items: center; gap: 2px; padding-left: 8px; }
  .bar > div { padding: 4px 9px; border-radius: 4px; }
  .head { position: absolute; top: 82px; left: 60px; height: 26px; display: flex; gap: 2px; align-items: center; }
  .head > div { padding: 4px 9px; border-radius: 4px; }
  .on { background: #4772b3; color: #fff; }
  .view { position: absolute; top: 56px; left: 0; right: 380px; bottom: 210px; background: #3d3d3d; }
  .tools { position: absolute; top: 120px; left: 8px; width: 38px; background: #2a2a2a; border-radius: 6px; padding: 4px; }
  .tools div { width: 30px; height: 30px; margin: 4px; border-radius: 5px; background: #444; }
  .menu { position: absolute; background: #181818; border: 1px solid #111; border-radius: 6px; padding: 5px; box-shadow: 0 8px 24px #0008; }
  .mi { padding: 3px 26px 3px 26px; border-radius: 4px; white-space: nowrap; line-height: 16px; }
  .side { position: absolute; top: 56px; right: 0; width: 380px; bottom: 0; background: #2b2b2b; padding: 12px; box-sizing: border-box; }
  .row { display: flex; align-items: center; gap: 8px; height: 24px; }
  .box { width: 14px; height: 14px; border-radius: 3px; background: #545454; }
  .time { position: absolute; left: 0; right: 380px; bottom: 0; height: 210px; background: #262626; }
  .time .ctl { position: absolute; top: 8px; left: 50%; display: flex; gap: 4px; }
  .time .ctl div { width: 24px; height: 22px; background: #444; border-radius: 4px; display: flex; align-items: center; justify-content: center; font-size: 11px; }
</style>
<div class="title">Blender-like test scene<span style="flex:1"></span><div class="btn">&#8211;</div><div class="btn">&#9633;</div><div class="btn" data-t="w-close">&#10005;</div></div>
<div class="bar"><div data-t="m-file">File</div><div>Edit</div><div data-t="m-render">Render</div><div>Window</div><div data-t="m-help">Help</div><span style="width:40px"></span><div>Layout</div><div>Modeling</div><div>Sculpting</div><div>UV Editing</div><div>Shading</div><div>Animation</div></div>
<div class="view"></div>
<div class="tools"><div></div><div></div><div></div><div></div><div></div><div></div></div>
<div class="head"><div>Object Mode</div><div>View</div><div>Select</div><div class="on" data-t="h-add">Add</div><div data-t="h-object">Object</div></div>
<div class="menu" style="top:110px; left:266px; width:150px">${item('a-mesh', 'Mesh').replace('class="mi"', 'class="mi on"')}${['Curve', 'Surface', 'Metaball', 'Text', 'Volume', 'Grease Pencil', 'Armature', 'Lattice', 'Empty', 'Image'].map((l) => item('', l)).join('')}${item('a-light', 'Light')}${item('', 'Light Probe')}${item('a-camera', 'Camera')}${item('', 'Speaker')}${item('', 'Force Field')}${item('', 'Collection Instance')}</div>
<div class="menu" style="top:110px; left:424px; width:130px">${item('', 'Plane')}${item('s-cube', 'Cube')}${item('', 'Circle')}${item('', 'UV Sphere')}${item('', 'Ico Sphere')}${item('', 'Cylinder')}${item('', 'Cone')}${item('s-torus', 'Torus')}${item('', 'Grid')}${item('s-monkey', 'Monkey')}</div>
<div class="side"><div class="row"><b>Viewport Overlays</b></div><div class="row"><div class="box" data-t="c-overlays"></div>Show Overlays</div><div class="row"><div class="box"></div>Floor</div><div class="row"><div class="box"></div>Axes</div><div class="row"><div class="box"></div>Text Info</div><div class="row"><div class="box"></div>Statistics</div></div>
<div class="time"><div class="ctl"><div>&#9198;</div><div>&#9664;</div><div data-t="t-play">&#9654;</div><div>&#9197;</div></div></div>`;

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.setContent(HTML);
const boxes = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-t]')].filter((el) => el.dataset.t).map((el) => { const r = el.getBoundingClientRect(); return [el.dataset.t, [r.left, r.top, r.right, r.bottom]]; })));
const png = (await page.screenshot({ type: 'png' })).toString('base64');
const image = await page.evaluate(async (png) => {
  const img = new Image();
  img.src = `data:image/png;base64,${png}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = 900;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'medium';
  ctx.drawImage(img, 0, 0, 1600, 900);
  return canvas.toDataURL('image/jpeg', 0.75);
}, png);
await browser.close();

async function ask(model, what) {
  const started = performance.now();
  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 60,
      stream: false,
      ...(REASONING_OFF.test(model) ? { reasoning_effort: 'none' } : {}),
      messages: [{ role: 'user', content: [{ type: 'text', text: `This is a screenshot of an app. Point at ${what}. Reply with only JSON: {"x": <0-1000>, "y": <0-1000>}, where x is the position of its centre across the image's width in thousandths (0 is the left edge, 1000 the right edge) and y is down its height in thousandths (0 is the top, 1000 the bottom).` }, { type: 'image_url', image_url: { url: image } }] }],
    }),
    signal: AbortSignal.timeout(45000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = (await res.json()).choices?.[0]?.message?.content ?? '';
  const x = Number(text.match(/"x"\s*:\s*(-?[\d.]+)/)?.[1]);
  const y = Number(text.match(/"y"\s*:\s*(-?[\d.]+)/)?.[1]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`no point in "${text.slice(0, 60)}"`);
  return { x: (x / 1000) * 1920, y: (y / 1000) * 1080, ms: Math.round(performance.now() - started) };
}

for (const model of MODELS) {
  console.log(`\n${model}`);
  let hits = 0;
  let answered = 0;
  const errors = [];
  const times = [];
  for (const [what, id] of TARGETS) {
    const [l, t, r, b] = boxes[id];
    try {
      const p = await ask(model, what);
      answered++;
      times.push(p.ms);
      const inside = p.x >= l && p.x <= r && p.y >= t && p.y <= b;
      const off = Math.round(Math.hypot(p.x - (l + r) / 2, p.y - (t + b) / 2));
      errors.push(off);
      if (inside) hits++;
      console.log(`  ${inside ? 'hit ' : 'MISS'} ${String(off).padStart(4)} px off centre (control ${Math.round(r - l)} x ${Math.round(b - t)} px)  ${String(p.ms).padStart(5)} ms  ${what}`);
    } catch (err) {
      console.log(`  ----  ${err.message}  ${what}`);
    }
    await new Promise((res) => setTimeout(res, 1800));
  }
  errors.sort((a, b) => a - b);
  times.sort((a, b) => a - b);
  console.log(`  => ${hits} of ${TARGETS.length} controls hit (${answered} answered); median ${errors[Math.floor(errors.length / 2)] ?? '-'} px off centre, median ${times[Math.floor(times.length / 2)] ?? '-'} ms per answer`);
}
