/**
 * Can AskLaava say what is on the screen?
 *
 * The owner's report: it "could see YouTube playing but could not read the
 * title". This opens a real YouTube video (muted) in a plain Chrome, asks
 * AskLaava in its chat what the video is called, and checks the answer names
 * it. It also prints what the shell told the page was on screen, which is
 * what the answer rests on (the window's title and what Windows reports as
 * playing), so a wrong answer can be traced to the facts or to the model.
 *
 * The app must be running with its debugging port open (the "desktop" entry in
 * .claude/launch.json). Real models answer (two or three requests). Nothing
 * here uses the real keyboard or mouse; a Chrome window appears for about 30
 * seconds and closes by itself.
 *
 *   node tests/desktop/check_screen_reading.mjs
 */
import { connectToAskLaava, openTestChrome } from './test_chrome.mjs';

// Big Buck Bunny, published by the Blender Foundation.
const VIDEO = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const EXPECT = /big buck bunny/i;
const QUESTIONS = ["what's the title of the video I'm watching?", 'what is playing right now?'];

const { app, page: island } = await connectToAskLaava();
const { page: yt, close } = await openTestChrome(VIDEO, { port: 9339 });
let wrong = 0;
try {
  await yt.waitForSelector('video', { timeout: 20000 }).catch(async () => {
    throw new Error(`no video on the page that loaded: ${yt.url()} ("${await yt.title()}")`);
  });
  await yt.waitForTimeout(2500);
  if (await yt.evaluate(() => document.querySelector('video')?.paused)) await yt.keyboard.press('k');
  await yt.waitForFunction(() => { const v = document.querySelector('video'); return v && !v.paused && v.currentTime > 1; }, { timeout: 20000 });
  await yt.waitForTimeout(1500);

  const facts = await island.evaluate(async () => ({ windows: await window.__TAURI_INTERNALS__.invoke('screen_windows'), playing: await window.__TAURI_INTERNALS__.invoke('media_now') }));
  console.log(`what the shell reports:\n  in front: ${facts.windows.front?.title} (${facts.windows.front?.app})\n  playing:  ${facts.playing.map((s) => `${s.status} "${s.title}" by ${s.artist} [${s.app}]`).join('; ') || 'nothing'}\n  others:   ${facts.windows.others.map((w) => w.title).slice(0, 5).join(' | ')}\n`);

  const prompt = island.getByRole('textbox', { name: 'Prompt' });
  const stop = island.getByRole('button', { name: 'Stop response' });
  for (const question of QUESTIONS) {
    if (!(await prompt.isVisible())) await island.locator('.laava-island').getByRole('button', { name: /^(?:Summon AskLaava|Open AskLaava)/ }).first().click({ force: true });
    await prompt.waitFor({ state: 'visible', timeout: 5000 });
    const started = performance.now();
    await prompt.fill(question);
    await prompt.press('Enter');
    await stop.waitFor({ state: 'attached', timeout: 3000 }).catch(() => {});
    await stop.waitFor({ state: 'detached', timeout: 60000 });
    await island.waitForTimeout(300);
    // The answer is a chat reply, or (for "what is playing") an agent's result.
    const reply = await island.locator('[data-layer="chat"] .laava-bubble-in, [data-layer="chat"] [data-agent-status]').last();
    if ((await reply.getAttribute('data-agent-status')) === 'running') await island.waitForFunction((el) => el.getAttribute('data-agent-status') !== 'running', await reply.elementHandle(), { timeout: 60000 });
    const text = (await reply.innerText()).replace(/\s+/g, ' ').trim();
    const ok = EXPECT.test(text);
    if (!ok) wrong++;
    console.log(`> ${question}\n  ${ok ? 'RIGHT' : 'WRONG'} after ${Math.round(performance.now() - started)} ms: ${text.slice(0, 260)}\n`);
  }
} finally {
  await island.keyboard.press('Escape');
  await island.keyboard.press('Escape');
  await close();
  await app.close().catch(() => {});
}
process.exit(wrong ? 1 : 0);
