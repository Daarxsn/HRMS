import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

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
const { officeLocation, portalOrigin } = await import('../src/company.mts');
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
