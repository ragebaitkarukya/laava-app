import { test, expect, type Page } from '@playwright/test';

/**
 * On the desktop the page is a see-through window over the whole screen, above every other
 * app. On 2026-11-11 the interface crashed, the page's own off-white background came back,
 * and it covered the user's screen until he ended the task. These tests hold the page to:
 * whatever happens to the interface, the desktop page stays see-through.
 *
 * The desktop shell is imitated by defining the object its bridge looks for.
 */
async function pretendDesktopShell(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __TAURI_INTERNALS__: object }).__TAURI_INTERNALS__ = { invoke: async () => 0, transformCallback: () => 0 };
  });
}

const pageBackground = (page: Page) =>
  page.evaluate(() => [document.documentElement, document.body, document.getElementById('root')!].map((el) => getComputedStyle(el).backgroundColor));
const SEE_THROUGH = ['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)'];

test('the desktop page is see-through while the companion runs', async ({ page }) => {
  await pretendDesktopShell(page);
  await page.goto('/');
  await expect(page.getByTestId('desktop-mascot')).toBeVisible();
  expect(await pageBackground(page)).toEqual(SEE_THROUGH);
});

test('the desktop page stays see-through when the whole interface dies', async ({ page }) => {
  await pretendDesktopShell(page);
  // Settings that parse but are not an object: the app mounts, then fails on its next render and unmounts entirely.
  await page.addInitScript(() => localStorage.setItem('laava_config', 'null'));
  await page.goto('/');
  await expect(page.locator('#root')).toBeEmpty();
  expect(await pageBackground(page)).toEqual(SEE_THROUGH);
});

test('a crash inside the companion leaves a pill with a way back, not an empty screen', async ({ page }) => {
  await pretendDesktopShell(page);
  // A name that is not text breaks the chat panel the moment it opens.
  await page.addInitScript(() => localStorage.setItem('laava_config', JSON.stringify({ companionName: 'AskLaava', keybind: 'Alt + Space', userName: { not: 'text' }, userContext: '' })));
  await page.goto('/');
  await expect(page.getByTestId('desktop-mascot')).toBeVisible();
  await page.keyboard.press('Alt+Space');

  const pill = page.getByRole('alert').filter({ hasText: 'AskLaava hit a problem' });
  await expect(pill).toBeVisible();
  await expect(pill.getByRole('button', { name: 'Restart' })).toBeVisible();
  expect(await pageBackground(page)).toEqual(SEE_THROUGH);
  // The pill is a surface the shell is told about, so it can be clicked on the desktop.
  await expect(pill).toHaveClass(/laava-surface/);
});
