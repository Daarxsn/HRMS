import { expect, test, type Page } from '@playwright/test';

const apiBase = process.env.PLAYWRIGHT_API_URL || 'http://127.0.0.1:3001/api';

/** Stands in for Google's own script, which will not run for a test address. */
const google = `window.google = { accounts: { id: {
  initialize(options) { window.__signIn = options.callback; },
  renderButton(place, options) {
    const button = document.createElement('button');
    button.textContent = 'Google test button';
    button.style.width = options.width + 'px';
    button.onclick = () => window.__signIn({ credential: 'test' });
    place.replaceChildren(button);
  },
  prompt() {}, cancel() {}, disableAutoSelect() {},
} } };`;

async function openSignIn(page: Page, email?: string) {
  await page.route('https://accounts.google.com/**', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: google }),
  );
  await page.route('**/api/auth/google', async (route) => {
    if (!email)
      return route.fulfill({ status: 403, json: { error: 'This account has no access.' } });
    const response = await page.request.post(`${apiBase}/auth/demo`, { data: { email } });
    return route.fulfill({ status: response.status(), json: await response.json() });
  });
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  test.skip(await page.locator('.setup-note').isVisible(), 'No Google client id is set here.');
  const button = page.getByRole('button', { name: 'Google test button' });
  await expect(button).toBeVisible();
  return button;
}

for (const [time, sky] of [
  ['06:30', 'sunrise'],
  ['11:00', 'day'],
  ['18:00', 'sunset'],
  ['22:00', 'night'],
])
  test(`the window shows ${sky} at ${time} in Pune`, async ({ page }) => {
    await page.clock.install({ time: new Date(`2026-12-26T${time}:00+05:30`) });
    const fetched: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/login-sky-')) fetched.push(request.url());
    });
    await page.goto('/login');
    await expect(page.locator('.login-scene')).toHaveAttribute('data-sky', sky);
    // The photo is the sunset. Of the others, only the one in use is fetched.
    const wanted = sky === 'sunset' ? 0 : 1;
    await expect.poll(() => new Set(fetched).size).toBe(wanted);
    expect(fetched.every((url) => url.endsWith(`/login-sky-${sky}.webp`))).toBe(true);
  });

test('the Google button stays in its box, and on phones in the first screen', async ({
  page,
  isMobile,
}) => {
  const button = await openSignIn(page);
  for (const [width, height] of isMobile
    ? [
        [390, 664],
        [360, 640],
        [320, 568],
      ]
    : [
        [1360, 800],
        [1100, 760],
        [1920, 1080],
      ]) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(async () => {
        const inside = await page.locator('.google-login-wrap').boundingBox();
        const box = await button.boundingBox();
        // It is drawn again after the window changes size, so for a moment it is not there.
        if (!inside || !box) return false;
        return box.x + box.width <= inside.x + inside.width && box.y + box.height <= height;
      })
      .toBe(true);
  }
});

test('signing in opens the home page and leaves nothing of the movement behind', async ({
  page,
}) => {
  const button = await openSignIn(page, 'om.admin@example.test');
  await button.click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.locator('.login-page')).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveAttribute('data-motion', /./);
  await page.getByRole('link', { name: 'Requests' }).first().click();
  await expect(page).toHaveURL(/\/admin\/approvals/);
});

test('with less motion the home page simply appears', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const button = await openSignIn(page, 'aarav.mehta@example.test');
  await page.evaluate(() => {
    const seen = ((window as any).__moved = [] as string[]);
    new MutationObserver(() => seen.push('moved')).observe(document.documentElement, {
      attributeFilter: ['data-motion'],
    });
  });
  await button.click();
  await expect(page.locator('.login-page')).toHaveCount(0);
  await expect(page.locator('#primary-navigation')).toBeAttached();
  expect(await page.evaluate(() => (window as any).__moved)).toEqual([]);
});

test('a refused account is told so and can try again', async ({ page }) => {
  const button = await openSignIn(page);
  await button.click();
  await expect(page.getByText('This account has no access.')).toBeVisible();
  await expect(button).toBeVisible();
});
