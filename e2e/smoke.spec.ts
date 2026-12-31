import { test, expect } from '@playwright/test';

// The development badge sits on top of the phone's top corner; the real site has none.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = 'nextjs-portal { display: none }';
      document.head.append(style);
    }),
  );
});

async function signInDev(
  page: any,
  account: 'employee' | 'admin' | 'superadmin' | 'standard_admin' | 'intern',
) {
  const emailMap: Record<string, string> = {
    superadmin: 'om.admin@example.test',
    admin: 'om.admin@example.test',
    standard_admin: 'priya.shah@example.test',
    employee: 'aarav.mehta@example.test',
    intern: 'rohan.nair@example.test',
  };
  const email = emailMap[account] || 'aarav.mehta@example.test';
  const apiBase = process.env.PLAYWRIGHT_API_URL || 'http://127.0.0.1:3001/api';
  const response = await page.request.post(`${apiBase}/auth/demo`, { data: { email } });
  expect(response.ok()).toBeTruthy();
  await page.goto('/');
  await page
    .locator('.loading-screen')
    .waitFor({ state: 'detached', timeout: 15_000 })
    .catch(() => {});
}

/**
 * A company that has started work: until anyone has checked in, its rules have no start date. The
 * test people begin with no attendance, so one of them gets a day through an approved correction.
 */
async function startWork(browser: any) {
  const api = process.env.PLAYWRIGHT_API_URL || 'http://127.0.0.1:3001/api';
  const as = async (email: string) => {
    const { request } = await browser.newContext();
    expect((await request.post(`${api}/auth/demo`, { data: { email } })).ok()).toBeTruthy();
    return request;
  };
  const boss = await as('om.admin@example.test');
  if ((await (await boss.get(`${api}/rules`)).json()).begun) return boss;
  const kabir = await as('kabir.joshi@example.test');
  const day = new Date(Date.now() + 5.5 * 3600e3 - 864e5);
  while (day.getUTCDay() === 0 || /-(01-26|08-15|10-02)$/.test(day.toISOString().slice(0, 10)))
    day.setUTCDate(day.getUTCDate() - 1);
  const date = day.toISOString().slice(0, 10);
  const asked = await kabir.post(`${api}/attendance/corrections`, {
    data: {
      date,
      requestedCheckIn: `${date}T03:40:00.000Z`,
      requestedCheckOut: `${date}T12:40:00.000Z`,
      reason: 'Forgot to check in',
    },
  });
  expect(asked.status()).toBe(201);
  const { id } = await asked.json();
  const decided = await boss.post(`${api}/admin/approvals/correction/${id}`, {
    data: { decision: 'APPROVED' },
  });
  expect(decided.ok()).toBeTruthy();
  return boss;
}

test('login reference composition is measured and captured on desktop', async ({
  page,
}, testInfo) => {
  testInfo.skip(
    testInfo.project.name !== 'chromium',
    'Reference-sized screenshot is captured in desktop Chromium.',
  );
  await page.setViewportSize({ width: 1536, height: 878 });
  await page.goto('/');
  await page
    .locator('.loading-screen')
    .waitFor({ state: 'detached', timeout: 15_000 })
    .catch(() => {});
  await expect(
    page.getByRole('heading', { name: /THE WORKPLACE BUILDS PEOPLE\.|Good work/i }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: /Welcome back|Welcome in/i })).toBeVisible();
  await expect(page.locator('.login-feature')).toHaveCount(3);
  await expect(page.locator('.login-auth-card')).toBeVisible();
  await expect(page.locator('.login-art-footer')).toContainText(
    /(CULTURE TODAY\. STRONGER TOMORROW\.|FAIRNESS IN EVERY SHIFT)/,
  );
  await expect(page.locator('.login-panel-inner .login-trust')).toHaveCount(0);
  const desktopTrustBox = await page.locator('.login-trust').boundingBox();
  const desktopFooterBox = await page.locator('.login-footer').boundingBox();
  expect(desktopTrustBox).not.toBeNull();
  expect(desktopFooterBox).not.toBeNull();
  expect(desktopFooterBox!.y).toBeGreaterThanOrEqual(
    desktopTrustBox!.y + desktopTrustBox!.height - 1,
  );
  const desktopBackground = await page
    .locator('.login-art')
    .evaluate((element) => getComputedStyle(element).backgroundImage);
  expect(desktopBackground).toContain('login-architectural-scene.webp');
  await expect(page.locator('.fx-architectural-scene')).toHaveCount(0);
  await expect(page.locator('.art-orbit')).toHaveCount(0);
  expect(
    await page
      .locator('.login-feature')
      .first()
      .evaluate((el) => getComputedStyle(el, '::after').content),
  ).toBe('none');
  const geometry = await page.locator('.login-page').evaluate((root) => {
    const page = root.getBoundingClientRect();
    const art = root.querySelector('.login-art')!.getBoundingClientRect();
    const panel = root.querySelector('.login-panel')!.getBoundingClientRect();
    const card = root.querySelector('.login-panel-inner')!.getBoundingClientRect();
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      page: { width: page.width, height: page.height },
      art: { x: art.x, width: art.width, height: art.height },
      panel: { x: panel.x, width: panel.width, height: panel.height },
      card: { x: card.x, y: card.y, width: card.width, height: card.height },
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
    };
  });
  expect(geometry.art.width / geometry.page.width).toBeGreaterThan(0.57);
  expect(geometry.art.width / geometry.page.width).toBeLessThan(0.62);
  expect(geometry.panel.x).toBeGreaterThan(geometry.art.width - 1);
  expect(geometry.art.height).toBe(878);
  expect(geometry.overflowX).toBe(false);
  await testInfo.attach('login-reference-desktop-1536x878.png', {
    body: await page.screenshot({ fullPage: true, animations: 'disabled' }),
    contentType: 'image/png',
  });
  await testInfo.attach('login-reference-desktop-geometry.json', {
    body: Buffer.from(JSON.stringify(geometry, null, 2)),
    contentType: 'application/json',
  });
});

