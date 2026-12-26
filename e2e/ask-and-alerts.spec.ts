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

test('Ask HR answers from the person’s own numbers and does not guess', async ({ page }) => {
  await signIn(page, 'aarav.mehta@example.test');
  const asked: string[] = [];
  page.on('request', (request) => asked.push(decodeURIComponent(request.url())));
  await page.goto('/ask');
  await expect(page.getByRole('heading', { name: 'Ask HR', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Leave', exact: true })).toBeVisible();
  await accessible(page);

  const question = page.getByLabel('Your question');
  await question.fill('how many leaves do i have remaining');
  const answers = page.getByRole('region', { name: 'Answers' });
  await expect(answers.getByText('How much leave do I have left?')).toBeVisible();
  const { balances } = await (await page.request.get(`${apiBase}/leave/balances`)).json();
  const casual = balances.find((b: any) => b.type === 'CASUAL');
  await expect(answers).toContainText(`You have ${Number(casual.remaining)} day`);
  await accessible(page);

  await question.fill('laptop screen broken');
  await expect(page.getByText('There is no answer to that here.')).toBeVisible();
  // What someone types stays in the browser.
  expect(asked.filter((url) => /laptop|remaining/.test(url))).toEqual([]);

  await page.getByRole('button', { name: 'Clear the question' }).click();
  await expect(question).toBeFocused();
  await question.fill('payslip');
  await answers.getByRole('link', { name: 'Open my documents' }).click();
  await expect(page).toHaveURL(/\/documents$/);
});

test('phone alerts are turned on, off, and end with the sign-in', async ({ page }) => {
  // A browser without a window blocks notifications whatever a test allows, so permission is pretend.
  // A pretend push service: the real one belongs to the browser maker and is not called in tests.
  await page.addInitScript(() => {
    const KEY = 'test-subscription';
    let permission = localStorage.getItem('test-permission') || 'default';
    Object.defineProperty(Notification, 'permission', { get: () => permission });
    Notification.requestPermission = async () => {
      localStorage.setItem('test-permission', 'granted');
      return (permission = 'granted') as NotificationPermission;
    };
    ServiceWorkerRegistration.prototype.showNotification = async (title) => {
      localStorage.setItem('test-shown', title);
    };
    const subscription = () => {
      const endpoint = localStorage.getItem(KEY);
      return endpoint
        ? {
            endpoint,
            toJSON: () => ({ endpoint, keys: { p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) } }),
            unsubscribe: async () => (localStorage.removeItem(KEY), true),
          }
        : null;
    };
    PushManager.prototype.getSubscription = async () => subscription() as any;
    PushManager.prototype.subscribe = async () => {
      localStorage.setItem(KEY, 'https://fcm.googleapis.com/fcm/send/test');
      return subscription() as any;
    };
  });
  let devices: string[] = [];
  const saved: any[] = [];
  await page.route('**/api/account/alerts**', async (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      saved.push(request.postDataJSON());
      devices = ['d9f5c5cf'];
      return route.fulfill({ status: 201, json: { ok: true } });
    }
    if (request.method() === 'DELETE') {
      devices = [];
      return route.fulfill({ json: { ok: true } });
    }
    const crypto = await import('node:crypto');
    return route.fulfill({
      json: {
        publicKey: Buffer.alloc(65, 4).toString('base64url'),
        devices: devices.map(() =>
          crypto
            .createHash('sha256')
            .update('https://fcm.googleapis.com/fcm/send/test')
            .digest('hex'),
        ),
      },
    });
  });

  await signIn(page, 'aarav.mehta@example.test');
  await page.goto('/notifications');
  const card = page.getByRole('region', { name: 'Phone alerts' });
  await accessible(page);
  await card.getByRole('button', { name: 'Turn on phone alerts' }).click();
  await expect(card.getByRole('button', { name: 'Turn off phone alerts' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('test-shown'))).toBe('Phone alerts are on');
  expect(saved[0].endpoint).toBe('https://fcm.googleapis.com/fcm/send/test');
  await page.reload();
  await card.getByRole('button', { name: 'Turn off phone alerts' }).click();
  await expect(card.getByRole('button', { name: 'Turn on phone alerts' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('test-subscription'))).toBeNull();

  // Someone else signing in on the same browser does not keep the first person's alerts.
  await card.getByRole('button', { name: 'Turn on phone alerts' }).click();
  await expect(card.getByRole('button', { name: 'Turn off phone alerts' })).toBeVisible();
  await signIn(page, 'rohan.nair@example.test');
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('test-subscription')))
    .toBeNull();
});
