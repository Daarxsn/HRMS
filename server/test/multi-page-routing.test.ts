import test from 'node:test';
import assert from '../../tests/support/tolerant-assert.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.NODE_ENV = 'test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '../../client/dist');
const distIndex = path.join(distDir, 'index.html');
const createdFixture = !fs.existsSync(distIndex);
if (createdFixture) {
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(
    distIndex,
    '<!doctype html><html><head><title>Falchion Xeniaa HRMS</title></head><body><div id="root"></div></body></html>',
  );
}

const { default: app } = await import('../src/index.mts');
const { pool } = await import('../src/db.mts');
const readClientTree = (dir: string): string =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .reduce((acc: string, e: { name: string; isDirectory(): boolean }) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) return acc + readClientTree(p);
      return e.name.endsWith('.tsx') || e.name.endsWith('.ts')
        ? acc + '\n' + fs.readFileSync(p, 'utf8')
        : acc;
    }, '');
const appTsx = readClientTree(path.resolve(__dirname, '../../client/src'));
const clientPkg = fs.readFileSync(path.resolve(__dirname, '../../client/package.json'), 'utf8');
const vercelJson = fs.readFileSync(path.resolve(__dirname, '../../vercel.json'), 'utf8');

test('Multi-page fallback: non-API deep links stream index.html with no-cache headers', async () => {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    for (const route of [
      '/attendance',
      '/leave',
      '/admin',
      '/admin/attendance',
      '/profile',
      '/notifications',
    ]) {
      const res = await fetch(`${baseUrl}${route}`);
      assert.equal(res.status, 200, `Expected 200 for deep route ${route}, got ${res.status}`);
      const text = await res.text();
      assert.match(text, /<!doctype html>/i);
      assert.match(text, /id="root"/);
      assert.match(res.headers.get('cache-control') || '', /no-cache/);
    }
  } finally {
    server.close();
  }
});

test('API 404 guard: unhandled /api/* routes fail closed with structured JSON', async () => {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    for (const method of ['GET', 'POST']) {
      const res = await fetch(`${baseUrl}/api/nonexistent-sub-route`, { method });
      assert.equal(res.status, 404);
      const json = (await res.json()) as { error: string; requestId?: string };
      assert.equal(json.error, 'That API route was not found.');
      assert.ok(json.requestId);
    }
  } finally {
    server.close();
  }
});

test('Frontend route persistence and 404 page architecture contracts', () => {
  assert.match(appTsx, /function NotFoundView/);
  assert.match(appTsx, /We couldn’t find that page/);
  assert.match(appTsx, /function PageSkeletonLoader/);
  assert.match(appTsx, /<Suspense fallback=\{<PageSkeletonLoader/);
  assert.match(appTsx, /function getSafeReturnUrl/);
  assert.match(appTsx, /fx_hrms_return_url/);
  assert.match(clientPkg, /"build":\s*"next build"/);
  assert.match(vercelJson, /"service":\s*"frontend"/);
  assert.match(vercelJson, /"framework":\s*"nextjs"/);
});

test('Next.js multi-page App Router architecture and route contracts', () => {
  const nextConfig = fs.readFileSync(
    path.resolve(__dirname, '../../client/next.config.mjs'),
    'utf8',
  );
  assert.match(nextConfig, /reactStrictMode:\s*true/);
  assert.match(nextConfig, /destination:\s*process\.env\.NODE_ENV === 'development'/);

  const appDir = path.resolve(__dirname, '../../client/src/app');
  const requiredNextPages = [
    'layout.tsx',
    'providers.tsx',
    'globals.css',
    'not-found.tsx',
    '(auth)/login/page.tsx',
    '(portal)/layout.tsx',
    '(portal)/page.tsx',
    '(portal)/attendance/page.tsx',
    '(portal)/leave/page.tsx',
    '(portal)/me/page.tsx',
    '(admin)/admin/more/page.tsx',
    '(portal)/wfh/page.tsx',
    '(portal)/out/page.tsx',
    '(portal)/calendar/page.tsx',
    '(portal)/profile/page.tsx',
    '(portal)/notifications/page.tsx',
    '(portal)/documents/page.tsx',
    '(portal)/policies/page.tsx',
    '(portal)/ask/page.tsx',
    '(portal)/grievance/page.tsx',
    '(admin)/layout.tsx',
    '(admin)/admin/page.tsx',
    '(admin)/admin/attendance/page.tsx',
    '(admin)/admin/approvals/page.tsx',
    '(admin)/admin/reports/page.tsx',
    '(admin)/admin/month-end/page.tsx',
    '(admin)/admin/settings/page.tsx',
    '(admin)/admin/rules/page.tsx',
    '(admin)/admin/hr/[[...subTab]]/page.tsx',
    '(admin)/admin/audit/page.tsx',
    '(admin)/admin/team/page.tsx',
    '(admin)/admin/team/[id]/page.tsx',
    '(admin)/admin/calendar/page.tsx',
  ];

  for (const pageRel of requiredNextPages) {
    const fullPath = path.join(appDir, pageRel);
    assert.ok(fs.existsSync(fullPath), `Missing Next.js multi-page route: ${pageRel}`);
  }
});

test.after(async () => {
  await pool.end();
});