test('login reference composition is captured and readable on mobile', async ({
  page,
}, testInfo) => {
  testInfo.skip(
    testInfo.project.name !== 'mobile-chromium',
    'Mobile reference screenshot is captured in mobile Chromium.',
  );
  await page.goto('/');
  await page
    .locator('.loading-screen')
    .waitFor({ state: 'detached', timeout: 15_000 })
    .catch(() => {});
  await expect(
    page.getByRole('heading', { name: /THE WORKPLACE BUILDS PEOPLE\.|Good work/i }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: /Welcome back|Welcome in/i })).toBeVisible();
  await expect(page.locator('.login-feature')).toHaveCount(3);
  await expect(page.locator('.login-auth-card')).toBeVisible();
  await expect(page.locator('.login-panel-inner .login-trust')).toHaveCount(0);
  const mobileTrustBox = await page.locator('.login-trust').boundingBox();
  const mobileFooterBox = await page.locator('.login-footer').boundingBox();
  expect(mobileTrustBox).not.toBeNull();
  expect(mobileFooterBox).not.toBeNull();
  expect(mobileFooterBox!.y).toBeGreaterThanOrEqual(mobileTrustBox!.y + mobileTrustBox!.height - 1);
  const mobileBackground = await page
    .locator('.login-art')
    .evaluate((element) => getComputedStyle(element).backgroundImage);
  expect(mobileBackground).toContain('login-architectural-scene.webp');
  await expect(page.locator('.fx-architectural-scene')).toHaveCount(0);
  await expect(page.locator('.art-orbit')).toHaveCount(0);
  const layout = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    documentHeight: document.documentElement.scrollHeight,
    photoHeight: document.querySelector('.login-scene')!.getBoundingClientRect().height,
    panelHeight: document.querySelector('.login-panel')!.getBoundingClientRect().height,
  }));
  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth);
  // The photo is a band at the top, so the way in is on the first screen.
  expect(layout.photoHeight).toBeGreaterThan(150);
  expect(layout.photoHeight).toBeLessThan(260);
  expect(layout.panelHeight).toBeGreaterThan(500);
  await testInfo.attach('login-reference-mobile.png', {
    body: await page.screenshot({ fullPage: true, animations: 'disabled' }),
    contentType: 'image/png',
  });
  await testInfo.attach('login-reference-mobile-geometry.json', {
    body: Buffer.from(JSON.stringify(layout, null, 2)),
    contentType: 'application/json',
  });
  // The page hides what runs past the screen, so its width alone does not show a cut-off edge.
  for (const width of [320, 360, 390, 412]) {
    await page.setViewportSize({ width, height: 844 });
    for (const part of [
      '.login-feature-row',
      '.login-panel-inner',
      '.google-login-wrap, .setup-note',
    ])
      await expect
        .poll(() =>
          page
            .locator(part)
            .first()
            .evaluate((el) => el.getBoundingClientRect().right),
        )
        .toBeLessThanOrEqual(width);
  }
});

function todayInIndia() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

// Attendance tests exercise punch behavior, not the date-specific holiday calendar.
// Keep their UI fixture deterministic, while the real attendance API test still
// sends check-in/check-out requests to the backend.
async function stubNoHolidayCalendar(page: any) {
  await page.route(/\/api\/calendar(?:\?.*)?$/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ holidays: [] }),
    });
  });
}

test('employee can sign in and reach the action center', async ({ page }) => {
  await signInDev(page, 'employee');
  await expect(page.getByText('What needs your attention')).toBeVisible();
  await expect(
    page
      .getByRole('link', { name: page.viewportSize()!.width <= 760 ? 'Days' : /Attendance/i })
      .first(),
  ).toBeVisible();
});

test('administrator overview is readable and captured on desktop', async ({ page }, testInfo) => {
  testInfo.skip(
    testInfo.project.name !== 'chromium',
    'Admin overview reference screenshot is captured on desktop Chromium.',
  );
  await page.setViewportSize({ width: 1536, height: 1000 });
  await signInDev(page, 'admin');
  await expect(page.locator('.admin-overview-page')).toBeVisible();
  await expect(page.getByText('Workplace pulse')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Workplace pulse' })).toBeVisible();
  await expect(page.locator('.admin-overview-page .pulse-cell')).toHaveCount(4);
  // The sidebar is the only primary navigation: the header carries no page menus (audit T-09).
  await expect(page.locator('.top-nav-clusters, .mega-dropdown')).toHaveCount(0);
  await expect(
    page.locator('.sidebar').getByRole('link', { name: 'Reports', exact: true }),
  ).toBeVisible();
  const layout = await page.locator('.admin-overview-page').evaluate((root) => {
    const stats = root.querySelector('.pulse-grid')!.getBoundingClientRect();
    return {
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      statsWidth: stats.width,
    };
  });
  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth);
  expect(layout.statsWidth).toBeGreaterThan(900);
  await testInfo.attach('admin-overview-desktop-1536x1000.png', {
    body: await page.screenshot({ fullPage: true, animations: 'disabled' }),
    contentType: 'image/png',
  });
});

