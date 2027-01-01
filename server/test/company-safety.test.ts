import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

// This file runs as another company's copy, in a process of its own. Nothing of Falchion's may be used
// to fill a gap: their HR address, website, office or name.
Object.assign(process.env, {
  COMPANY_KEY: 'acme',
  COMPANY_NAME: 'Acme Works',
  COMPANY_SHORT_NAME: 'Acme',
  COMPANY_CITY: 'Leeds',
  COMPANY_COLOUR: '#0b5fff',
  COMPANY_HIGHLIGHT: '#7cc4ff',
  COMPANY_TIME_ZONE: 'Europe/London',
  APP_ORIGIN: 'https://hr.acme.example, https://acme.vercel.example/',
  HR_NOTIFICATION_EMAIL: '',
});
const { errorHandler } = await import('../src/validate.mts');
const { companyFrom, officeLocation, officeNotSetUp, portalOrigin, serviceName } =
  await import('../src/company.mts');
const { getPortalOrigin, rfcFromHeader } = await import('../src/email-routing.mts');
const { getHrNotificationEmail, renderBrandedEmailHtml, renderBrandedEmailText } =
  await import('../src/mailer.mts');
const { messageIdFor } = await import('../src/email-outbox.mts');
const { startingData } = await import('../scripts/starting-data.mts');
const { assertProductionConfiguration } = await import('../src/production-config.mts');

const live = {
  ...process.env,
  NODE_ENV: 'production',
  JWT_SECRET: 'x'.repeat(48),
  GOOGLE_CLIENT_ID: 'id',
  DATA_BACKEND: 'firestore',
  FIREBASE_PROJECT_ID: 'demo',
  FIREBASE_SERVICE_ACCOUNT: JSON.stringify({
    project_id: 'demo',
    client_email: 'a@demo.example',
    private_key: 'not a key',
  }),
};

test('HR mail never goes to Falchion', () => {
  assert.equal(getHrNotificationEmail(), null);
  assert.throws(() => assertProductionConfiguration(live), /Set HR_NOTIFICATION_EMAIL/);
  assert.throws(
    () => assertProductionConfiguration({ ...live, HR_NOTIFICATION_EMAIL: 'nobody' }),
    /Set HR_NOTIFICATION_EMAIL/,
  );
  assertProductionConfiguration({ ...live, HR_NOTIFICATION_EMAIL: 'hr@acme.example' });
  assertProductionConfiguration({
    ...live,
    HR_NOTIFICATION_EMAIL: 'hr@acme.example, boss@acme.example',
  });
  assert.throws(
    () =>
      assertProductionConfiguration({ ...live, HR_NOTIFICATION_EMAIL: 'hr@acme.example, boss' }),
    /Set HR_NOTIFICATION_EMAIL/,
  );
});

test('a missing company setting stops the server', () => {
  const complete = { ...live, HR_NOTIFICATION_EMAIL: 'hr@acme.example' };
  assert.throws(
    () => assertProductionConfiguration({ ...complete, COMPANY_NAME: '' }),
    /Set COMPANY_NAME/,
  );
});

test('links use the first website address', () => {
  assert.equal(getPortalOrigin(), 'https://hr.acme.example');
  assert.equal(portalOrigin({ APP_ORIGIN: '' }), 'http://localhost:3000');
  assert.equal(messageIdFor('abc'), '<abc@hr.acme.example>');
});

test('without an office location there is none', () => {
  assert.equal(officeLocation({}), null);
  assert.equal(officeLocation({ office_latitude: '53.8', office_longitude: '' }), null);
  assert.deepEqual(officeLocation({ office_latitude: '53.8', office_longitude: '-1.5' }), {
    latitude: 53.8,
    longitude: -1.5,
  });
});

test('someone checking in before the office is set up is told so', () => {
  let sent: any;
  const res: any = { status: () => res, json: (body: unknown) => ((sent = body), res) };
  errorHandler(officeNotSetUp(), { method: 'POST', path: '/' } as any, res, () => {});
  assert.equal(sent.error, 'The office location is not set up yet. Ask an administrator.');
});

test('emails carry their own name and colour', () => {
  const email = {
    heading: 'Leave request',
    details: [],
    action: { label: 'Open', url: getPortalOrigin() },
  };
  const html = renderBrandedEmailHtml(email);
  const all = [html, renderBrandedEmailText(email), rfcFromHeader('A'), rfcFromHeader('')].join();
  assert.doesNotMatch(all, /falchion|xeniaa|DAAF51/i);
  assert.match(html, /ACME WORKS · HRMS/);
  assert.match(html, /#7CC4FF/);
  assert.equal(rfcFromHeader('A. Person'), 'A. Person (via Acme HRMS)');
});

test('a new database starts without Falchion’s policies, office or name', () => {
  const defaults = JSON.parse(
    fs.readFileSync(new URL('../scripts/firestore-defaults.json', import.meta.url), 'utf8'),
  );
  const start = startingData(defaults);
  assert.doesNotMatch(JSON.stringify(start), /falchion|xeniaa|pune|18\.50|73\.85/i);
  assert.equal(start.settings.office_name, 'Acme Works Leeds HQ');
  assert.equal(officeLocation(start.settings), null);
  assert.equal(start.policies.length, defaults.policies.length);
  assert.match(JSON.stringify(start.policies), /Acme Works upholds the highest standards/);
  assert.equal(start.settings.late_threshold, '09:30');
});

test('production needs Firestore, because the MySQL migrations write Falchion’s policies', () => {
  assert.throws(
    () =>
      assertProductionConfiguration({
        ...live,
        HR_NOTIFICATION_EMAIL: 'hr@acme.example',
        DATA_BACKEND: 'mysql',
      }),
    /Set DATA_BACKEND=firestore/,
  );
});

test('a real database is never filled without saying whose it is', () => {
  // No Firebase settings are passed on, so this cannot reach a project whatever happens.
  const { PATH, SystemRoot } = process.env;
  const run = spawnSync(
    process.execPath,
    [
      '--experimental-strip-types',
      'scripts/start-fresh-firestore.mts',
      'no-such-list.csv',
      '--to-production',
    ],
    { encoding: 'utf8', cwd: new URL('..', import.meta.url), env: { PATH, SystemRoot } },
  );
  assert.equal(run.status, 2);
  assert.match(run.stderr, /Set COMPANY_KEY/);
});

test('the public health address names the right company', () => {
  assert.equal(serviceName(), 'acme-api');
  assert.equal(serviceName(companyFrom({})), 'falchion-xeniaa-api');
});
