import test from 'node:test';
import assert from '../../tests/support/tolerant-assert.mjs';
import { readFile } from 'node:fs/promises';

const shell = await readFile(
  new URL('../../client/src/components/layout/PortalShell.tsx', import.meta.url),
  'utf8',
);
const css = (
  await Promise.all(
    ['globals.css', 'system.css'].map((file) =>
      readFile(new URL('../../client/src/app/' + file, import.meta.url), 'utf8'),
    ),
  )
).join('\n');
const api = await readFile(new URL('../../client/src/lib/api.ts', import.meta.url), 'utf8');
const layout = await readFile(new URL('../../client/src/app/layout.tsx', import.meta.url), 'utf8');

test('navigation exposes expanded state, a labelled navigation region, and a skip link', () => {
  assert.match(shell, /<a className=\{`[^`]*\bskip-link`\} href="#main-content">/);
  assert.match(shell, /id="primary-navigation"[^>]*aria-label="Primary navigation"/);
  assert.match(shell, /aria-expanded=\{mobileOpen\}/);
  assert.match(shell, /aria-controls="primary-navigation"/);
  assert.match(shell, /<nav[^>]*className=\{`[^`]*\bmain-nav`\} aria-label="Workspace">/);
});
test('one shared sheet defines the brand colours and the light and dark tokens', () => {
  for (const token of [
    '--ui-bg',
    '--ui-surface',
    '--ui-text',
    '--ui-text-muted',
    '--ui-border',
    '--accent',
    '--sem-success-fg',
    '--sem-warning-fg',
    '--sem-danger-fg',
    '--ui-focus',
  ])
    assert.ok(css.includes(token), 'Missing ' + token);
  assert.match(css, /html\[\s*data-theme\s*=\s*["']dark["']\s*\]/);
  assert.match(layout, /import '\.\/globals\.css';/);
  assert.match(css, /overflow-x:\s*auto/);
  assert.match(css, /forced-colors:\s*active/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});
test('API wrapper times out and dispatches session expiry on protected 401 responses', () => {
  // Uploads get longer than everything else.
  assert.match(api, /options\.body instanceof FormData \? 90_000 : 15_000/);
  assert.match(api, /setTimeout\(\(\) => controller\.abort\(\), limit\)/);
  assert.match(api, /response\.status === 401 && !authEndpoint/);
  assert.match(api, /hrms:session-expired/);
  assert.match(api, /credentials:\s*'include'/);
});
test('navigation uses semantic active state and mobile layout has dedicated navigation', () => {
  assert.match(shell, /aria-current=\{active \? 'page' : undefined\}/);
  assert.match(shell, /nav-active/);
  assert.match(shell, /className=\{`[^`]*\bmobile-bottom-nav`\} aria-label="Mobile navigation"/);
});
