import { expect, test } from '@playwright/test';

const api = process.env.PLAYWRIGHT_API_URL || 'http://127.0.0.1:3001/api';

test.beforeEach(async ({ page }) => {
  const signIn = await page.request.post(`${api}/auth/demo`, {
    data: { email: 'om.admin@example.test' },
  });
  expect(signIn.ok()).toBe(true);
});

test('opening a person keeps the search and does not read the list again', async ({ page }) => {
  await page.goto('/admin/team');
  const search = page.getByLabel('Search people');
  await search.fill('mira');
  const card = page.locator('[data-person]');
  await expect(card).toHaveCount(1);

  let reads = 0;
  page.on('request', (request) => {
    if (/\/admin\/users(\?|$)/.test(request.url())) reads += 1;
  });
  await card.click();
  await expect(page.getByRole('dialog')).toContainText('Mira Desai');
  await expect(page).toHaveURL(/\/admin\/team\/.+/);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/admin\/team$/);
  await expect(search).toHaveValue('mira');
  expect(reads).toBe(0);
  await expect(page.locator('html')).not.toHaveAttribute('data-motion', /.+/);
});

test('a page that fails leaves the menu working and can be tried again', async ({ page }) => {
  await page.goto('/admin/lab');
  await page.getByRole('button', { name: 'Break this page' }).click();
  await expect(page.getByRole('heading', { name: 'This page stopped working' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'People' }).first()).toBeAttached();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Component laboratory' })).toBeVisible();
});

test('losing the connection is announced, and so is its return', async ({ page, context }) => {
  await page.goto('/admin');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText('You’re offline.')).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText('You’re offline.')).toHaveCount(0);
  await expect(page.getByText('You’re back online.')).toBeVisible();
});

test('the theme changes at once when less motion is asked for', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const phone = page.viewportSize()!.width <= 760;
  await page.goto(phone ? '/admin/more' : '/admin/reports');
  const html = page.locator('html');
  const before = await html.getAttribute('data-theme');
  await (
    phone
      ? page.getByRole('switch', { name: 'Dark mode' })
      : page.getByRole('button', { name: /^Switch to (dark|light) mode$/ })
  ).click();
  await expect(html).toHaveAttribute('data-theme', before === 'dark' ? 'light' : 'dark');
  await expect(html).not.toHaveAttribute('data-motion', /.+/);
});
