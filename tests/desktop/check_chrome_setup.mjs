/**
 * The Chrome setup card in the real desktop app: asks for research while the AskLaava extension is not connected,
 * and photographs the card the chat shows (no model is asked: the card comes before any agent starts). Drives the
 * app over its debugging port, never the user's keyboard or mouse.
 *
 *   (app started with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223)
 *   node tests/desktop/check_chrome_setup.mjs [out.png]
 */
import { chromium } from '@playwright/test';

const out = process.argv[2] ?? 'measurements/chrome-setup-card.png';
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
const page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('localhost:1420'));
if (!page) throw new Error('AskLaava page not found on the debugging port');

const prompt = page.getByRole('textbox', { name: 'Prompt' });
if (!(await prompt.isVisible())) await page.locator('.laava-island').getByRole('button', { name: /^(?:Summon AskLaava|Open AskLaava)/ }).first().click({ force: true });
// The chat view: the composer lives there.
const chatTab = page.getByRole('tab', { name: 'Chat' }).first();
if (await chatTab.isVisible().catch(() => false)) await chatTab.click({ force: true });
await prompt.waitFor({ state: 'visible', timeout: 8000 });
await prompt.fill('research edtech companies like Physics Wallah');
await prompt.press('Enter');
const card = page.locator('[data-chrome-setup]').last();
await card.waitFor({ state: 'visible', timeout: 15000 });
await page.waitForTimeout(800);
await card.scrollIntoViewIfNeeded();
await page.locator('[data-layer="chat"]').screenshot({ path: out });
console.log(JSON.stringify({ card: (await card.innerText()).replace(/\s+/g, ' ').slice(0, 400), shot: out }));
await browser.close().catch(() => {});
