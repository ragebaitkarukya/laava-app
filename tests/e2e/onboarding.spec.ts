import { test, expect } from '@playwright/test';

/**
 * The first minutes on a computer, in the real interface: the welcome card, the hello by name, AskLaava
 * going up to where it lives, the introduction line by line, and then the island. Google itself is not
 * visited here: the page is told a session already exists, exactly as it is on the way back from Google.
 */

/** A Supabase session in the page's storage, as supabase-js keeps it, for a user called `name`. */
async function signedInAs(page: import('@playwright/test').Page, name: string) {
  await page.addInitScript((fullName) => {
    const payload = btoa(JSON.stringify({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' })).replace(/=+$/, '');
    const session = {
      access_token: `x.${payload}.y`,
      refresh_token: 'r',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u1', aud: 'authenticated', email: 'riya@example.com', user_metadata: { full_name: fullName }, app_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
    };
    localStorage.setItem('sb-gdawgslubzadzlnaywhw-auth-token', JSON.stringify(session));
  }, name);
  await page.route('**/auth/v1/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
}

test('a new computer is welcomed, and offered only Google to sign in with, with the terms one click away', async ({ page }) => {
  await page.goto('/');
  const card = page.getByRole('dialog', { name: 'Welcome to AskLaava' });
  await expect(card.getByRole('heading', { name: 'Welcome to AskLaava.' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  await expect(card.getByRole('textbox')).toHaveCount(0); // no email, no password
  await card.getByRole('button', { name: 'Privacy Policy' }).click();
  await expect(card).toContainText('AskLaava only looks at your screen when you ask it something');
  await expect(card).toContainText('manasj9202@gmail.com');
  await card.getByRole('button', { name: 'Back' }).click();
  await card.getByRole('button', { name: 'Terms' }).click();
  await expect(card).toContainText('17 messages and 17 agent tasks');
  // The island is not there yet: AskLaava has no home until the introduction is over.
  await expect(page.locator('.laava-island')).toHaveCount(0);
});

test('signed in, it says hello by first name, goes up to the top, speaks its introduction, and then the island is there', async ({ page }) => {
  await signedInAs(page, 'Riya Sharma');
  await page.goto('/');
  const card = page.getByRole('dialog', { name: 'Welcome to AskLaava' });
  await expect(card.getByRole('heading', { name: 'Hi, Riya.' })).toBeVisible();
  await card.getByRole('button', { name: 'Give me a home' }).click();

  // It now hangs from the top edge, in the middle, where the island will be.
  const top = page.locator('.laava-onboard-top');
  await expect(top).toContainText('I live up here now.');
  await expect.poll(async () => (await top.boundingBox())!.y).toBe(0);
  const box = (await top.boundingBox())!;
  expect(box.x + box.width / 2).toBeCloseTo(page.viewportSize()!.width / 2, 0);

  // Without the recording (as on a PC with no sound) the subtitles keep time by the clock, which this test drives.
  await page.route('**/onboarding/intro.mp3', (route) => route.abort());
  await page.clock.install();
  await top.getByRole('button', { name: 'Meet AskLaava' }).click();
  await expect(top).toContainText("Hey, I'm Manas, and I built AskLaava.");
  // The lines follow the clock when there is no recording, and there is no way to skip: it is one minute, once.
  await expect(top.getByRole('button')).toHaveCount(0);
  await page.clock.runFor(4_000);
  await expect(top).toContainText("it's not my voice (am just too shy T_T)");
  await page.clock.runFor(6_000);
  await expect(top).toContainText('AskLaava lives up here');
  await page.clock.runFor(50_000);

  // AskLaava itself, greeting by the name Google gave; and it is not offered again.
  await expect(page.locator('.laava-island')).toHaveCount(1);
  await expect(page.locator('.laava-onboard-top')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('laava.settings')!).userName)).toBe('Riya');
  await page.reload();
  await expect(page.locator('.laava-island')).toHaveCount(1);
  await expect(page.getByRole('dialog', { name: 'Welcome to AskLaava' })).toHaveCount(0);
});
