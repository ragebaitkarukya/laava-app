/**
 * Measures how smoothly the island moves in the real desktop app, on the
 * real screen.
 *
 * Part 1, the island's own moves: it puts the island through its changes of
 * shape and reads the time between the frames of each move, as the app itself
 * recorded them (IslandMotion.frames, from requestAnimationFrame timestamps).
 *
 * Part 2, jobs: it starts three agents' jobs one after another and reads the
 * time between every frame the page painted while a job arrived on its track,
 * while three ran at once (three live drawings, in the chat, on Home and on
 * the closed island's status line) and while they finished.
 *
 * The jobs are real jobs in the real app, but the agent model is scripted
 * here (no model quota is spent) and each job only searches the user's
 * folders for a name that does not exist: nothing is opened or changed.
 *
 * The app must be running with its debugging port open (the "desktop" entry
 * in .claude/launch.json). Nothing here uses the real keyboard or mouse.
 *
 *   node tests/desktop/measure_island.mjs [rounds=3]
 */
import { connectToAskLaava } from './test_chrome.mjs';

const rounds = Number(process.argv[2] ?? 3);
const { app, page } = await connectToAskLaava();

const centre = await page.evaluate(() => window.innerWidth / 2);
const refresh = await page.evaluate(
  () =>
    new Promise((resolve) => {
      const stamps = [];
      const tick = (t) => (stamps.push(t), stamps.length < 60 ? requestAnimationFrame(tick) : resolve((stamps.at(-1) - stamps[0]) / (stamps.length - 1)));
      requestAnimationFrame(tick);
    })
);
console.log(`screen frame time while idle: ${refresh.toFixed(2)} ms (${(1000 / refresh).toFixed(0)} Hz)\n`);
const LATE = refresh * 1.5;
const all = [];
const report = (name, frames) => {
  if (frames.length === 0) return console.log(`${name}: no frames recorded`);
  all.push(...frames);
  const late = frames.filter((ms) => ms > LATE);
  console.log(`${name.padEnd(46)} ${String(frames.length).padStart(4)} frames over ${String(Math.round(frames.reduce((a, b) => a + b, 0))).padStart(4)} ms, worst ${Math.max(...frames).toFixed(1)} ms, late ${late.length}${late.length ? ` (${late.map((ms) => ms.toFixed(0)).join(', ')} ms)` : ''}`);
};

// ---------------------------------------------------------------------------
// Part 1: the island's own moves
// ---------------------------------------------------------------------------
/** A tab of the open island (every view has the same top bar; only the open one's can be clicked). */
const tab = (name) => page.locator('[data-layer][data-active="true"]').getByRole('tab', { name });
const putAway = async () => {
  await page.mouse.move(centre, 700);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(900);
};
// The island opens on the view it was last on: start every run from Home, closed.
await page.mouse.move(centre, 4);
await page.waitForTimeout(900);
if ((await page.locator('[data-layer="home"]').getAttribute('data-active')) !== 'true') await tab('Home').click();
await putAway();

console.log('The island changing shape');
/** Each step changes the island's shape; the name says from what to what. */
const steps = [
  ['bead -> home (pointer rests on it)', () => page.mouse.move(centre, 4)],
  ['home -> chat', () => tab('Chat').click()],
  ['chat -> settings', () => tab('Settings').click()],
  ['settings -> home', () => tab('Home').click()],
  ['home -> status line (Esc)', () => page.keyboard.press('Escape')],
  ['status line -> bead (Esc)', async () => (await page.mouse.move(centre, 500), page.keyboard.press('Escape'))],
];
for (let round = 1; round <= rounds; round++) {
  for (const [name, act] of steps) {
    await act();
    await page.waitForTimeout(900);
    const frames = await page.evaluate(() => window.__islandMotion.frames.slice(1)); // the first entry is the wait before the move began
    if (round === 1) report(name, frames);
    else all.push(...frames);
  }
}

// ---------------------------------------------------------------------------
// Part 2: jobs arriving, running side by side and finishing
// ---------------------------------------------------------------------------
console.log('\nJobs (three real jobs, scripted model, each only searches for a name that does not exist)');
const MARK = 'zz-asklaava-frame-check';
await page.route('**/chat/completions', async (route) => {
  const body = route.request().postDataJSON();
  if (!body.tools || !JSON.stringify(body.messages.at(-1) ?? '').includes(MARK) && !body.messages.some((m) => m.role === 'user' && String(m.content).includes(MARK))) return route.continue();
  const searched = body.messages.some((m) => m.role === 'tool');
  // A pause before each answer, as a real model has: the job shows "working out the next step" meanwhile.
  await new Promise((r) => setTimeout(r, searched ? 7000 : 500));
  const message = searched
    ? { role: 'assistant', content: 'Looked everywhere and found nothing by that name.' }
    : { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'find_files', arguments: JSON.stringify({ name: MARK }) } }] };
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ message, finish_reason: 'stop' }] }) }).catch(() => {});
});

