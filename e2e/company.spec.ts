import { expect, test } from '@playwright/test';

// Run with the web app started for another company (its COMPANY_* settings and its logos in client/public/brands),
// and the same COMPANY_KEY and COMPANY_NAME set here. Without them the first test is skipped.
const name = process.env.COMPANY_NAME;
const another = Boolean(process.env.COMPANY_KEY && process.env.COMPANY_KEY !== 'falchion');

for (const path of ['/login', '/', '/admin'])
  test(`another company signs in on a page of its own at ${path}`, async ({ page, request }) => {
    test.skip(!another, 'The web app runs as Falchion Xeniaa');
    await page.goto(path);
    await expect(page.getByRole('heading', { name: `Sign in to ${name}` })).toBeVisible();
    await expect(page.getByRole('img', { name })).toBeVisible();
    await expect(page.locator('.google-login-wrap, .setup-note')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /Keep me signed in/ })).toBeChecked();
    await expect(page).toHaveTitle(`${name} · People Portal`);
    const source = (await (await request.get(path)).text()) + (await page.content());
    expect(source.replace(/<script[\s\S]*?<\/script>/g, '')).not.toMatch(/falchion|xeniaa|pune/i);
    const manifest = await (await request.get('/manifest.webmanifest')).text();
    expect(manifest).toContain(name);
    expect(manifest).not.toMatch(/falchion/i);
  });

test('Falchion Xeniaa keeps its own sign-in screen', async ({ page }) => {
  test.skip(another, 'The web app runs as another company');
  await page.goto('/');
  await expect(page.locator('.login-scene')).toHaveCount(1);
  await expect(page.locator('.login-lede')).toContainText('Falchion Xeniaa HRMS');
});
