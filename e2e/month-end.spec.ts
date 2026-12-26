import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

const apiBase = process.env.PLAYWRIGHT_API_URL || 'http://127.0.0.1:3001/api';
const signIn = async (page: Page, email: string) =>
  expect((await page.request.post(`${apiBase}/auth/demo`, { data: { email } })).ok()).toBeTruthy();

/** Opens a page and waits until the server has answered for it. */
const openMonthEnd = async (page: Page) => {
  await page.goto('/admin/month-end');
  await expect(page.getByRole('heading', { name: 'Month-end', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'People', exact: true })).toBeVisible();
};

test('a person confirms their month and gets their payslip', async ({ page }) => {
  const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  const email = `month.${run}@example.test`;
  const code = `E2E-${run}`.toUpperCase();
  await signIn(page, 'om.admin@example.test');
  const made = await page.request.post(`${apiBase}/admin/users`, {
    data: {
      employeeCode: code,
      fullName: `Mona ${run}`,
      email,
      userType: 'EMPLOYEE',
      joinedOn: '2025-01-06',
    },
  });
  expect(made.status()).toBe(201);
  const { id } = await made.json();
  await page.request.patch(`${apiBase}/admin/users/${id}`, { data: { phone: '+91 98765 43210' } });

  await signIn(page, email);
  await page.goto('/attendance');
  const confirm = page.getByRole('button', { name: 'Yes, confirm it' });
  await expect(page.getByRole('heading', { name: /^Is .+ right\?$/ })).toBeVisible();
  await page.getByRole('button', { name: 'Something is wrong' }).click();
  await expect(page.getByLabel('Work date')).toHaveValue(/-01$/);
  await page.keyboard.press('Escape');
  await confirm.click();
  await expect(confirm).toHaveCount(0);
  await page.goto('/documents');
  await expect(page.getByRole('heading', { name: 'Personal documents' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Payslips' })).toHaveCount(0);

  await signIn(page, 'om.admin@example.test');
  await openMonthEnd(page);
  const phone = page.locator('.fx-row', { hasText: `Mona ${run}` });
  const row = page.getByRole('row').filter({ hasText: `Mona ${run}` });
  await expect(
    ((await phone.isVisible()) ? phone : row).getByText('Confirmed', { exact: true }),
  ).toBeVisible();
  const scan = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(scan.violations).toEqual([]);

  await page.locator('input[type="file"]').setInputFiles([
    {
      name: `Payslip ${code}.pdf`,
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n%%EOF'),
    },
    { name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') },
  ]);
  await expect(page.getByLabel('Whose payslip is scan.pdf?')).toBeVisible();
  await page.getByRole('button', { name: 'Leave out scan.pdf' }).click();
  await expect(page.getByText(`from Payslip ${code}.pdf`)).toBeVisible();
  await page.getByRole('button', { name: /^Publish \d+ payslips?$/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await signIn(page, email);
  await page.goto('/documents');
  const payslip = page.getByRole('link', { name: /^Open payslip for / });
  await expect(payslip).toHaveCount(1);
  await expect(payslip).toHaveAttribute('href', /\/months\/payslips\/.+\/file$/);
});

test('administrators see the month but not the payslips', async ({ page }) => {
  await signIn(page, 'priya.shah@example.test');
  await openMonthEnd(page);
  await expect(page.getByRole('heading', { name: 'Payslips' })).toHaveCount(0);
});
