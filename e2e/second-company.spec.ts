import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// A customer's first day, on an EMPTY Firestore emulator. Skipped unless COMPANY_KEY names another company.
// Run by hand for one screen size at a time, each on its own empty emulator:
//   1. In server/, with the COMPANY_* settings, FIRESTORE_EMULATOR_HOST and FIREBASE_PROJECT_ID=demo-hrms set:
//      node --experimental-strip-types scripts/start-fresh-firestore.mts ../e2e/fixtures/second-company.csv --write
//   2. Start the API (DATA_BACKEND=firestore, DEMO_AUTH_ENABLED=true) and the website with the same settings,
//      and COMPANY_TIME_ZONE=Europe/London. The company's logos go in client/public/brands/<key>/.
//   3. npm run test:e2e -- e2e/second-company.spec.ts --project=chromium   (or mobile-chromium)
const apiBase = process.env.PLAYWRIGHT_API_URL || 'http://127.0.0.1:3001/api';
const name = process.env.COMPANY_NAME || '';
const emulator = process.env.FIRESTORE_EMULATOR_HOST;
const FALCHION = /falchion|xeniaa|\bpune\b|\bIST\b/i;
const LEEDS = { latitude: 53.7997, longitude: -1.5492 };

test.skip(
  !process.env.COMPANY_KEY || process.env.COMPANY_KEY === 'falchion' || !emulator,
  'Needs another company on an empty emulator',
);

const signIn = async (page: Page, email: string) =>
  expect((await page.request.post(`${apiBase}/auth/demo`, { data: { email } })).ok()).toBeTruthy();

/** Nothing of Falchion on the page or in what it was made from. */
const isTheirOwn = async (page: Page) => {
  const source = (await page.content()).replace(/<(script|style)[\s\S]*?<\/\1>/g, '');
  expect(source.match(FALCHION)?.[0]).toBeUndefined();
};

/** The date in London, and a time like 10:15 there. */
const london = (part: 'date' | 'time') =>
  part === 'date'
    ? new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' })
    : new Date().toLocaleTimeString('en-GB', { timeZone: 'Europe/London' }).slice(0, 5);

test('another company works by its own rules from its first day', async ({
  page,
  context,
  isMobile,
}) => {
  test.setTimeout(120_000);
  const today = london('date');

  // The office and the rules, before anyone has checked in, so they apply from the start.
  await signIn(page, 'om.shah@check.test');
  await page.goto('/admin/settings');
  await expect(page.getByLabel('Office name')).toHaveValue(new RegExp(name));
  await page.getByLabel('Latitude').fill(String(LEEDS.latitude));
  await page.getByLabel('Longitude').fill(String(LEEDS.longitude));
  await page.getByRole('button', { name: 'Save office settings' }).click();
  await expect(page.getByText(/saved/i).first()).toBeVisible();
  await isTheirOwn(page);

  await page.goto('/admin/rules');
  await page.getByLabel(/^Start of work/).fill('10:00');
  await page.getByLabel(/^End of work/).fill('19:00');
  await page.getByLabel(/^Late from/).fill('10:15');
  await page.getByLabel(/^Latest flexible start/).fill('11:30');
  await page.getByRole('combobox', { name: 'Saturday' }).selectOption('some');
  await expect(page.getByText(/Nobody has checked in yet/)).toBeVisible();
  await expect(page.getByLabel('Start date')).toHaveCount(0);
  await page.getByRole('button', { name: 'Check and save' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Save the change' }).click();
  await expect(page.getByText('Saved. The rules apply from the start.')).toBeVisible();
  await isTheirOwn(page);
  await page.goto('/admin/settings');
  await expect(page.getByText(/Working hours are 10:00 am to 7:00 pm/)).toContainText(
    'Monday to Friday, and the 1st, 3rd and 5th Saturday',
  );

  // Checking in at their office.
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ ...LEEDS, accuracy: 10 });
  await signIn(page, 'kabir.joshi@check.test');
  await page.goto('/');
  await expect(page.getByText(/Report time.*10:00.*10:15 AM/)).toBeVisible();
  const arrived = page.waitForResponse((r) => r.url().endsWith('/attendance/check-in'));
  await page
    .getByRole('button', { name: /check in/i })
    .first()
    .click();
  const checkIn = await arrived;
  expect(checkIn.status()).toBe(201);
  expect((await checkIn.json()).status).toBe(london('time') < '10:15' ? 'ON_TIME' : 'LATE_ENTRY');
  await isTheirOwn(page);

  // Friday to Monday around a 2nd Saturday is two days of leave for them, not three.
  const friday = new Date(`${today.slice(0, 7)}-01T12:00:00Z`);
  friday.setUTCMonth(friday.getUTCMonth() + 2);
  friday.setUTCDate(1 + ((6 - friday.getUTCDay() + 7) % 7) + 7 - 1);
  const days = [0, 3].map((n) =>
    new Date(friday.getTime() + n * 86_400_000).toISOString().slice(0, 10),
  );
  await page.goto('/leave');
  if (isMobile) {
    await page.getByRole('button', { name: 'Request leave', exact: true }).click();
    const picker = page.getByRole('group', { name: 'Choose your days' });
    for (const date of days) {
      const day = picker.locator(`[data-date="${date}"]`);
      while (!(await day.count()))
        await picker.getByRole('button', { name: 'Later month' }).click();
      await day.click();
    }
    await page.getByRole('button', { name: 'Next', exact: true }).click();
  } else {
    await page.locator('input[aria-label="First day"]').fill(days[0]);
    await page.locator('input[aria-label="Last day"]').fill(days[1]);
  }
  await page.locator('textarea[aria-label="A short note"]').fill('A weekend away');
  await isTheirOwn(page);
  await page.getByRole('button', { name: 'Send leave request' }).click();
  await expect(page.getByText(/Leave request submitted|Leave request saved/)).toBeVisible();

  // Their administrator approves it and makes the report.
  await signIn(page, 'priya.shah@check.test');
  await page.goto('/admin/approvals');
  const card = page.locator('.approval-request', { hasText: 'A weekend away' });
  await expect(card).toContainText(/\b2 days\b/);
  await isTheirOwn(page);
  await card.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('button', { name: 'Confirm approval' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.goto('/admin/reports');
  await page.getByRole('button', { name: 'Export report' }).click();
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const report = await saved;
  expect(report.suggestedFilename()).not.toMatch(FALCHION);
  const pdf = fs.readFileSync(await report.path(), 'latin1');
  expect(pdf).toContain(name);
  expect(pdf.match(FALCHION)?.[0]).toBeUndefined();
  await isTheirOwn(page);

  // The emails waiting to go out.
  const outbox = await page.request.get(
    `http://${emulator}/v1/projects/demo-hrms/databases/(default)/documents/email_outbox`,
    { headers: { Authorization: 'Bearer owner' } },
  );
  const emails = await outbox.text();
  expect(emails).toContain('A weekend away');
  expect(emails).toContain(name);
  expect(emails.match(FALCHION)?.[0]).toBeUndefined();
});