/** Every frame the page paints from now until `stop` is called, as times between them. */
const record = () => page.evaluate(() => { const f = (window.__frameTimes = []); let last = performance.now(); const tick = (t) => { if (window.__frameTimes !== f) return; f.push(t - last); last = t; requestAnimationFrame(tick); }; requestAnimationFrame((t) => { last = t; requestAnimationFrame(tick); }); });
const stop = () => page.evaluate(() => { const f = window.__frameTimes; window.__frameTimes = null; return f; });
// What the browser itself blames for any long frame: which script ran, and for how long.
await page.evaluate(() => {
  window.__longFrames = [];
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const scripts = (entry.scripts ?? []).map((s) => `${s.invoker || s.name} ${Math.round(s.duration)} ms${s.sourceFunctionName ? ` in ${s.sourceFunctionName}` : ''}${s.sourceURL ? ` (${s.sourceURL.split('/').pop()?.split('?')[0]})` : ''}`);
      window.__longFrames.push(`${Math.round(entry.duration)} ms frame: script ${Math.round(entry.duration - (entry.duration - (entry.scripts ?? []).reduce((a, s) => a + s.duration, 0)))} ms, style and layout ${Math.round(entry.styleAndLayoutStart ? entry.startTime + entry.duration - entry.styleAndLayoutStart : 0)} ms${scripts.length ? `; ${scripts.join('; ')}` : ''}`);
    }
  }).observe({ type: 'long-animation-frame' });
});
const during = async (name, act, ms) => {
  await page.evaluate(() => (window.__longFrames.length = 0));
  await record();
  await act();
  await page.waitForTimeout(ms);
  report(name, await stop());
  for (const line of await page.evaluate(() => window.__longFrames.slice())) console.log(`      ${line}`);
};

try {
  await page.mouse.move(centre, 4);
  await page.waitForTimeout(900);
  await tab('Chat').click();
  await page.waitForTimeout(600);
  const prompt = page.getByRole('textbox', { name: 'Prompt' });
  const ask = async (n) => (await prompt.fill(`find ${MARK} ${n}`), prompt.press('Enter'));
  const tracks = page.locator('[data-layer="chat"] [data-agent-status]');
  const before = await tracks.count();

  await during('a job arrives on its track (chat)', () => ask(1), 1800);
  await during('two more arrive: three at work (chat)', async () => (await ask(2), await page.waitForTimeout(700), ask(3)), 1600);
  await during('chat -> home, three live tracks', () => tab('Home').click(), 1300);
  const running = await page.locator('[data-layer="home"] [data-agent-status="running"]').count();
  const lit = await page.locator('[data-layer="home"] .laava-track-tile[data-lit="true"] svg[data-live="true"]').count();
  await during('home -> status line, three live drawings', async () => (await page.mouse.move(centre, 700), page.keyboard.press('Escape')), 1300);
  const glyphs = await page.locator('[data-layer="pill"] .laava-pill-glyphs svg').count();
  await during('the jobs finish (status line, then the notice)', async () => {}, 7500);
  console.log(`  seen along the way: ${running} jobs running on Home with ${lit} live drawings; ${glyphs} drawings on the status line`);
  const ended = await tracks.evaluateAll((list, from) => list.slice(from).map((el) => el.getAttribute('data-agent-status')), before);
  console.log(`  how the three jobs ended: ${ended.join(', ')}`);
} finally {
  await page.unroute('**/chat/completions');
  await putAway();
}

const late = all.filter((ms) => ms > LATE);
all.sort((a, b) => a - b);
console.log(`\n${all.length} frames in all: median ${all[Math.floor(all.length / 2)].toFixed(1)} ms, 99th percentile ${all[Math.floor(all.length * 0.99)].toFixed(1)} ms, worst ${all.at(-1).toFixed(1)} ms`);
console.log(`frames that took more than one and a half screen frames (a visible hitch): ${late.length} of ${all.length}${late.length ? ` (${late.map((ms) => ms.toFixed(0)).join(', ')} ms)` : ''}`);
await app.close();