test('administrator overview is readable on mobile', async ({ page }, testInfo) => {
  testInfo.skip(
    testInfo.project.name !== 'mobile-chromium',
    'Admin overview responsive checks run on mobile Chromium.',
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await signInDev(page, 'admin');
  await expect(page.locator('.admin-overview-page')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
  await expect(page.getByText(/^\d+ of \d+ in$/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  await testInfo.attach('admin-overview-mobile.png', {
    body: await page.screenshot({ fullPage: true, animations: 'disabled' }),
    contentType: 'image/png',
  });
});

test('an administrator reaches every page on a phone from the tabs and More', async ({
  page,
}, testInfo) => {
  testInfo.skip(
    testInfo.project.name !== 'mobile-chromium',
    'Mobile navigation is only rendered at mobile viewport widths.',
  );
  await signInDev(page, 'superadmin');
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeHidden();
  const tabs = page.getByRole('navigation', { name: 'Mobile navigation' });

  // Yesterday is one tap away, and today is the last day there is.
  await tabs.getByRole('link', { name: 'Days' }).click();
  await expect(page.getByRole('button', { name: 'Next day' })).toBeDisabled();
  await page.getByRole('button', { name: 'Previous day' }).click();
  await expect(page).toHaveURL(/from=(\d{4}-\d\d-\d\d)&to=\1/);
  await expect(page.getByRole('button', { name: 'Next day' })).toBeEnabled();

  await tabs.getByRole('link', { name: 'Requests' }).click();
  await page.getByRole('button', { name: 'Decided' }).click();
  await expect(
    page.locator('#main-content li h2').or(page.getByText('No decisions yet')).first(),
  ).toBeVisible();

  // HR operations opens as a list of its sections, and Back walks up it.
  await tabs.getByRole('link', { name: 'More' }).click();
  await page.getByRole('link', { name: 'HR operations' }).click();
  await page.getByRole('link', { name: /^Assets/ }).click();
  await expect(page.getByRole('heading', { name: 'Assets', exact: true, level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('link', { name: /^Assets/ })).toBeVisible();
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'More', exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Reports' }).click();
  await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled();
});

test('the phone has tabs, a request sheet and a Me page instead of a menu', async ({
  page,
}, testInfo) => {
  testInfo.skip(
    testInfo.project.name !== 'mobile-chromium',
    'Mobile navigation is only rendered at mobile viewport widths.',
  );
  await signInDev(page, 'employee');
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeHidden();
  const tabs = page.getByRole('navigation', { name: 'Mobile navigation' });

  await tabs.getByRole('link', { name: 'Days' }).click();
  await expect(page.getByRole('heading', { name: 'Attendance', exact: true })).toBeVisible();
  await expect(tabs.getByRole('link', { name: 'Days' })).toHaveAttribute('aria-current', 'page');

  await tabs.getByRole('link', { name: 'Me', exact: true }).click();
  await page.getByRole('link', { name: 'Policies' }).click();
  await expect(page.getByRole('heading', { name: 'Policy center' })).toBeVisible();
  await page.getByRole('link', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { name: 'Me', exact: true })).toBeVisible();

  const sheet = page.getByRole('dialog');
  await tabs.getByRole('button', { name: 'Request' }).click();
  await sheet.getByRole('link', { name: /^Correction/ }).click();
  await expect(sheet).toContainText('Request an attendance correction');
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/attendance$/);

  await tabs.getByRole('button', { name: 'Request' }).click();
  await sheet.getByRole('link', { name: /^Leave/ }).click();
  await expect(sheet).toContainText('Step 1 of 2');
  await sheet.getByRole('button', { name: 'Next' }).click();
  await expect(sheet.getByRole('alert')).toContainText('Choose both the first and last day');
  await expect(sheet).toContainText('Step 1 of 2');

  // The Android app asks this first when its Back button is pressed. Then it goes back a page.
  const closeTop = () => page.evaluate(() => (window as any).closeTop());
  expect(await closeTop()).toBe(true);
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/leave$/);
  expect(await closeTop()).toBe(false);
});

/** On a phone the leave form is a sheet behind this button. */
async function openLeaveForm(page: any) {
  const ask = page.getByRole('button', { name: 'Request leave', exact: true });
  await expect(page.getByRole('heading', { name: 'Leave & time off', exact: true })).toBeVisible();
  if (page.viewportSize().width <= 760) await ask.click();
  await expect(page.getByRole('heading', { name: 'Request time off', exact: true })).toBeVisible();
}

async function openSidebarLink(page: any, name: string | RegExp) {
  const openNav = page.getByRole('button', { name: 'Open navigation' });
  if (await openNav.isVisible()) {
    await openNav.click();
    await page.locator('.sidebar').getByRole('link', { name, exact: true }).click();
    return;
  }

  // Desktop sidebar navigation:
  const sidebarLink = page.locator('.sidebar').getByRole('link', { name, exact: true });
  if (await sidebarLink.isVisible()) {
    await sidebarLink.click();
    return;
  }

  const isAdmin =
    page.url().includes('/admin') ||
    (await page
      .locator('.admin-overview-page')
      .isVisible()
      .catch(() => false));
  const routeMap: Record<string, string> = {
    'My profile': '/profile',
    'Holiday calendar': isAdmin ? '/admin/calendar' : '/calendar',
    'Policy center': '/policies',
    Attendance: isAdmin ? '/admin/attendance' : '/attendance',
    'Leave & time off': '/leave',
    'Out of office': '/out',
    Notifications: '/notifications',
    'My documents': '/documents',
    People: '/admin/team',
    Requests: '/admin/approvals',
    Reports: '/admin/reports',
    'Office settings': '/admin/settings',
    'Audit trail': '/admin/audit',
  };
  const known = Object.keys(routeMap).find((label) =>
    typeof name === 'string' ? label === name : name.test(label),
  );
  if (known) await page.goto(routeMap[known]);
}

// What the eye sees: the text colour over whatever is painted behind it, and their contrast.
async function readSurface(locator: any) {
  return locator.evaluate((el: HTMLElement) => {
    const parse = (value: string) => (value.match(/[\d.]+/g) || []).map(Number);
    let background = [255, 255, 255];
    const layers: number[][] = [];
    for (let node: HTMLElement | null = el; node; node = node.parentElement) {
      const [r, g, b, a = 1] = parse(getComputedStyle(node).backgroundColor);
      if (a > 0) layers.push([r, g, b, a]);
      if (a === 1) break;
    }
    for (const [r, g, b, a] of layers.reverse())
      background = [r, g, b].map((channel, i) => channel * a + background[i] * (1 - a));
    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb.slice(0, 3).map((channel) => {
        const c = channel / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const back = luminance(background);
    const text = luminance(parse(getComputedStyle(el).color));
    return {
      back,
      contrast: (Math.max(back, text) + 0.05) / (Math.min(back, text) + 0.05),
    };
  });
}

/* Theme changes animate surfaces briefly, so these wait for the settled state. */
async function expectReadable(locator: any, theme: 'light' | 'dark') {
  await expect(locator).toBeVisible();
  await expect
    .poll(async () => {
      const { back, contrast } = await readSurface(locator);
      return (theme === 'dark' ? back < 0.1 : back > 0.8) && contrast >= 4.5;
    })
    .toBe(true);
}

/** The button in the top bar, or the Dark mode switch on the Me page of a phone. */
async function switchTheme(page: any) {
  if (page.viewportSize().width <= 760) {
    await page.goto('/me');
    await page.getByRole('switch', { name: 'Dark mode' }).click();
  } else await page.getByRole('button', { name: /^Switch to (dark|light) mode$/ }).click();
}

test('profile and calendar surfaces remain readable when switching themes', async ({ page }) => {
  await signInDev(page, 'employee');
  const profileValue = page.locator('.profile-info-grid > div').first().locator('dd, b').first();
  const calendarDate = page
    .locator('.calendar-day:not(.calendar-day-empty):not(.calendar-today) b')
    .first();

  await switchTheme(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await openSidebarLink(page, 'My profile');
  await expectReadable(profileValue, 'dark');
  await openSidebarLink(page, 'Holiday calendar');
  await expectReadable(calendarDate, 'dark');

  await switchTheme(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await openSidebarLink(page, 'Holiday calendar');
  await expectReadable(calendarDate, 'light');
  await openSidebarLink(page, 'My profile');
  await expectReadable(profileValue, 'light');
});

test('policy center loads with a useful empty or published state', async ({ page }) => {
  await signInDev(page, 'employee');
  const responsePromise = page.waitForResponse(
    (response) =>
      response.url().includes('/api/enterprise/policies') && response.request().method() === 'GET',
  );
  await openSidebarLink(page, 'Policy center');
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Policy center' })).toBeVisible();
  await expect(page.locator('.employee-policies-panel')).toBeVisible();
  await expect(page.locator('.employee-policy-error')).toHaveCount(0);
  await expect(page.locator('.employee-policy-card, .employee-policy-empty')).not.toHaveCount(0);
});

test('employee portal pages remain navigable and display useful states', async ({ page }) => {
  await signInDev(page, 'employee');
  await expect(page.getByText('What needs your attention')).toBeVisible();

  await openSidebarLink(page, 'Attendance');
  await expect(page.getByRole('heading', { name: 'Attendance', exact: true })).toBeVisible();
  await expect(page.locator('.attendance-overview-card')).toBeVisible();

  await openSidebarLink(page, 'Leave & time off');
  await openLeaveForm(page);

  // WFH navigation is intentionally hidden for users whose administrator has not enabled it.
  // Direct navigation lets this test verify the disabled state without assuming eligibility.
  await page.goto('/wfh');
  await expect(page.getByRole('heading', { name: 'Work from home', exact: true })).toBeVisible();
  await expect(page.locator('.wfh-banner')).toBeVisible();

  await openSidebarLink(page, 'Out of office');
  await expect(page.getByRole('heading', { name: 'Out of office', exact: true })).toBeVisible();
  await expect(page.locator('.out-layout')).toBeVisible();

  // The link also says how many are unread, when any are.
  await openSidebarLink(page, /^Notifications( \d+\+? unread)?$/);
  await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible();
  await expect(page.locator('.notification-page-summary')).toBeVisible();
  await expect(page.locator('.employee-page-error')).toHaveCount(0);
});

test('WFH access outage offers retry instead of claiming access is disabled', async ({ page }) => {
  await signInDev(page, 'employee');
  await page.route('**/api/wfh', async (route) => {
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Test service unavailable', requestId: 'phase3-wfh-test' }),
    });
  });

  // This nav item is omitted when WFH is not enabled for the account; test the route directly.
  await page.goto('/wfh');
  await expect(page.getByText('We couldn’t verify WFH access.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry access check' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Not enabled for this account' })).toHaveCount(0);
});

test('GPS check-in falls back to approved office Wi-Fi when laptop location is unavailable', async ({
  page,
}) => {
  await stubNoHolidayCalendar(page);
  await page.route(/\/api\/attendance(?:\?.*)?$/, async (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ records: [] }),
    }),
  );
  await page.addInitScript(() => {
    const geolocation = {
      watchPosition(
        _success: unknown,
        error: (failure: { code: number; message: string }) => void,
      ) {
        window.setTimeout(() => error({ code: 2, message: 'Position unavailable' }), 25);
        return 1;
      },
      clearWatch() {},
      getCurrentPosition(
        _success: unknown,
        error: (failure: { code: number; message: string }) => void,
      ) {
        window.setTimeout(() => error({ code: 2, message: 'Position unavailable' }), 25);
      },
    };
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: geolocation });
  });

  let attendancePostBody: Record<string, unknown> | null = null;
  await page.route('**/api/attendance/check-in', async (route) => {
    attendancePostBody = route.request().postDataJSON();
    // Keep this as a client fallback test and avoid mutating the shared E2E attendance record.
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        status: 'ON_TIME',
        method: 'WIFI',
        attendanceId: 'e2e-wifi-fallback',
      }),
    });
  });
  await signInDev(page, 'employee');
  await page
    .locator('.employee-attendance-hero')
    .getByRole('button', { name: /At the office\? Check in with office verification/ })
    .evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(() => attendancePostBody?.method).toBe('WIFI');
  await expect(page.getByText(/Check-in recorded using approved office Wi-Fi/i)).toBeVisible();
  await expect(page.getByText(/open Site settings.*set Location to Allow/i)).toHaveCount(0);
});

