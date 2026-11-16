/**
 * Marks on the real screen, checked against the real letters.
 *
 * Opens a page of a novel in Edge (its own profile, maximized), asks the running AskLaava (the dev desktop app,
 * debugging port 9223) to mark words on it, typing into the app's own page over the debugging port (never the
 * user's keyboard or mouse), and waits for the marks to be drawn. Then two screenshots of the real screen: one
 * without AskLaava's window (as Windows normally leaves it out) and one with it. What differs is AskLaava's ink.
 * Windows' text reader reads the words off the first; each ring must enclose its word and each underline sit just
 * under its words. Last, the Vanish button must sit on blank space, the marks stay when the page is scrolled, and
 * they go when Vanish is clicked (through the app's own page).
 *
 * Real models answer (one chat message); the user's usage is put back as it was. Edge is closed at the end.
 *
 *   node tests/desktop/check_screen_marks.mjs ["question"]
 */
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { targetDir } from '../../scripts/target-dir.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const OUT = path.join(ROOT, 'measurements/real');
const SHOT = path.join(targetDir(ROOT), 'release/examples/screen_probe.exe');
const OCR = path.join(targetDir(ROOT), 'release/examples/ocr_probe.exe');
const QUESTION = process.argv[2] ?? 'Mark the vocabulary and interesting words on this page';
mkdirSync(OUT, { recursive: true });

