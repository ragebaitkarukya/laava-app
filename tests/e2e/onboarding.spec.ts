import { test, expect } from '@playwright/test';

/**
 * The first minutes on a computer, in the real interface: the welcome card, the hello by name, AskLaava
 * going up to where it lives, the introduction line by line, and then the island. Google itself is not
 * visited here: the page is told a session already exists, exactly as it is on the way back from Google.
 */

/** A Supabase session in the page's storage, as supabase-js keeps it, for a user called `name`. */
async function signedInAs(page: import('@playwright/test').Page, name: string, lastSignIn = '2026-01-01T00:00:01Z') {
  await page.addInitScript(([fullName, lastSignIn]) => {
    const payload = btoa(JSON.stringify({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' })).replace(/=+$/, '');
    const session = {
      access_token: `x.${payload}.y`,
      refresh_token: 'r',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u1', aud: 'authenticated', email: 'riya@example.com', user_metadata: { full_name: fullName }, app_metadata: {}, created_at: '2026-01-01T00:00:00Z', last_sign_in_at: lastSignIn },
    };
    localStorage.setItem('sb-gdawgslubzadzlnaywhw-auth-token', JSON.stringify(session));
  }, [name, lastSignIn]);
  await page.route('**/auth/v1/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  // The apps on offer in Integrations, as AskLaava's server lists them for a signed-in user.
  await page.route('**/functions/v1/apps', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      body: JSON.stringify({ apps: [{ slug: 'gmail', name: 'Gmail', about: 'Read, write and send email.', logo: '' }, { slug: 'slack', name: 'Slack', about: 'Messages and channels.', logo: '' }], accounts: [] }),
    })
  );
}

test('a new computer is welcomed, and offered only Google to sign in with, with the terms one click away', async ({ page }) => {
  await page.goto('/');
  const card = page.getByRole('dialog', { name: 'Welcome to AskLaava' });
  await expect(card.getByRole('heading', { name: 'Welcome to AskLaava.' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  await expect(card.getByRole('textbox')).toHaveCount(0); // no email, no password
  await card.getByRole('button', { name: 'Privacy Policy' }).click();
  await expect(card).toContainText('AskLaava only looks at your screen when you ask it something');
  await expect(card).toContainText('hello@asklaava.com');
  await card.getByRole('button', { name: 'Back' }).click();
  await card.getByRole('button', { name: 'Terms' }).click();
  await expect(card).toContainText('14 Asks and 7 Talk-backs a month');
  // The island is not there yet: AskLaava has no home until the introduction is over.
  await expect(page.locator('.laava-island')).toHaveCount(0);
});

test('signed in, it says hello by first name, goes up to the top, and AskLaava shows itself around with its own cursor', async ({ page }) => {
  await signedInAs(page, 'Riya Sharma');
  await page.goto('/');
  const card = page.getByRole('dialog', { name: 'Welcome to AskLaava' });
  await expect(card.getByRole('heading', { name: 'Hi, Riya.' })).toBeVisible();
  await card.getByRole('button', { name: 'Give me a home' }).click();

  // It now hangs from the top edge, in the middle, where the island will be.
  const top = page.locator('.laava-onboard');
  await expect(top).toContainText('I live up here now.');
  await expect.poll(async () => (await top.boundingBox())!.y).toBe(0);
  const box = (await top.boundingBox())!;
  expect(box.x + box.width / 2).toBeCloseTo(page.viewportSize()!.width / 2, 0);

  // Without the recording (as on a PC with no sound) the tour keeps time by the clock, which this test drives.
  await page.route('**/onboarding/tour.mp3', (route) => route.abort());
  await page.clock.install();
  await top.getByRole('button', { name: 'Meet AskLaava' }).click();
  await page.clock.runFor(1_000);

  // The island is there, and the tour runs on it: the first line, and AskLaava's own cursor with its name.
  const island = page.locator('.laava-island');
  await expect(island).toHaveCount(1);
  await expect(page.locator('.laava-onboard')).toHaveCount(0);
  await expect(page.locator('.laava-tour-line')).toContainText("Hey, I'm Manas. I built AskLaava");
  await expect(page.locator('.laava-tour-tag')).toHaveText('Laava');

  // First the cursor writes "hi" by hand (about 2.1 s, HELLO_MS in Tour.tsx), then the recording starts.
  await expect(page.locator('.laava-tour-ink g[data-ink="hi"] path')).not.toHaveCount(0);
  await page.clock.runFor(2_000);
  await expect(page.locator('.laava-tour-ink g[data-ink="hi"] path')).toHaveCount(3); // the h, the hump running into the i, the dot
  // Line 4, "Rest your mouse on it, and it opens": the island opens by itself (the test's pointer is nowhere near).
  await page.clock.runFor(18_700 + 2_200 - 2_000);
  await expect(page.locator('.laava-tour-ink g[data-ink="hi"]')).toHaveCount(0); // smudged away at line 2
  await expect(island).toHaveAttribute('data-view', 'home');
  // Line 6, "Hold Alt and Space": the island listens (no microphone).
  await page.clock.runFor(8_400);
  await expect(island.getByText('Listening', { exact: true })).toBeVisible();

  // To the end: the tour is gone and the island is AskLaava's own again; greeted by the name Google gave.
  // Line 12, "Connect Gmail...": Integrations, and a loop drawn by hand round Gmail, gone again at line 13.
  // The page's clock stands still from here unless the test moves it, so waiting for the server costs no tour time.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1));
  const caption = page.locator('.laava-tour-line');
  while (!((await caption.textContent()) ?? '').startsWith('Connect Gmail')) await page.clock.runFor(200);
  await page.clock.runFor(400); // Integrations opens and asks the server for its apps...
  await page.waitForTimeout(800); // ...which (pretending) answers in real time
  await page.clock.runFor(3_000);
  const loop = page.locator('.laava-tour-ink g[data-ink="gmail"] path');
  await expect(loop).toHaveCount(1);
  const gmail = (await page.locator('.laava-app-row', { hasText: 'Gmail' }).boundingBox())!;
  const ring = (await loop.boundingBox())!;
  expect(ring.x).toBeLessThan(gmail.x);
  expect(ring.x + ring.width).toBeGreaterThan(gmail.x + gmail.width);
  expect(ring.y).toBeLessThan(gmail.y);
  expect(ring.y + ring.height).toBeGreaterThan(gmail.y + gmail.height);
  await page.clock.runFor(2_500);
  await expect(page.locator('.laava-tour-ink g[data-ink="gmail"]')).toHaveCount(0);

  await page.clock.runFor(60_000);
  await expect(page.locator('.laava-tour')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('laava.settings')!).userName)).toBe('Riya');
  await page.reload();
  await expect(page.locator('.laava-island')).toHaveCount(1);
  await expect(page.getByRole('dialog', { name: 'Welcome to AskLaava' })).toHaveCount(0);
  await expect(page.locator('.laava-tour')).toHaveCount(0); // not again by itself
});

test('signing in again after the first time: welcomed back and taken straight to AskLaava, with no introduction', async ({ page }) => {
  await signedInAs(page, 'Riya Sharma', '2026-03-05T10:00:00Z');
  await page.goto('/');
  const card = page.getByRole('dialog', { name: 'Welcome to AskLaava' });
  await expect(card.getByRole('heading', { name: 'Welcome back, Riya.' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Give me a home' })).toHaveCount(0);
  await expect(page.locator('.laava-island')).toHaveCount(1);
  await expect(page.locator('.laava-onboard')).toHaveCount(0);
  await expect(page.locator('.laava-tour-line')).toHaveCount(0);
});
