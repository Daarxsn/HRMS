import { test, expect, type Page } from '@playwright/test';

const apiBase = process.env.PLAYWRIGHT_API_URL || 'http://127.0.0.1:3001/api';
const signIn = async (page: Page, email: string) =>
  expect((await page.request.post(`${apiBase}/auth/demo`, { data: { email } })).ok()).toBeTruthy();
const day = (offset: number) =>
  new Date(Date.now() + 330 * 60000 + offset * 86400000).toISOString().slice(0, 10);

test('HR decides what a very late arrival counts as', async ({ page }) => {
  const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  const email = `late.${run}@example.test`;
  const fullName = `Lata ${run}`;
  await signIn(page, 'om.admin@example.test');
  const made = await page.request.post(`${apiBase}/admin/users`, {
    data: {
      employeeCode: `LT-${run}`,
      fullName,
      email,
      userType: 'EMPLOYEE',
      phone: '+91 98765 43210',
      joinedOn: '2026-01-05',
    },
  });
  expect(made.status()).toBe(201);

  // A corrected 11:15 arrival is late whatever time this test runs.
  const date = [-1, -2].map(day).find((d) => new Date(`${d}T12:00:00Z`).getUTCDay() !== 0)!;
  await signIn(page, email);
  const asked = await page.request.post(`${apiBase}/attendance/corrections`, {
    data: {
      date,
      requestedCheckIn: new Date(`${date}T11:15:00+05:30`).toISOString(),
      requestedCheckOut: new Date(`${date}T19:00:00+05:30`).toISOString(),
      reason: 'The app was offline that day.',
    },
  });
  expect(asked.status()).toBe(201);
  await signIn(page, 'om.admin@example.test');
  const queue = await (await page.request.get(`${apiBase}/admin/approvals`)).json();
  const correction = queue.approvals.find((r: { full_name: string }) => r.full_name === fullName);
  expect(
    (
      await page.request.post(`${apiBase}/admin/approvals/correction/${correction.id}`, {
        data: { decision: 'APPROVED' },
      })
    ).ok(),
  ).toBeTruthy();

  // The person explains.
  await signIn(page, email);
  await page.goto(`/attendance?date=${date}`);
  await expect(page.getByText('Waiting for HR')).toBeVisible();
  await page.getByRole('button', { name: 'Add a reason' }).click();
  await page.getByLabel('Reason').fill('Client visit in Baner');
  await page.getByRole('button', { name: 'Send to HR' }).click();
  await expect(page.getByText('Your reason: Client visit in Baner')).toBeVisible();

  // HR decides. Nothing is chosen for them.
  await signIn(page, 'om.admin@example.test');
  await page.goto(`/admin/approvals?filter=LATE&search=${encodeURIComponent(fullName)}`);
  await expect(page.getByText('Client visit in Baner')).toBeVisible();
  const dialog = page.getByRole('dialog');
  if (page.viewportSize()!.width <= 760) {
    // On a phone the answers are on the card, and the one pressed is filled in.
    await page.getByRole('button', { name: 'Half day off' }).click();
    await expect(dialog.getByText(/checked in at 11:15/)).toBeVisible();
    await expect(dialog.getByRole('radio', { name: /Half day off/ })).toBeChecked();
  } else {
    await page.getByRole('button', { name: 'Decide' }).click();
    await expect(dialog.getByText(/checked in at 11:15/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Save decision' }).click();
    await expect(dialog.getByText('Choose what this day counts as.')).toBeVisible();
    await dialog.getByRole('radio', { name: /Half day off/ }).check();
  }
  await dialog.getByLabel(/Note for the employee/).fill('Please call ahead');
  await dialog.getByRole('button', { name: 'Save decision' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Nothing matches this view.')).toBeVisible();

  // The person sees the result and can no longer explain.
  await signIn(page, email);
  await page.goto(`/attendance?date=${date}`);
  await expect(page.getByText('HR decision: Half day off')).toBeVisible();
  await expect(page.getByText('Note from HR: Please call ahead')).toBeVisible();
  await expect(page.getByRole('button', { name: /reason/ })).toHaveCount(0);
});
