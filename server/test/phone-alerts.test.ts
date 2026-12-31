import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { generateVAPIDKeys } from 'web-push';
import { alertFor, deviceId, isPushEndpoint, pushKeys } from '../src/phone-alerts.mts';
import { shiftEndMinutes } from '../src/reminders.mts';
import { bearerMatches } from '../src/internal-auth.mts';
import { STANDARD_RULES } from '../src/rules.mts';

test('an alert is worded from a fixed list and opens the right page', () => {
  assert.deepEqual(alertFor('REQUEST', { type: 'leave', id: 'abc' }), {
    title: 'A leave request needs your decision',
    body: 'Open HRMS to see it.',
    url: '/admin/approvals?type=leave&id=abc',
  });
  assert.equal(
    alertFor('APPROVAL', { type: 'wfh', id: 'x', decision: 'REJECTED' }).title,
    'Your work from home request was declined',
  );
  assert.equal(alertFor('APPROVAL', { type: 'leave', decision: 'APPROVED' }).url, '/leave');
  assert.equal(alertFor('REQUEST', { type: 'encashment', id: 'x' }).url, '/admin/hr/encashments');
  assert.equal(alertFor('UPDATE', { type: 'payslip', month: '2026-12' }).url, '/documents');
  assert.equal(alertFor('UPDATE', { type: 'checkout' }).url, '/attendance');
  assert.equal(alertFor('ANNOUNCEMENT', null).title, 'There is a new announcement');
});

test('anything sensitive or unknown stays general on a locked phone', () => {
  for (const [kind, entity] of [
    ['UPDATE', { type: 'separation', id: 'x' }],
    ['UPDATE', { type: 'role_changed', newRole: 'ADMIN' }],
    ['APPROVAL', { type: 'encashment', id: 'x' }],
    ['UPDATE', { type: 'something_new', name: 'Priya', reason: 'Private' }],
    ['UPDATE', null],
    ['APPROVAL', { type: 'leave', decision: 'Because of the operation' }],
  ] as const)
    assert.deepEqual(alertFor(kind, entity), {
      title: 'You have a new notification',
      body: 'Open HRMS to see it.',
      url: '/notifications',
    });
  // An id cannot add anything to the address.
  assert.equal(
    alertFor('REQUEST', { type: 'leave', id: 'a&decision=APPROVED' }).url,
    '/admin/approvals?type=leave&id=a%26decision%3DAPPROVED',
  );
});

test('alerts go only to the browsers’ own services', () => {
  for (const good of [
    'https://fcm.googleapis.com/fcm/send/abc:123',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/QABC',
    'https://wns2-pn1p.notify.windows.com/w/?token=abc',
  ])
    assert.equal(isPushEndpoint(good), true, good);
  for (const bad of [
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com:8443/x',
    'https://fcm.googleapis.com.evil.example/x',
    'https://evil.example/fcm.googleapis.com',
    'https://user:pass@fcm.googleapis.com/x',
    'https://127.0.0.1/x',
    'https://169.254.169.254/latest',
    'https://a.b.notify.windows.com.evil.example/x',
    'nonsense',
    '',
  ])
    assert.equal(isPushEndpoint(bad), false, bad);
  assert.match(deviceId('https://web.push.apple.com/QABC'), /^[a-f0-9]{64}$/);
});

test('alerts are off unless both keys are there and belong together', () => {
  const one = generateVAPIDKeys();
  const two = generateVAPIDKeys();
  const env = (publicKey?: string, privateKey?: string, origin = 'https://hr.example') =>
    ({ PUSH_PUBLIC_KEY: publicKey, PUSH_PRIVATE_KEY: privateKey, APP_ORIGIN: origin }) as any;
  assert.deepEqual(pushKeys(env(one.publicKey, one.privateKey)), {
    subject: 'https://hr.example',
    ...one,
  });
  assert.equal(pushKeys(env()), null);
  assert.equal(pushKeys(env(one.publicKey)), null);
  assert.equal(pushKeys(env(one.publicKey, two.privateKey)), null);
  assert.equal(pushKeys(env('abc', 'def')), null);
  assert.match(
    pushKeys(env(one.publicKey, one.privateKey, 'http://localhost:3000'))!.subject,
    /^mailto:/,
  );
});

test('the check-out reminder waits for the end of the day, later after a later start', () => {
  assert.equal(shiftEndMinutes(null, STANDARD_RULES), 18 * 60);
  assert.equal(shiftEndMinutes('10:30:00', STANDARD_RULES), 19 * 60 + 30);
  assert.equal(shiftEndMinutes('10:00', { ...STANDARD_RULES, workEnd: '17:30' }), 18 * 60 + 30);
  // A start before the usual one does not end the day early.
  assert.equal(shiftEndMinutes('08:00', STANDARD_RULES), 18 * 60);
});

test('the timer needs its whole secret', () => {
  const secret = crypto.randomBytes(32).toString('hex');
  const req = (value?: string) => ({ get: () => value });
  assert.equal(bearerMatches(req(`Bearer ${secret}`), secret), true);
  for (const wrong of [undefined, '', secret, 'Bearer ', `Bearer ${secret}x`, 'Bearer undefined'])
    assert.equal(bearerMatches(req(wrong), secret), false);
  // Not set, or too short to be safe: nothing matches.
  assert.equal(bearerMatches(req('Bearer '), undefined), false);
  assert.equal(bearerMatches(req('Bearer short'), 'short'), false);
});

test('the timer is a protected route that Vercel calls every 15 minutes', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const { schedules } = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  // More often, or with a jitter, is refused on Vercel's free plan.
  assert.deepEqual(schedules, {
    'hrms-timer': { schedule: '*/15 * * * *', path: '/api/internal/timer' },
  });
  const index = fs.readFileSync(path.join(root, 'server/src/index.mts'), 'utf8');
  assert.match(index, /app\.use\('\/api\/internal\/timer', timerRoutes\)/);
});

test('both copies of the background worker show the same alerts and only open HRMS pages', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client');
  const read = (file: string) =>
    fs
      .readFileSync(path.join(root, file), 'utf8')
      .split('// Phone alerts.')[1]
      .replace(/: any\b/g, '')
      .replace(/\s/g, '')
      .replace(/,(?=[)}\]])/g, '');
  assert.equal(read('public/sw.js'), read('src/sw.ts'));
  assert.match(read('public/sw.js'), /url\.origin!==worker\.location\.origin/);
});