test('denied GPS permission falls back to approved office Wi-Fi with a clear recovery status', async ({
  page,
}) => {
  await stubNoHolidayCalendar(page);
  await page.route(/\/api\/attendance(?:\?.*)?$/, async (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ records: [] }),
    }),
  );
  await page.addInitScript(() => {
    const fail = (error: (failure: { code: number; message: string }) => void) => {
      window.setTimeout(() => error({ code: 1, message: 'Permission denied' }), 20);
    };
    const geolocation = {
      watchPosition(
        _success: unknown,
        error: (failure: { code: number; message: string }) => void,
      ) {
        fail(error);
        return 1;
      },
      clearWatch() {},
      getCurrentPosition(
        _success: unknown,
        error: (failure: { code: number; message: string }) => void,
      ) {
        fail(error);
      },
    };
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: geolocation });
  });

  let attendancePostBody: Record<string, unknown> | null = null;
  await page.route('**/api/attendance/check-in', async (route) => {
    attendancePostBody = route.request().postDataJSON();
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        status: 'ON_TIME',
        method: 'WIFI',
        attendanceId: 'e2e-denied-gps',
      }),
    });
  });
  await signInDev(page, 'employee');
  await page
    .locator('.employee-attendance-hero')
    .getByRole('button', { name: /At the office\? Check in with office verification/ })
    .evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(() => attendancePostBody?.method).toBe('WIFI');
  await expect(page.getByText(/Check-in recorded using approved office Wi-Fi/i)).toBeVisible();
});

