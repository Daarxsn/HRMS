import { expect, test, type Page } from '@playwright/test';

const apiBase = process.env.PLAYWRIGHT_API_URL || 'http://127.0.0.1:3001/api';

async function signIn(page: Page, email: string) {
  const response = await page.request.post(`${apiBase}/auth/demo`, { data: { email } });
  expect(response.ok()).toBe(true);
}

const addDays = (date: string, count: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + count * 86400000).toISOString().slice(0, 10);
const indiaToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

/** A Saturday next month whose Monday is in the same month, with no fixed holiday on either. */
async function saturdayNextMonth(page: Page) {
  const today = indiaToday();
  let date = addDays(`${today.slice(0, 7)}-28`, 7);
  date = `${date.slice(0, 7)}-01`;
  const { holidays } = await (
    await page.request.get(`${apiBase}/calendar?year=${date.slice(0, 4)}`)
  ).json();
  const fixed = new Set(
    holidays.filter((h: any) => h.kind === 'FIXED').map((h: any) => String(h.date)),
  );
  const month = date.slice(0, 7);
  while (
    new Date(`${date}T12:00:00Z`).getUTCDay() !== 6 ||
    [0, 2, 3].some((n) => fixed.has(addDays(date, n)))
  )
    date = addDays(date, 1);
  expect(addDays(date, 3).slice(0, 7)).toBe(month);
  return date;
}

test('leave is chosen by dragging, by choosing two days, and by keyboard', async ({
  page,
  isMobile,
}) => {
  await signIn(page, 'aarav.mehta@example.test');
  await page.goto('/leave');
  const picker = page.getByRole('group', { name: 'Choose your days' });
  const saturday = await saturdayNextMonth(page);
  const monday = addDays(saturday, 2);
  const day = (date: string) => picker.locator(`[data-date="${date}"]`);
  const first = page.locator('input[aria-label="First day"]');
  const last = page.locator('input[aria-label="Last day"]');
  // The calendar shows the choice everywhere; the date fields are only on wider screens.
  const chosen = async (from: string, to: string) => {
    const pressed = picker.locator('[data-date][aria-pressed="true"]');
    await expect(pressed.first()).toHaveAttribute('data-date', from);
    await expect(pressed.last()).toHaveAttribute('data-date', to);
    if (isMobile) return;
    await expect(first).toHaveValue(from);
    await expect(last).toHaveValue(to);
  };
  if (isMobile) {
    await page.getByRole('button', { name: 'Request leave', exact: true }).click();
    // The sheet has to be still before anything on it is dragged.
    await page
      .locator('.drawer-panel')
      .evaluate((sheet) =>
        Promise.all(sheet.getAnimations().map((animation) => animation.finished)),
      );
  }

  await picker.getByRole('button', { name: 'Later month' }).click();
  await day(monday).scrollIntoViewIfNeeded();
  const from = (await day(saturday).boundingBox())!;
  const to = (await day(monday).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await chosen(saturday, monday);
  await expect(picker.getByRole('status')).toContainText('2 days of leave');
  await expect(picker.getByRole('status')).toContainText('1 Sunday is already off');

  await day(monday).click();
  await chosen(monday, monday);
  await day(addDays(monday, 1)).click();
  await chosen(monday, addDays(monday, 1));

  await day(saturday).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await chosen(saturday, monday);
  await expect(day(monday)).toBeFocused();

  // The fields still lead: a date typed there is what the calendar shows.
  if (isMobile) await day(saturday).click();
  else await last.fill(saturday);
  await expect(picker.getByRole('status')).toContainText('1 day of leave');
  await page.getByRole('button', { name: 'First half' }).click();
  await expect(picker.getByRole('status')).toContainText('0.5 days of leave');
});

test('balances are given for this year and the next, and no other', async ({ page }) => {
  await signIn(page, 'aarav.mehta@example.test');
  const year = Number(indiaToday().slice(0, 4));
  const status = async (query: string) =>
    (await page.request.get(`${apiBase}/leave/balances${query}`)).status();
  expect(await status('')).toBe(200);
  expect(await status(`?year=${year + 1}`)).toBe(200);
  expect(await status(`?year=${year + 2}`)).toBe(400);
  expect(await status('?year=soon')).toBe(400);
});

test('an administrator slides back to see who was in', async ({ page }) => {
  const today = indiaToday();
  // Two in the afternoon in India, whatever the time is where this runs.
  await page.clock.install({ time: new Date(`${today}T14:00:00+05:30`) });
  await signIn(page, 'om.admin@example.test');
  await page.route('**/api/admin/dashboard**', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.officeHoliday = false;
    body.recent = body.recent.map((row: any, i: number) => ({
      ...row,
      check_in_at: i === 0 ? `${today} 03:30:00` : i === 1 ? `${today} 05:30:00` : null,
      check_out_at: i === 0 ? `${today} 07:30:00` : null,
    }));
    await route.fulfill({ response, json: body });
  });
  await page.goto('/admin');
  const slider = page.getByRole('slider', { name: 'Time of day' });
  await expect(slider).toHaveAttribute('aria-valuetext', 'Now, 1 at work');
  await slider.fill(String(10 * 60));
  await expect(slider).toHaveAttribute('aria-valuetext', '10:00 am, 1 at work');
  await expect(page.getByRole('list', { name: 'At work at 10:00 am' }).locator('li')).toHaveCount(
    1,
  );
  await slider.fill(String(12 * 60));
  await expect(slider).toHaveAttribute('aria-valuetext', '12:00 pm, 2 at work');
  await slider.press('ArrowLeft');
  await expect(slider).toHaveAttribute('aria-valuetext', '11:55 am, 2 at work');
  await page.getByRole('button', { name: 'Back to now' }).click();
  await expect(slider).toHaveAttribute('aria-valuetext', 'Now, 1 at work');
});

test('the menu marker stops at the page you open', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Phones use the bar at the bottom.');
  await signIn(page, 'om.admin@example.test');
  await page.goto('/admin');
  const menu = page.getByRole('navigation', { name: 'Workspace' });
  await menu.getByRole('link', { name: 'People' }).click();
  await expect(page).toHaveURL(/\/admin\/team$/);
  await expect
    .poll(() =>
      menu.evaluate((nav) => {
        const marker = nav.querySelector(':scope > span')!.getBoundingClientRect();
        const link = nav.querySelector('.nav-active')!.getBoundingClientRect();
        return Math.abs(marker.top - link.top) + Math.abs(marker.height - link.height);
      }),
    )
    .toBeLessThan(1);
});
