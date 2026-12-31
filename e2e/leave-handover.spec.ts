import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

const apiBase = process.env.PLAYWRIGHT_API_URL || 'http://127.0.0.1:3001/api';
const signIn = async (page: Page, email: string) =>
  expect((await page.request.post(`${apiBase}/auth/demo`, { data: { email } })).ok()).toBeTruthy();
const accessible = async (page: Page) =>
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
    ).violations,
  ).toEqual([]);

test('a suggested break becomes leave with a cover, who sees only the dates and note', async ({
  page,
  isMobile,
}) => {
  const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  const people = [`away.${run}`, `cover.${run}`].map((name) => ({
    email: `${name}@example.test`,
    fullName: name.replace('.', ' '),
  }));
  await signIn(page, 'om.admin@example.test');
  for (const [i, person] of people.entries()) {
    const made = await page.request.post(`${apiBase}/admin/users`, {
      data: {
        employeeCode: `E2E-${i}-${run}`.toUpperCase(),
        ...person,
        userType: 'EMPLOYEE',
        joinedOn: '2025-01-06',
      },
    });
    expect(made.status()).toBe(201);
    const { id } = await made.json();
    await page.request.patch(`${apiBase}/admin/users/${id}`, {
      data: { phone: '+91 98765 43210' },
    });
  }
  const [away, cover] = people;

  await signIn(page, away.email);
  await page.goto('/leave');
  await page.getByRole('button', { name: 'Show ideas' }).click();
  const use = page
    .getByRole('button', { name: /^Use these dates: .+ of (casual|earned) leave$/ })
    .first();
  await expect(use).toBeVisible();
  await use.click();
  const note = page.getByLabel('A short note');
  if (isMobile) {
    // The form is a sheet with the days already chosen; the note is its second step.
    await expect(page.getByRole('dialog').getByRole('status')).toContainText('of leave');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
  } else {
    await expect(page.getByLabel('First day')).not.toHaveValue('');
    await expect(page.getByLabel('Last day')).not.toHaveValue('');
    await expect(note).toBeFocused();
  }
  await note.fill('Private trip with family');
  await page.getByRole('button', { name: 'Add someone to cover' }).click();
  await page.getByLabel('Who covers for you').selectOption({ label: cover.fullName });
  await page.getByLabel('Handover note (optional)').fill('The March invoices are open');
  await accessible(page);
  await page.getByRole('button', { name: 'Send leave request' }).click();
  await expect(
    page.getByText(`Covered by ${cover.fullName}`).filter({ visible: true }),
  ).toBeVisible();

  await signIn(page, 'om.admin@example.test');
  await page.goto('/admin/approvals');
  const card = page.locator('.approval-request', { hasText: away.fullName });
  await expect(card).toContainText(`${cover.fullName} covers: The March invoices are open`);
  await card.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('button', { name: 'Confirm approval' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await signIn(page, cover.email);
  await page.goto('/leave');
  const covering = page.getByRole('region', { name: 'You’re covering' });
  await expect(covering).toContainText(away.fullName);
  await expect(covering).toContainText('The March invoices are open');
  await expect(page.locator('main')).not.toContainText('Private trip');
});
