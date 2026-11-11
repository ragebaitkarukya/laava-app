/**
 * Makes the pictures and clips of AskLaava for the website and the launch
 * video, into assets/: the real interface running in a browser at 1920x1080,
 * on a plain backdrop with no personal data, with the model replaced by a
 * script so every take is the same. Drawings are replays of drawings the real
 * model made (tests/fixtures/drawings).
 *
 *   assets/screens/*.png   the island in each state, on a transparent background, at 2x
 *   assets/clips/*.webm    one clip per scene, 1920x1080
 *
 * The dev server must be running (pnpm dev, port 1420).
 *
 *   node scripts/record-assets.mjs [scene ...]     (no scene: all of them)
 *
 * Limits, so nobody is surprised: the clips are the browser's own recording
 * (about 25 frames a second, not 60), and they show AskLaava only, not other
 * apps (a YouTube window, Spotify). Those need a screen recorder on the real
 * desktop.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets');
const APP = 'http://localhost:1420/?phase=mascot';
const SIZE = { width: 1920, height: 1080 };
const drawing = (name) => readFileSync(path.join(ROOT, 'tests/fixtures/drawings', `${name}.ndjson`), 'utf8').split(/\r?\n/).filter(Boolean);

/** A quiet backdrop in the product's own pastels, in place of the preview's stand-in desktop. */
const BACKDROP = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><defs>
<linearGradient id="a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FAEDCB"/><stop offset="0.5" stop-color="#C9E4DE"/><stop offset="1" stop-color="#C6DEF1"/></linearGradient>
<radialGradient id="b" cx="0.82" cy="0.9" r="0.6"><stop offset="0" stop-color="#F2C6DE" stop-opacity="0.85"/><stop offset="1" stop-color="#F2C6DE" stop-opacity="0"/></radialGradient>
</defs><rect width="1920" height="1080" fill="url(#a)"/><rect width="1920" height="1080" fill="url(#b)"/></svg>`;

/**
 * Runs inside the page before the app: answers every model request from the scene's script.
 * A request with tools is an agent's turn (answered whole); a lesson request streams the drawing's
 * lines; anything else streams the chat reply word by word.
 */
function installScript(scene) {
  const realFetch = window.fetch.bind(window);
  const encoder = new TextEncoder();
  const sse = (content) => encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  window.open = () => null; // "open in the browser" opens nothing here
  window.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.includes('/chat/completions')) return realFetch(input, init);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    if (body.tools) {
      const asked = String([...body.messages].reverse().find((m) => m.role === 'user')?.content ?? '').toLowerCase();
      const job = (scene.jobs ?? []).find((j) => asked.includes(j.when));
      const acted = body.messages.some((m) => m.role === 'tool');
      await sleep(!job ? 150 : acted ? job.takesMs : 700);
      const message = !job
        ? { role: 'assistant', content: 'NOT_A_TASK' }
        : acted
          ? { role: 'assistant', content: job.report }
          : { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'open_in_browser', arguments: JSON.stringify({ url: job.url }) } }] };
      return new Response(JSON.stringify({ choices: [{ message, finish_reason: 'stop' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    const isLesson = typeof init?.body === 'string' && init.body.includes("AskLaava's visual explainer");
    const stream = new ReadableStream({
      async start(controller) {
        if (isLesson) {
          for (const line of scene.lesson ?? ['NONE']) {
            await sleep(scene.lessonEveryMs ?? 600);
            controller.enqueue(sse(line + '\n'));
          }
        } else {
          await sleep(500);
          for (const word of (scene.reply ?? 'Here is the idea.').split(' ')) {
            await sleep(38);
            controller.enqueue(sse(word + ' '));
          }
        }
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });
    return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  };
  // A pointer that can be seen in the clip (a headless browser draws none).
  window.addEventListener('DOMContentLoaded', () => {
    const cursor = document.createElement('div');
    cursor.id = 'asset-cursor';
    cursor.innerHTML = '<svg width="22" height="26" viewBox="0 0 22 26"><path d="M2 2l0 19 5-4.6 3.4 7.6 3-1.4-3.4-7.4 7 0z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    cursor.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;pointer-events:none;transform:translate(-40px,-40px);filter:drop-shadow(0 2px 3px rgb(0 0 0 / .35))';
    document.body.appendChild(cursor);
    window.addEventListener('mousemove', (e) => (cursor.style.transform = `translate(${e.clientX - 2}px, ${e.clientY - 2}px)`), true);
  });
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });

/** A fresh page on the app with the scene's script; `clip` names the recording, or none for stills. */
async function stage(scene, { clip, transparent = false } = {}) {
  const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: clip ? 1 : 2, ...(clip ? { recordVideo: { dir: path.join(OUT, 'clips', '.raw'), size: SIZE } } : {}) });
  const page = await context.newPage();
  page.on('pageerror', (error) => console.log(`page error: ${error.message}`));
  page.on('console', (message) => message.type() === 'error' && console.log(`page says: ${message.text().slice(0, 300)}`));
  await page.route('**/desktop-wallpaper.jpg', (route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: transparent ? '<svg xmlns="http://www.w3.org/2000/svg"/>' : BACKDROP }));
  await page.addInitScript(installScript, scene);
  await page.goto(APP);
  if (transparent) await page.addStyleTag({ content: 'html, body, #root, #root > div, #root > div > div { background: transparent !important } #asset-cursor, .laava-island-shade { display: none !important }' });
  await page.waitForTimeout(1200);
  const view = () => page.locator('.laava-island').getAttribute('data-view');
  const glide = (x, y, steps = 28) => page.mouse.move(x, y, { steps });
  const act = {
    page,
    view,
    glide,
    wait: (ms) => page.waitForTimeout(ms),
    /** Bring the pointer to the island and let it rest: the island opens by itself. */
    wake: async () => {
      await glide(960, 6);
      await page.waitForTimeout(1100);
    },
    leave: async () => {
      await glide(1320, 760);
      await page.waitForTimeout(1500);
    },
    tab: async (name) => {
      if (!['home', 'chat', 'settings'].includes(await view())) await act.wake();
      const button = page.locator('[data-layer][data-active="true"]').getByRole('tab', { name });
      const box = await button.boundingBox();
      await glide(box.x + box.width / 2, box.y + box.height / 2, 14);
      await button.click();
      await page.waitForTimeout(700);
    },
    ask: async (text) => {
      const prompt = page.getByRole('textbox', { name: 'Prompt' }).filter({ visible: true });
      if (!(await prompt.isVisible())) {
        await act.wake();
        if ((await view()) !== 'chat') await act.tab('Chat');
      }
      const box = await prompt.boundingBox();
      await glide(box.x + 80, box.y + box.height / 2, 12);
      await prompt.click();
      await prompt.pressSequentially(text, { delay: 42 });
      await page.waitForTimeout(350);
      await prompt.press('Enter');
    },
    done: async () => {
      const video = page.video();
      await context.close();
      if (clip && video) {
        const target = path.join(OUT, 'clips', `${clip}.webm`);
        rmSync(target, { force: true });
        renameSync(await video.path(), target);
        console.log(`clip   ${path.relative(ROOT, target)}`);
      }
    },
  };
  return act;
}

const JOBS = [
  { when: 'lofi', url: 'https://www.youtube.com/results?search_query=lofi+beats', report: 'Lofi beats are playing in your browser.\nIt is the “lofi hip hop radio” stream.', takesMs: 6500 },
  { when: 'weather', url: 'https://www.google.com/search?q=weather+today', report: 'Today’s weather is open in your browser.', takesMs: 9000 },
  { when: 'recipe', url: 'https://www.google.com/search?q=easy+pasta+recipe', report: 'Found an easy pasta recipe and opened it.\nIt takes about 20 minutes.', takesMs: 11500 },
];
const SKY = 'Sunlight is every colour mixed together. As it passes through the air, the tiny molecules scatter the short blue waves far more than the long red ones, so blue light reaches your eyes from every part of the sky. At sunset the light crosses much more air, most of the blue is scattered away before it gets to you, and what is left is orange and red.';

const SCENES = {
  /** The island asleep, a pointer comes to it, it wakes, the pointer leaves, it sleeps: three takes. */
  '01-island-wakes': async () => {
    const s = await stage({}, { clip: '01-island-wakes' });
    await s.glide(1300, 700, 1);
    await s.wait(1500);
    for (let take = 0; take < 3; take++) {
      await s.wake();
      await s.wait(1400);
      await s.leave();
      await s.wait(900);
    }
    await s.done();
  },
  /** The hero: a question, and the drawing made stroke by stroke. */
  '02-drawing-heart': async () => {
    const s = await stage({ lesson: drawing('heart'), lessonEveryMs: 750, reply: 'Here is the heart, drawn part by part: four chambers, the valves between them, and the great vessels that carry blood in and out.' }, { clip: '02-drawing-heart' });
    await s.wait(800);
    await s.wake();
    await s.tab('Chat');
    await s.ask('Draw the structure of the human heart');
    await s.page.waitForFunction(() => window.__lastSlipPadOpTimings, null, { timeout: 90_000 }).catch(() => {});
    await s.leave();
    await s.wait(2500);
    await s.done();
  },
  /** A second, different drawing, quicker. */
  '03-drawing-neuron': async () => {
    const s = await stage({ lesson: drawing('neuron'), lessonEveryMs: 450, reply: 'A neuron: dendrites take signals in, the axon carries them away.' }, { clip: '03-drawing-neuron' });
    await s.wake();
    await s.tab('Chat');
    await s.ask('Draw a neuron');
    await s.page.waitForFunction(() => window.__lastSlipPadOpTimings, null, { timeout: 90_000 }).catch(() => {});
    await s.leave();
    await s.wait(2000);
    await s.done();
  },
  /** A question typed, the answer arriving. */
  '04-chat-answer': async () => {
    const s = await stage({ reply: SKY }, { clip: '04-chat-answer' });
    await s.wake();
    await s.tab('Chat');
    await s.ask('Why is the sky blue?');
    await s.wait(7500);
    await s.done();
  },
  /** One errand: asked, the island steps aside and counts it, then says it is done. */
  '05-one-job': async () => {
    const s = await stage({ jobs: JOBS }, { clip: '05-one-job' });
    await s.wake();
    await s.tab('Chat');
    await s.ask('Play lofi beats on YouTube');
    await s.wait(1200);
    await s.leave();
    await s.wait(9500); // works, finishes, shows the notice
    await s.wake();
    await s.wait(2500);
    await s.done();
  },
  /** Three errands at once: the deck on Home, turned by hand, then the reports in the conversation. */
  '06-three-jobs': async () => {
    // Long enough that all three are still at work while the deck is turned; they finish once the conversation is back.
    const s = await stage({ jobs: JOBS.map((job, i) => ({ ...job, takesMs: 21_000 + i * 600 })) }, { clip: '06-three-jobs' });
    await s.wake();
    await s.tab('Chat');
    for (const text of ['Play lofi beats on YouTube', 'Open today’s weather', 'Find me an easy pasta recipe']) {
      await s.ask(text);
      await s.wait(900);
    }
    await s.leave();
    await s.wait(900);
    await s.wake();
    await s.tab('Home');
    await s.glide(960, 300, 20);
    await s.wait(900);
    await s.glide(1090, 250, 22); // the front card leans towards the pointer
    await s.glide(840, 350, 30);
    await s.wait(500);
    const behind = s.page.locator('.laava-deck-card[data-near="true"]:not([data-front="true"])').first();
    const box = await behind.boundingBox();
    await s.glide(box.x + 40, box.y + 120, 16);
    await behind.click({ position: { x: 40, y: 120 } });
    await s.wait(2600);
    await s.tab('Chat');
    await s.wait(13_000); // the reports arrive one after another
    await s.done();
  },
  /** Stills of every state, on a transparent background at 2x. */
  screens: async () => {
    const island = { x: 480, y: 0, width: 960, height: 620 };
    const shot = async (s, name, clip = island) => {
      await s.page.screenshot({ path: path.join(OUT, 'screens', `${name}.png`), clip, omitBackground: true });
      console.log(`screen assets/screens/${name}.png`);
    };
    let s = await stage({ reply: SKY }, { transparent: true });
    await shot(s, 'island-asleep', { x: 760, y: 0, width: 400, height: 80 });
    await s.wake();
    if ((await s.view()) !== 'home') await s.tab('Home');
    await shot(s, 'island-home');
    await s.tab('Chat');
    await shot(s, 'island-chat-empty');
    await s.ask('Why is the sky blue?');
    await s.wait(6500);
    await shot(s, 'island-chat-answer');
    await s.tab('Settings');
    await shot(s, 'island-settings', { x: 480, y: 0, width: 960, height: 700 });
    await s.done();

    // Longer jobs than in the clips, so all three are still at work in every still.
    s = await stage({ jobs: JOBS.map((job) => ({ ...job, takesMs: job.takesMs + 14_000 })) }, { transparent: true });
    await s.wake();
    await s.tab('Chat');
    for (const text of ['Play lofi beats on YouTube', 'Open today’s weather', 'Find me an easy pasta recipe']) {
      await s.ask(text);
      await s.wait(900);
    }
    await s.leave();
    await shot(s, 'island-status-3-working', { x: 660, y: 0, width: 600, height: 90 });
    await s.wake();
    if ((await s.view()) !== 'chat') await s.tab('Chat');
    await shot(s, 'island-chat-jobs-working');
    await s.tab('Home');
    await s.glide(960, 476, 6); // off the cards, still on the island
    await s.wait(900);
    await shot(s, 'island-home-deck');
    await s.tab('Chat');
    await s.leave();
    await s.wait(1800);
    await s.page.waitForFunction(() => document.querySelector('.laava-island')?.getAttribute('data-view') === 'notice', null, { timeout: 15_000 }).catch(() => {});
    await s.wait(500);
    await shot(s, 'island-notice-done', { x: 660, y: 0, width: 600, height: 130 });
    await s.wait(9000);
    await s.wake();
    if ((await s.view()) !== 'chat') await s.tab('Chat');
    await s.wait(1500);
    await shot(s, 'island-chat-jobs-done');
    await s.done();

    s = await stage({ lesson: drawing('heart'), lessonEveryMs: 120, reply: 'Here is the heart, drawn part by part.' }, { transparent: true });
    await s.wake();
    await s.tab('Chat');
    await s.ask('Draw the structure of the human heart');
    await s.page.waitForFunction(() => window.__lastSlipPadOpTimings, null, { timeout: 90_000 }).catch(() => {});
    await s.wait(2500);
    await shot(s, 'drawing-heart-full-screen', { x: 0, y: 0, ...SIZE });
    await s.done();

    // Each drawing's card alone.
    for (const [name, ask] of [['heart', 'Draw the human heart'], ['neuron', 'Draw a neuron'], ['nephron', 'Draw a nephron'], ['guard-cells', 'Draw guard cells and the stoma'], ['cell', 'Draw a plant cell']]) {
      s = await stage({ lesson: drawing(name), lessonEveryMs: 120, reply: 'Here it is, part by part.' }, { transparent: true });
      await s.wake();
      await s.tab('Chat');
      await s.ask(ask);
      await s.page.waitForFunction(() => window.__lastSlipPadOpTimings, null, { timeout: 90_000 }).catch(() => {});
      await s.wait(2500);
      const card = s.page.locator('[aria-label^="SlipPad title bar"]').locator('..');
      if (await card.count()) {
        await card.first().screenshot({ path: path.join(OUT, 'screens', `drawing-${name}-card.png`), omitBackground: true });
        console.log(`screen assets/screens/drawing-${name}-card.png`);
      }
      await s.done();
    }
  },
};

mkdirSync(path.join(OUT, 'screens'), { recursive: true });
mkdirSync(path.join(OUT, 'clips'), { recursive: true });
const wanted = process.argv.slice(2);
for (const [name, run] of Object.entries(SCENES)) {
  if (wanted.length && !wanted.includes(name)) continue;
  console.log(`\n== ${name}`);
  await run();
}
await browser.close();
rmSync(path.join(OUT, 'clips', '.raw'), { recursive: true, force: true });
console.log(`\nIn assets/: ${readdirSync(path.join(OUT, 'screens')).length} screens, ${readdirSync(path.join(OUT, 'clips')).length} clips.`);
