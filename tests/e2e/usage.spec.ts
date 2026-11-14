import { test, expect } from '@playwright/test';

/**
 * What is left of the month, in the island's bar: a ring, and a card under it while the pointer rests there.
 * The numbers come from the model route's /usage, which is answered here.
 */
test('the ring in the bar shows what is left this month, and when it starts again', async ({ page }) => {
  await page.addInitScript(() => {
    const payload = btoa(JSON.stringify({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' })).replace(/=+$/, '');
    const session = { access_token: `x.${payload}.y`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'u1', aud: 'authenticated', email: 'riya@example.com', user_metadata: { full_name: 'Riya' }, app_metadata: {}, created_at: '2026-01-01T00:00:00Z' } };
    localStorage.setItem('sb-gdawgslubzadzlnaywhw-auth-token', JSON.stringify(session));
  });
  await page.route('**/auth/v1/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  const resetsAt = new Date(Date.now() + (3 * 24 + 5) * 3600_000 + 60_000).toISOString();
  await page.route('**/functions/v1/model/usage', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ messages: { used: 11, limit: 20 }, tasks: { used: 10, limit: 10 }, resetsAt }) }));

  await page.goto('/?phase=mascot');
  await page.mouse.move(640, 4);
  const ring = page.locator('[data-layer][data-active="true"]').getByRole('button', { name: '9 of 20 messages left this month' });
  await expect(ring).toBeVisible();
  await expect(page.locator('.laava-usage-card')).toHaveCount(0);

  await ring.hover();
  const card = page.locator('.laava-usage-card');
  await expect(card).toContainText('11 / 20 this month');
  await expect(card).toContainText('10 / 10 this month');
  await expect(card).toContainText('Starts again in 3d 5h');
  // What is used up is shown in red as well as said in numbers.
  await expect(card.getByRole('progressbar', { name: 'Tasks and sketches' })).toHaveAttribute('data-spent', 'true');
  await expect(card.getByRole('progressbar', { name: 'Messages' })).toHaveAttribute('data-spent', 'false');
  // It hangs under the ring, below the island's bar, and goes when the pointer leaves the ring.
  const [ringBox, cardBox] = [(await ring.boundingBox())!, (await card.boundingBox())!];
  expect(cardBox.y).toBeGreaterThan(ringBox.y + ringBox.height);
  expect(Math.abs(cardBox.x + cardBox.width / 2 - (ringBox.x + ringBox.width / 2))).toBeLessThan(3);
  await page.mouse.move(640, 300);
  await expect(card).toHaveCount(0);
});
