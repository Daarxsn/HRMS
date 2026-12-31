import { test, expect, type Page } from '@playwright/test';

const apiBase = process.env.PLAYWRIGHT_API_URL || 'http://127.0.0.1:3001/api';
const signIn = async (page: Page, email: string) =>
  expect((await page.request.post(`${apiBase}/auth/demo`, { data: { email } })).ok()).toBeTruthy();

/** Adds a person as the seeded super administrator, then signs in as them. */
async function newPerson(
  page: Page,
  userType: string,
  changes?: Record<string, unknown>,
  worksAs?: null,
) {
  const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  const email = `first.${run}@example.test`;
  await signIn(page, 'om.admin@example.test');
  const made = await page.request.post(`${apiBase}/admin/users`, {
    data: { employeeCode: `E2E-${run}`, fullName: 'Nia Newcomer', email, userType, worksAs },
  });
  expect(made.status()).toBe(201);
  const { id } = await made.json();
  if (changes)
    expect(
      (await page.request.patch(`${apiBase}/admin/users/${id}`, { data: changes })).ok(),
    ).toBeTruthy();
  await signIn(page, email);
}

test('a new person completes their details once', async ({ page }) => {
  await newPerson(page, 'EMPLOYEE');
  // The Add form always sets a joining date; one left empty comes from the staff list.
  await page.route('**/api/auth/me', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (body.user) body.user.joined_on = null;
    await route.fulfill({ response, json: body });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Welcome, Nia' })).toBeVisible();
  await expect(page.getByLabel('Joining date')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Not now' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByText('Phone number is required.')).toBeVisible();
  await page.unroute('**/api/auth/me');

  // Their real record has a joining date, so only the phone number is asked for.
  await page.reload();
  await expect(page.getByLabel('Joining date')).toHaveCount(0);
  await page.getByLabel('Phone number').fill('+91 98765 43210');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.locator('#primary-navigation')).toBeAttached();
  await page.reload();
  await expect(page.locator('#primary-navigation')).toBeAttached();
  await expect(page.getByRole('heading', { name: 'Welcome, Nia' })).toHaveCount(0);
});

test('a shared administrator account can skip the form', async ({ page }) => {
  await newPerson(page, 'ADMIN', undefined, null);
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.locator('#primary-navigation')).toBeAttached();
  await expect(page.getByText('MY WORK')).toHaveCount(0);
});

test('a super admin who works as an intern has both sets of pages', async ({ page }) => {
  await newPerson(page, 'SUPER_ADMIN', { worksAs: 'INTERN', phone: '+91 98765 43210' });
  await page.goto('/admin');
  const nav = page.locator('#primary-navigation');
  await expect(nav.getByText('MY WORK')).toBeAttached();
  for (const href of ['/admin/settings', '/admin/audit', '/', '/attendance', '/leave'])
    await expect(nav.locator(`a.nav-link[href="${href}"]`)).toHaveCount(1);
  await page.goto('/leave');
  // On a phone the rules are folded away until someone wants them.
  if (page.viewportSize()!.width <= 760)
    await page.locator('summary', { hasText: 'Leave rules' }).click();
  await expect(page.getByText(/1 day for each month worked/).first()).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('#main-content h1').first()).toBeVisible();
});
