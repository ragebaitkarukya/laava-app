/**
 * Drives the real AskLaava desktop app from outside, without touching the
 * user's keyboard or mouse: it connects to the app's own web view over the
 * debugging port and types into the panel there. Use it to check the native
 * pieces (apps, files, the browser) that do not exist in the browser preview.
 *
 * The app must have been started with the port open:
 *   set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223
 *   pnpm tauri dev
 *
 *   node tests/desktop/drive_app.mjs "open calculator" ["another request" ...]
 *
 * Each request is sent in turn; the script waits for its agent to finish and prints
 * the outcome and every step. A request that gets a chat reply instead says so.
 * What the agent does is real: it happens on this computer.
 */
import { chromium } from '@playwright/test';

const requests = process.argv.slice(2);
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
const page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('localhost:1420'));
if (!page) throw new Error('AskLaava page not found on the debugging port');

const prompt = page.getByRole('textbox', { name: 'Prompt' });
// By attribute, not by role: the cards stay in the page when the island closes, but are hidden then. (Home shows the same jobs; only the conversation's are counted.)
const cards = page.locator('[data-layer="chat"] [data-agent-status]');
const stop = page.getByRole('button', { name: 'Stop response' });

for (const request of requests) {
  // The agent may have stepped the panel down to the capsule; ask for it again each time.
  if (!(await prompt.isVisible())) await page.locator('.laava-island').getByRole('button', { name: /^(?:Summon AskLaava|Open AskLaava)/ }).first().click({ force: true });
  await prompt.waitFor({ state: 'visible', timeout: 5000 });
  const before = await cards.count();
  const started = performance.now();
  await prompt.fill(request);
  await prompt.press('Enter');

  // While the request is being looked at (or a chat reply streams) the composer shows Stop.
  await stop.waitFor({ state: 'attached', timeout: 3000 }).catch(() => {});
  await stop.waitFor({ state: 'detached', timeout: 45000 });

  if ((await cards.count()) === before) {
    const reply = await page.locator('.laava-bubble-in').last().innerText().catch(() => '');
    console.log(`\n> ${request}\n  answered in chat after ${Math.round(performance.now() - started)} ms: ${reply.slice(0, 240)}`);
    continue;
  }
  const card = cards.nth(before);
  await page.waitForFunction((el) => el.getAttribute('data-agent-status') !== 'running', await card.elementHandle(), { timeout: 90000 });
  const ms = Math.round(performance.now() - started);
  const job = await page.evaluate(() => globalThis.__lastAgentJob);
  console.log(`\n> ${request}\n  ${await card.getAttribute('data-agent-status')} after ${ms} ms (the card: ${job?.durationMs} ms): ${job?.result}`);
  for (const step of job?.steps ?? []) console.log(`    ${step.status === 'done' ? 'ok  ' : 'FAIL'} ${step.label}${step.detail ? ` — ${step.detail}` : ''}  @${step.endedAtMs} ms`);
}
await browser.close();