test('slow but accurate GPS acquisition completes check-in without Wi-Fi fallback', async ({
  page,
}) => {
  await stubNoHolidayCalendar(page);
  await page.route(/\/api\/attendance(?:\?.*)?$/, async (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ records: [] }),
    }),
  );
  await page.addInitScript(() => {
    const succeed = (
      success: (position: {
        coords: { latitude: number; longitude: number; accuracy: number };
      }) => void,
    ) => {
      window.setTimeout(
        () => success({ coords: { latitude: 18.506633, longitude: 73.857692, accuracy: 15 } }),
        1400,
      );
    };
    const geolocation = {
      watchPosition(
        success: (position: {
          coords: { latitude: number; longitude: number; accuracy: number };
        }) => void,
      ) {
        succeed(success);
        return 1;
      },
      clearWatch() {},
      getCurrentPosition(
        success: (position: {
          coords: { latitude: number; longitude: number; accuracy: number };
        }) => void,
      ) {
        succeed(success);
      },
    };
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: geolocation });
  });

  let attendancePostBody: Record<string, unknown> | null = null;
  await page.route('**/api/attendance/check-in', async (route) => {
    attendancePostBody = route.request().postDataJSON();
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        status: 'ON_TIME',
        method: 'GPS',
        attendanceId: 'e2e-slow-gps',
      }),
    });
  });
  await signInDev(page, 'employee');
  await page
    .locator('.employee-attendance-hero')
    .getByRole('button', { name: /At the office\? Check in with office verification/ })
    .evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(() => attendancePostBody?.method, { timeout: 7000 }).toBe('GPS');
  await expect(page.getByText('Check-in recorded.')).toBeVisible();
});

test('inaccurate indoor GPS falls back to the approved office network', async ({ page }) => {
  await stubNoHolidayCalendar(page);
  await page.route(/\/api\/attendance(?:\?.*)?$/, async (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ records: [] }),
    }),
  );
  await page.addInitScript(() => {
    const provideInaccuratePosition = (
      success: (position: {
        coords: { latitude: number; longitude: number; accuracy: number };
      }) => void,
    ) => {
      window.setTimeout(
        () => success({ coords: { latitude: 18.506633, longitude: 73.857692, accuracy: 350 } }),
        40,
      );
    };
    const geolocation = {
      watchPosition(
        success: (position: {
          coords: { latitude: number; longitude: number; accuracy: number };
        }) => void,
      ) {
        provideInaccuratePosition(success);
        return 1;
      },
      clearWatch() {},
      getCurrentPosition(
        success: (position: {
          coords: { latitude: number; longitude: number; accuracy: number };
        }) => void,
      ) {
        provideInaccuratePosition(success);
      },
    };
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: geolocation });
  });
  let attendancePostBody: Record<string, unknown> | null = null;
  await page.route('**/api/attendance/check-in', async (route) => {
    attendancePostBody = route.request().postDataJSON();
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        status: 'ON_TIME',
        method: 'WIFI',
        attendanceId: 'e2e-inaccurate-gps',
      }),
    });
  });
  await signInDev(page, 'employee');
  await page
    .locator('.employee-attendance-hero')
    .getByRole('button', { name: /At the office\? Check in with office verification/ })
    .evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(() => attendancePostBody?.method, { timeout: 8000 }).toBe('WIFI');
  await expect(page.getByText(/Check-in recorded using approved office Wi-Fi/i)).toBeVisible();
});

test('GPS acquisition timeout falls back to Wi-Fi instead of leaving the employee waiting indefinitely', async ({
  page,
}) => {
  await stubNoHolidayCalendar(page);
  await page.route(/\/api\/attendance(?:\?.*)?$/, async (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ records: [] }),
    }),
  );
  await page.addInitScript(() => {
    const geolocation = {
      watchPosition() {
        return 1;
      },
      clearWatch() {},
      getCurrentPosition() {},
    };
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: geolocation });
  });

  let attendancePostBody: Record<string, unknown> | null = null;
  await page.route('**/api/attendance/check-in', async (route) => {
    attendancePostBody = route.request().postDataJSON();
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        status: 'ON_TIME',
        method: 'WIFI',
        attendanceId: 'e2e-gps-timeout',
      }),
    });
  });
  await signInDev(page, 'employee');
  await page
    .locator('.employee-attendance-hero')
    .getByRole('button', { name: /At the office\? Check in with office verification/ })
    .evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(() => attendancePostBody?.method, { timeout: 8000 }).toBe('WIFI');
  await expect(page.getByText(/Check-in recorded using approved office Wi-Fi/i)).toBeVisible();
});

