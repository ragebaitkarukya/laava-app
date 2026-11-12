import { test, expect, type Page } from '@playwright/test';

/**
 * On the desktop the page is a see-through window over the whole screen, above every other
 * app. On 2026-11-11 the interface crashed, the page's own off-white background came back,
 * and it covered the user's screen until he ended the task. These tests hold the page to:
 * whatever happens to the interface, the desktop page stays see-through.
 *
 * The desktop shell is imitated by defining the object its bridge looks for.
 */
async function pretendDesktopShell(page: Page, { onboarded = true } = {}) {
  await page.addInitScript((done) => {
    if (done) localStorage.setItem('laava.onboarded', 'true');
    (window as unknown as { __TAURI_INTERNALS__: object }).__TAURI_INTERNALS__ = { invoke: async () => 0, transformCallback: () => 0 };
  }, onboarded);
}

const pageBackground = (page: Page) =>
  page.evaluate(() => [document.documentElement, document.body, document.getElementById('root')!].map((el) => getComputedStyle(el).backgroundColor));
const SEE_THROUGH = ['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)'];

test('the desktop page is see-through while the companion runs', async ({ page }) => {
  await pretendDesktopShell(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Summon AskLaava' })).toBeVisible();
  expect(await pageBackground(page)).toEqual(SEE_THROUGH);
});

test('the desktop page is see-through during onboarding too: only the welcome card is on the screen', async ({ page }) => {
  await pretendDesktopShell(page, { onboarded: false });
  await page.goto('/');
  await expect(page.getByRole('dialog', { name: 'Welcome to AskLaava' })).toBeVisible();
  expect(await pageBackground(page)).toEqual(SEE_THROUGH);
  // No stand-in desktop is painted behind it on the real desktop.
  expect(await page.evaluate(() => [...document.querySelectorAll('*')].filter((el) => getComputedStyle(el).backgroundImage.includes('desktop-wallpaper')).length)).toBe(0);
});

test('a crash inside the companion leaves a pill with a way back, not an empty screen', async ({ page }) => {
  await pretendDesktopShell(page);
  // Something the island calls when it mounts fails: the companion's interface cannot come up.
  await page.addInitScript(() => {
    window.matchMedia = () => {
      throw new Error('made to fail for this test');
    };
  });
  await page.goto('/');

  const pill = page.getByRole('alert').filter({ hasText: 'AskLaava hit a problem' });
  await expect(pill).toBeVisible();
  await expect(pill.getByRole('button', { name: 'Restart' })).toBeVisible();
  expect(await pageBackground(page)).toEqual(SEE_THROUGH);
  // The pill is a surface the shell is told about, so it can be clicked on the desktop.
  await expect(pill).toHaveClass(/laava-surface/);
});