const env = Object.fromEntries(readFileSync(path.join(ROOT, '.env.server.local'), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: usageBefore } = await admin.from('usage').select('user_id, messages, tasks, follow_left');

const NOVEL = [
  'The rain had not stopped for three days, and the house at the end of Larkspur Lane seemed to lean further into the hill with every hour.',
  'Eleanor kept the lamps lit long after supper, not because she was afraid of the dark but because the dark had lately grown impertinent, pressing its face against the windows like a curious neighbour.',
  'Her brother called it melancholy; the doctor, more expensively, called it a disposition. She called it nothing at all, and went on mending the quilt her grandmother had left unfinished, a labyrinth of indigo and ochre that refused to resolve into any pattern she could name.',
  'On the fourth morning a letter arrived, its envelope softened by the damp, its handwriting deliberate and unfamiliar. It was addressed to a woman who had died before Eleanor was born.',
];
const html = path.join(OUT, 'novel.html');
writeFileSync(html, `<!doctype html><title>Chapter Seven</title><body style="margin:0;background:#f4efe6;font-family:Georgia,serif">
<div style="width:760px;margin:0 auto;background:#fffdf8;padding:56px 64px;min-height:2400px">
<h2 style="font-size:26px;margin:0 0 24px">Chapter Seven</h2>
${NOVEL.map((p) => `<p style="font-size:19px;line-height:1.7;color:#222;margin:0 0 18px">${p}</p>`).join('\n')}
</div></body>`);

const log = (...a) => console.log(...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function connect(url, tries = 40) {
  for (let i = 0; ; i++) {
    try {
      return await chromium.connectOverCDP(url);
    } catch (err) {
      if (i >= tries) throw err;
      await sleep(250);
    }
  }
}

let edge;
let app;
try {
  // 1. The page to read, in a window of its own: Edge as the tests launch it, with a throwaway profile and sync off.
  // (Started by hand with only a new profile, Edge signed that profile in to the Windows account and began to sync,
  // 2026-11-14: never again.)
  edge = await chromium.launch({ channel: 'msedge', headless: false, args: ['--start-maximized'] });
  const reading = await (await edge.newContext({ viewport: null })).newPage();
  await reading.goto(`file:///${html.replace(/\\/g, '/')}`);
  await reading.bringToFront();
  await sleep(1200);

  // 2. AskLaava, asked through its own page.
  app = await connect('http://127.0.0.1:9223', 4);
  const page = app.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('localhost:1420'));
  if (!page) throw new Error('the AskLaava page is not on the debugging port');
  const dpr = await page.evaluate(() => window.devicePixelRatio);
  const prompt = page.getByRole('textbox', { name: 'Prompt' });
  if (!(await prompt.isVisible())) await page.locator('.laava-island').getByRole('button', { name: /^(?:Summon AskLaava|Open AskLaava)/ }).first().click({ force: true });
  await prompt.waitFor({ state: 'visible', timeout: 5000 });
  const t0 = performance.now();
  await prompt.fill(QUESTION);
  await prompt.press('Enter');
  const stop = page.getByRole('button', { name: 'Stop response' });
  await stop.waitFor({ state: 'attached', timeout: 5000 }).catch(() => {});
  await stop.waitFor({ state: 'detached', timeout: 60000 });
  const replyMs = Math.round(performance.now() - t0);
  const reply = await page.locator('.laava-bubble-in').last().innerText().catch(() => '');
  // The pen has nothing left to draw, and nothing more arrives (the notes come after the marks).
  await page.waitForFunction(() => document.querySelector('[data-screen-ink][data-drawn]'), undefined, { timeout: 30000 });
  await sleep(1500);
  await page.waitForFunction(() => document.querySelector('[data-screen-ink][data-drawn]'), undefined, { timeout: 30000 });
  const drawnMs = Math.round(performance.now() - t0) - 1500;
  log(`asked: "${QUESTION}"\nreply after ${replyMs} ms, every mark drawn after ${drawnMs} ms:\n  ${reply.replace(/\n+/g, ' ').slice(0, 300)}`);

  // Put the panel away (as when the pointer leaves it), so nothing of AskLaava covers the page.
  await page.keyboard.press('Escape');
  await sleep(900);

  const marks = await page.evaluate(() =>
    [...document.querySelectorAll('[data-screen-ink] [data-mark]:not([data-kind="note"])')].map((g) => {
      // The mark's own strokes: not its note, nor the dashed line out to the note.
      const boxes = [...g.querySelectorAll('path.anim-stroke:not([stroke-dasharray])')].map((p) => p.getBBox());
      const x = Math.min(...boxes.map((b) => b.x));
      const y = Math.min(...boxes.map((b) => b.y));
      const box = { x, y, w: Math.max(...boxes.map((b) => b.x + b.width)) - x, h: Math.max(...boxes.map((b) => b.y + b.height)) - y };
      // A mark's note is a group of its own, written after the marks (an arrow's stays with the arrow).
      const own = [...g.querySelectorAll('text'), ...document.querySelectorAll(`[data-kind="note"][data-for="${g.getAttribute('data-mark')}"] text`)];
      return { kind: g.getAttribute('data-kind'), box, notes: own.map((t) => t.textContent) };
    })
  );
  log(`${marks.length} marks on the screen: ${marks.map((m) => `${m.kind}${m.notes.length ? ` (${m.notes.join(', ')})` : ''}`).join('; ')}`);

  // 3. The real screen, without and with AskLaava's ink.
  const invoke = (cmd, args) => page.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a), [cmd, args]);
  const visibleBefore = await page.evaluate(async () => (await import('/src/lib/settings.ts')).settingsStore.get().showInCaptures);
  const without = path.join(OUT, 'screen-without-ink.png');
  const withInk = path.join(OUT, 'screen-with-ink.png');
  await invoke('set_capture_visible', { visible: false });
  await sleep(150);
  execFileSync(SHOT, [without]);
  await invoke('set_capture_visible', { visible: true });
  await sleep(250);
  execFileSync(SHOT, [withInk]);
  await invoke('set_capture_visible', { visible: visibleBefore });

  // 4. The letters (Windows' reader on the screen without ink) against the ink (what the two screens differ in).
  const words = JSON.parse(execFileSync(OCR, [without, '2'], { encoding: 'utf8' })).words;
  const analyser = await chromium.launch({ channel: 'msedge' });
  const lab = await analyser.newPage();
  const asData = (f) => `data:image/png;base64,${readFileSync(f).toString('base64')}`;
  const inks = await lab.evaluate(
    async ([a, b, regions]) => {
      const load = async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.width, img.height);
      };
      const [A, B] = [await load(a), await load(b)];
      return regions.map(({ x, y, w, h }) => {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, n = 0;
        for (let py = Math.max(0, Math.floor(y)); py < Math.min(A.height, y + h); py++)
          for (let px = Math.max(0, Math.floor(x)); px < Math.min(A.width, x + w); px++) {
            const i = (py * A.width + px) * 4;
            if (Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2]) > 60) {
              n++;
              minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py);
            }
          }
        return n ? { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, pixels: n } : null;
      });
    },
    [asData(without), asData(withInk), marks.map((m) => ({ x: m.box.x * dpr - 4, y: m.box.y * dpr - 4, w: m.box.w * dpr + 8, h: m.box.h * dpr + 8 }))]
  );
  await analyser.close();

  let bad = 0;
  marks.forEach((mark, i) => {
    const ink = inks[i];
    if (!ink) return log(`  ${mark.kind}: no ink found on the screen`), bad++;
    // The ink of the mark's own stroke: for a mark with a note, the strokes' part (the note sits beside it).
    if (mark.kind === 'circle' || mark.kind === 'box') {
      const inside = words.filter((w) => w.x + w.w / 2 > ink.x && w.x + w.w / 2 < ink.x + ink.w && w.y + w.h / 2 > ink.y && w.y + w.h / 2 < ink.y + ink.h && w.h > 8);
      const ringed = inside.filter((w) => w.x >= ink.x && w.x + w.w <= ink.x + ink.w && w.y >= ink.y && w.y + w.h <= ink.y + ink.h);
      const target = ringed.sort((a, b) => b.w - a.w)[0];
      if (!target) return log(`  ${mark.kind}: encloses no whole word (ink ${JSON.stringify(ink)})`), bad++;
      const m = { left: target.x - ink.x, right: ink.x + ink.w - (target.x + target.w), top: target.y - ink.y, bottom: ink.y + ink.h - (target.y + target.h) };
      log(`  ${mark.kind} round "${target.text}"${mark.notes.length ? ` = ${mark.notes.join(', ')}` : ''}: clear of the letters by ${Math.round(m.left)} px left, ${Math.round(m.right)} right, ${Math.round(m.top)} above, ${Math.round(m.bottom)} below`);
      if (Math.max(m.left, m.right, m.top, m.bottom) > 30) bad++;
    } else if (mark.kind === 'underline') {
      const above = words.filter((w) => w.x < ink.x + ink.w && w.x + w.w > ink.x && w.y + w.h <= ink.y + 3 && w.y + w.h > ink.y - 30);
      const bottom = Math.max(...above.map((w) => w.y + w.h));
      const first = Math.min(...above.map((w) => w.x));
      const last = Math.max(...above.map((w) => w.x + w.w));
      log(`  underline under "${above.map((w) => w.text).join(' ')}": ${Math.round(ink.y - bottom)} px below the letters, starts ${Math.round(first - ink.x)} px before the first, ends ${Math.round(ink.x + ink.w - last)} px after the last`);
      if (ink.y - bottom < 0 || ink.y - bottom > 9) bad++;
    } else {
      const under = words.filter((w) => w.x < ink.x + ink.w && w.x + w.w > ink.x && w.y < ink.y + ink.h && w.y + w.h > ink.y);
      log(`  ${mark.kind} over "${under.map((w) => w.text).join(' ')}"`);
    }
  });

  // 5. The Vanish button: in blank space (no word under it on the real screen), and it takes everything away.
  const vanish = page.locator('[data-vanish]');
  const b = await vanish.boundingBox();
  if (!b) {
    log('there is NO Vanish button');
    bad++;
  } else {
    const under = words.filter((w) => w.x < (b.x + b.width) * dpr && w.x + w.w > b.x * dpr && w.y < (b.y + b.height) * dpr && w.y + w.h > b.y * dpr);
    log(`Vanish button at ${Math.round(b.x)},${Math.round(b.y)}: ${under.length ? `covers "${under.map((w) => w.text).join(' ')}"` : 'on blank space'}`);
    if (under.length) bad++;
    await reading.evaluate(() => window.scrollBy(0, 240));
    await sleep(1200);
    if (!(await page.locator('[data-screen-ink]').count())) (log('the marks went when the page scrolled, without Vanish'), bad++);
    await vanish.click();
    const clicked = performance.now();
    await page.waitForFunction(() => !document.querySelector('[data-screen-ink]'), undefined, { timeout: 5000 }).then(
      () => log(`marks stayed after a scroll, and smudged away ${Math.round(performance.now() - clicked)} ms after Vanish was clicked`),
      () => (log('the marks did NOT go when Vanish was clicked'), bad++)
    );
  }
  log(bad ? `\n${bad} PROBLEM(S)` : '\nAll marks landed on their words.');
  log(`pictures: ${withInk}, ${without}`);
  process.exitCode = bad ? 1 : 0;
} finally {
  // Edge was launched here, so closing it ends it and removes its profile; AskLaava is left running.
  await edge?.close().catch(() => {});
  await app?.close().catch(() => {});
  for (const row of usageBefore ?? []) await admin.from('usage').update({ messages: row.messages, tasks: row.tasks, follow_left: row.follow_left }).eq('user_id', row.user_id);
}