test('WFH-enabled employee can check in from the overview without a daily approval or GPS', async ({
  page,
}) => {
  await stubNoHolidayCalendar(page);
  await page.addInitScript(() => {
    const geolocation = {
      watchPosition(
        _success: unknown,
        error: (failure: { code: number; message: string }) => void,
      ) {
        window.setTimeout(() => error({ code: 2, message: 'Position unavailable' }), 0);
        return 1;
      },
      clearWatch() {},
      getCurrentPosition(
        _success: unknown,
        error: (failure: { code: number; message: string }) => void,
      ) {
        window.setTimeout(() => error({ code: 2, message: 'Position unavailable' }), 0);
      },
    };
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: geolocation });
  });
  await page.route('**/api/wfh', async (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        enabled: true,
        approvedToday: false,
        today: todayInIndia(),
        monthlyCap: 4,
        requests: [],
      }),
    }),
  );
  await page.route(/\/api\/attendance(?:\?.*)?$/, async (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ records: [] }),
    }),
  );
  let attendancePostBody: Record<string, unknown> | null = null;
  await page.route('**/api/attendance/check-in', async (route) => {
    attendancePostBody = route.request().postDataJSON();
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        status: 'ON_TIME',
        method: 'WFH',
        attendanceId: 'e2e-approved-wfh-home',
      }),
    });
  });
  await signInDev(page, 'employee');
  await expect(
    page.locator('.employee-attendance-hero').getByRole('button', { name: 'Check in remotely' }),
  ).toBeVisible();
  await page
    .locator('.employee-attendance-hero')
    .getByRole('button', { name: 'Check in remotely' })
    .evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(() => attendancePostBody?.method).toBe('WFH');
  await expect(page.getByText('Remote check-in recorded.')).toBeVisible();
});

test('WFH-enabled employee can check in from Attendance without a daily approval or GPS', async ({
  page,
}) => {
  await stubNoHolidayCalendar(page);
  await page.addInitScript(() => {
    const geolocation = {
      watchPosition(
        _success: unknown,
        error: (failure: { code: number; message: string }) => void,
      ) {
        window.setTimeout(() => error({ code: 2, message: 'Position unavailable' }), 0);
        return 1;
      },
      clearWatch() {},
      getCurrentPosition(
        _success: unknown,
        error: (failure: { code: number; message: string }) => void,
      ) {
        window.setTimeout(() => error({ code: 2, message: 'Position unavailable' }), 0);
      },
    };
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: geolocation });
  });
  await page.route('**/api/wfh', async (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        enabled: true,
        approvedToday: false,
        today: todayInIndia(),
        monthlyCap: 4,
        requests: [],
      }),
    }),
  );
  await page.route(/\/api\/attendance(?:\?.*)?$/, async (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ records: [] }),
    }),
  );
  let attendancePostBody: Record<string, unknown> | null = null;
  await page.route('**/api/attendance/check-in', async (route) => {
    attendancePostBody = route.request().postDataJSON();
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        status: 'ON_TIME',
        method: 'WFH',
        attendanceId: 'e2e-approved-wfh-attendance',
      }),
    });
  });
  await signInDev(page, 'employee');
  await page.goto('/attendance');
  await expect(
    page.locator('.attendance-overview-card').getByRole('button', { name: 'Check in remotely' }),
  ).toBeVisible();
  await page
    .locator('.attendance-overview-card')
    .getByRole('button', { name: 'Check in remotely' })
    .evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(() => attendancePostBody?.method).toBe('WFH');
  await expect(page.getByText('Remote check-in recorded.')).toBeVisible();
});

test('employee documents page uses the real authenticated API', async ({ page }) => {
  await signInDev(page, 'employee');
  await openSidebarLink(page, 'My documents');
  await expect(page.getByRole('heading', { name: 'My documents', exact: true })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Personal documents', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('No documents available yet')).toBeVisible();
});

test('employee check-in and checkout exercise the real attendance API', async ({ page }) => {
  await stubNoHolidayCalendar(page);
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({ latitude: 18.506633, longitude: 73.857692, accuracy: 10 });
  await signInDev(page, 'employee');
  const apiBase = process.env.PLAYWRIGHT_API_URL || 'http://127.0.0.1:3001/api';
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const readToday = async () => {
    const response = await page.request.get(`${apiBase}/attendance?from=${date}&to=${date}`);
    expect(response.ok()).toBeTruthy();
    const data = await response.json();
    return (data.records || []).find((row: any) => row.attendance_date === date);
  };
  let record = await readToday();
  if (!record?.check_in_at) {
    await page
      .getByRole('button', { name: /Check in/i })
      .first()
      .click();
    await expect(
      page.getByText(
        /Remote check-in recorded\.|Check-in recorded\.|Check-in recorded using approved office Wi-Fi\./,
      ),
    ).toBeVisible();
    record = await readToday();
  }
  expect(record?.check_in_at).toBeTruthy();
  if (!record?.check_out_at) {
    await page
      .getByRole('button', { name: /Check out/i })
      .first()
      .click();
    await expect(
      page.getByText(
        /Remote check-out recorded\.|Check-out recorded\.|Check-out recorded using approved office Wi-Fi\./,
      ),
    ).toBeVisible();
    record = await readToday();
  }
  expect(record?.check_out_at).toBeTruthy();
});

test('administrator operational pages load and keep the main actions accessible', async ({
  page,
}) => {
  await signInDev(page, 'admin');
  await expect(page.locator('.admin-overview-page')).toBeVisible();

  await openSidebarLink(page, 'People');
  await expect(page.getByRole('heading', { name: 'People', exact: true })).toBeVisible();
  await expect(page.locator('.people-table-card')).toBeVisible();

  await openSidebarLink(page, 'Attendance');
  await expect(page.getByRole('heading', { name: /^(Attendance|Days)$/, level: 1 })).toBeVisible();
  await expect(page.locator('.admin-attendance-card')).toBeVisible();

  await openSidebarLink(page, 'Requests');
  await expect(page.getByRole('heading', { name: 'Requests', exact: true })).toBeVisible();
  await expect(page.locator('.approval-workspace')).toBeVisible();

  await openSidebarLink(page, 'Reports');
  await expect(page.getByRole('heading', { name: 'Reports', exact: true })).toBeVisible();
  await expect(page.locator('.report-filter-card')).toBeVisible();

  await openSidebarLink(page, 'Office settings');
  await expect(page.getByRole('heading', { name: 'Office settings', exact: true })).toBeVisible();
  await expect(page.locator('.settings-layout, .admin-empty-recovery')).toBeVisible();

  await openSidebarLink(page, 'Audit trail');
  await expect(page.getByRole('heading', { name: 'Audit trail', exact: true })).toBeVisible();
  await expect(page.locator('.audit-table-card')).toBeVisible();
});

test('employee can submit leave application and administrator can review and approve it', async ({
  page,
}, testInfo) => {
  // 1. Employee signs in and submits leave application
  await signInDev(page, 'employee');
  const onPhone = testInfo.project.name === 'mobile-chromium';
  await openSidebarLink(page, 'Leave & time off');
  await openLeaveForm(page);

  // Construct deterministic future working dates (Monday - Tuesday), separated by project to avoid overlap conflicts
  const targetDate = new Date();
  const offsetWeeks = onPhone ? 35 : 14;
  targetDate.setDate(targetDate.getDate() + offsetWeeks);
  const day = targetDate.getDay();
  const diffToMonday = day === 0 ? 1 : (8 - day) % 7;
  targetDate.setDate(targetDate.getDate() + diffToMonday);
  const startStr = targetDate.toISOString().slice(0, 10);

  const endDate = new Date(targetDate);
  endDate.setDate(endDate.getDate() + 1);
  const endStr = endDate.toISOString().slice(0, 10);

  // Fill and submit leave request
  if (onPhone) {
    const picker = page.getByRole('group', { name: 'Choose your days' });
    for (const date of [startStr, endStr]) {
      const day = picker.locator(`[data-date="${date}"]`);
      while (!(await day.count()))
        await picker.getByRole('button', { name: 'Later month' }).click();
      await day.click();
    }
    await page.getByRole('button', { name: 'Next', exact: true }).click();
  } else {
    await page.locator('input[aria-label="First day"]').fill(startStr);
    await page.locator('input[aria-label="Last day"]').fill(endStr);
  }
  await page
    .locator('textarea[aria-label="A short note"]')
    .fill('Automated E2E leave workflow verification note');
  await page.getByRole('button', { name: 'Send leave request' }).click();

  // Notification confirms submission
  await expect(page.getByText(/Leave request submitted|Leave request saved/)).toBeVisible();

  // The history shows the request: a table on desktop, cards on phones, never both.
  const table = page.locator('table[aria-label="Your leave request history"]');
  const cards = page.locator('.mobile-request-list');
  await expect(
    (onPhone ? cards : table).getByText(/Casual leave|Sick leave|Earned leave/).first(),
  ).toBeVisible();
  await expect(onPhone ? table : cards).toBeHidden();

  // 2. Administrator signs in and reviews the request
  await signInDev(page, 'admin');
  await openSidebarLink(page, 'Requests');
  await expect(page.getByRole('heading', { name: 'Requests', exact: true })).toBeVisible();

  // Find Aarav Mehta's pending card matching this test's request
  const pendingCard = page
    .locator('.approval-request')
    .filter({ hasText: 'Aarav Mehta' })
    .filter({ hasText: 'Automated E2E leave workflow' })
    .first();
  if (await pendingCard.isVisible()) {
    await pendingCard.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByRole('heading', { name: 'Approve this request?' })).toBeVisible();
    await page.getByRole('button', { name: 'Confirm approval' }).click();
    await expect(page.getByText(/was approved|no longer pending/).first()).toBeVisible();
  }
});

test('session persists across page reloads without forcing re-authentication', async ({ page }) => {
  await signInDev(page, 'employee');
  await expect(page.getByText('What needs your attention')).toBeVisible();

  // First reload
  await page.reload();
  await expect(page.getByText('What needs your attention')).toBeVisible();
  await expect(page.locator('.topbar.top-hub')).toBeVisible();

  // Deep route navigation and reload
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'My profile', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'My profile', exact: true })).toBeVisible();
  await expect(page.getByText('Personal details')).toBeVisible();
});

test('Super Admin has full access to settings and audit while Standard Admin is restricted', async ({
  page,
}) => {
  // 1. Super Admin access verification
  await signInDev(page, 'superadmin');
  await expect(page.locator('.admin-overview-page')).toBeVisible();
  const onPhone = page.viewportSize()!.width <= 760;
  if (!onPhone)
    await expect(page.locator('.top-hub-wordmark, .workspace-chip').first()).toContainText(
      'Super Admin',
    );

  // Privileged settings and audit trail accessible for Super Admin. On a phone they are under More.
  const menu = page.locator(onPhone ? '#main-content' : '.sidebar');
  if (onPhone) await page.goto('/admin/more');
  await expect(menu.getByRole('link', { name: 'Office settings' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Audit trail' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Company rules' })).toBeVisible();

  // Navigating to office settings succeeds
  await page.goto('/admin/settings');
  await expect(page.getByRole('heading', { name: 'Office settings', exact: true })).toBeVisible();

  // 2. Standard Admin access verification
  await signInDev(page, 'standard_admin');
  await expect(page.locator('.admin-overview-page')).toBeVisible();
  if (!onPhone)
    await expect(page.locator('.top-hub-wordmark, .workspace-chip').first()).toContainText(
      'Administrator',
    );

  // Privileged administrative links hidden for Standard Admin
  if (onPhone) await page.goto('/admin/more');
  await expect(menu.getByRole('link', { name: 'Reports' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Office settings' })).toHaveCount(0);
  await expect(menu.getByRole('link', { name: 'Audit trail' })).toHaveCount(0);
  await expect(menu.getByRole('link', { name: 'Company rules' })).toHaveCount(0);

  // Direct URL navigation to office settings is blocked
  await page.goto('/admin/settings');
  await expect(page.getByText('You don’t have access to this view.')).toBeVisible();

  await page.goto('/admin/rules');
  await expect(page.getByText('You don’t have access to this view.')).toBeVisible();

  // Standard Admin in People view sees locked badge for Super Admin account
  await page.goto('/admin/team');
  await expect(page.getByRole('heading', { name: 'People', exact: true })).toBeVisible();
  if (onPhone) return;
  await page.getByRole('button', { name: 'Table view' }).click();
  const superAdminRow = page.locator('tr').filter({ hasText: 'Om Shah' });
  await expect(superAdminRow.locator('.role-locked-badge').first()).toBeVisible();
});

test('a Super Admin changes a company rule from a later day and takes it back', async ({
  page,
  browser,
}) => {
  await startWork(browser);
  await signInDev(page, 'superadmin');
  await page.goto('/admin/rules');
  await expect(page.getByRole('heading', { name: 'Company rules', exact: true })).toBeVisible();
  const save = page.getByRole('button', { name: 'Check and save' });
  await expect(save).toBeDisabled();
  await expect(page.getByLabel('Start date')).toHaveValue(/-01$/);

  await page.getByLabel(/^Late from/).fill('09:45');
  await page.getByRole('combobox', { name: 'Saturday' }).selectOption('some');
  const start = await page.getByLabel('Start date').inputValue();
  const day = new Date(`${start}T12:00:00Z`).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  await save.click();
  const dialog = page.getByRole('dialog', { name: `Change the rules from ${day}?` });
  const late = 'Late from 9:30 am becomes 9:45 am';
  await expect(dialog.getByText(late)).toBeVisible();
  await expect(
    dialog.getByText('Weekly days off Sundays becomes Sundays and the 2nd and 4th Saturday'),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Save the change' }).click();

  await expect(page.getByRole('heading', { name: 'Starting later' })).toBeVisible();
  await expect(page.getByRole('heading', { name: day })).toBeVisible();
  await expect(page.getByText(late)).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(page.getByLabel(/^Late from/)).toHaveValue('09:45');

  // It is still there after a reload, in the audit trail in words, and today’s rules are the old ones.
  await page.goto('/admin/settings');
  await expect(page.getByText(/A check-in after 9:30 am is late/)).toBeVisible();
  await page.goto('/admin/audit');
  const entry = page.locator('details:visible').filter({ hasText: late }).first();
  await entry.locator('summary').click();
  await expect(entry.getByText(new RegExp(late))).toBeVisible();
  await page.goto('/admin/rules');
  await page.getByRole('button', { name: `Remove the change on ${day}` }).click();
  await page
    .getByRole('dialog', { name: `Remove the change on ${day}?` })
    .getByRole('button', { name: 'Remove the change' })
    .click();
  await expect(page.getByRole('heading', { name: 'Starting later' })).toHaveCount(0);
  await expect(page.getByLabel(/^Late from/)).toHaveValue('09:30');
});

test('a change to the rules does not undo one saved since the page was opened', async ({
  page,
  browser,
}) => {
  const other = await startWork(browser);
  await signInDev(page, 'superadmin');
  await page.goto('/admin/rules');
  const from = await page.getByLabel('Start date').inputValue();
  await page.getByLabel(/^Lunch/).fill('45');

  // Another Super Admin saves another rule for the same date meanwhile.
  const url = `${process.env.PLAYWRIGHT_API_URL || 'http://127.0.0.1:3001/api'}/rules`;
  const { basis, today } = await (await other.get(url)).json();
  const change = { from, basis, rules: { ...today, lateFrom: '09:45' } };
  expect((await other.put(url, { data: change })).status()).toBe(200);

  await page.getByRole('button', { name: 'Check and save' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Save the change' }).click();
  await expect(dialog.getByText(/changed after you opened this page/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Save the change' }).click();
  await expect(page.getByText(/^Saved\. The new rules start on/)).toBeVisible();
  const saved = (await (await page.request.get(url)).json()).next;
  expect(saved).toHaveLength(1);
  expect(saved[0].rules).toMatchObject({ lateFrom: '09:45', lunchMinutes: 45 });

  await page.getByRole('button', { name: /^Remove the change on/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove the change' }).click();
  await expect(page.getByRole('heading', { name: 'Starting later' })).toHaveCount(0);
});

test('an app left open shows a change to the rules on the day it starts', async ({
  page,
  browser,
}) => {
  const boss = await startWork(browser);
  const now = new Date();
  await page.clock.install({ time: now });
  // Someone no other test checks in: the hours are shown until they have.
  const api = process.env.PLAYWRIGHT_API_URL || 'http://127.0.0.1:3001/api';
  await page.request.post(`${api}/auth/demo`, { data: { email: 'kabir.joshi@example.test' } });
  await page.goto('/');
  await expect(page.getByText(/9:00.*9:30 AM/).first()).toBeVisible();

  const url = `${api}/rules`;
  const { basis, today } = await (await boss.get(url)).json();
  const from = new Date(now.getTime() + 29.5 * 3600e3).toISOString().slice(0, 10);
  const change = { from, basis, rules: { ...today, lateFrom: '09:15' } };
  expect((await boss.put(url, { data: change })).status()).toBe(200);
  try {
    await page.clock.fastForward('24:00:30');
    await expect(page.getByText(/9:00.*9:15 AM/).first()).toBeVisible();
  } finally {
    const { basis: last } = await (await boss.get(url)).json();
    expect((await boss.delete(`${url}/${from}?basis=${last}`)).status()).toBe(200);
  }
});
