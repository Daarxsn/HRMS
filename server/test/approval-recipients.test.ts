import test from 'node:test';
import assert from 'node:assert/strict';
import { getHrNotificationEmail, getHrNotificationEmails } from '../src/mailer.mts';
import { approvalRecipients } from '../src/email-routing.mts';

const set = (value: string) => {
  process.env.HR_NOTIFICATION_EMAIL = value;
};

test('approval emails go to every address in HR_NOTIFICATION_EMAIL', () => {
  set(' HR@example.test, boss@example.test ; hr@example.test,');
  assert.deepEqual(getHrNotificationEmails(), ['hr@example.test', 'boss@example.test']);
  assert.deepEqual(approvalRecipients(null, getHrNotificationEmails()), {
    to: ['hr@example.test', 'boss@example.test'],
    cc: [],
  });
});

test('one address works as it always did', () => {
  set('hr@example.test');
  assert.deepEqual(getHrNotificationEmails(), ['hr@example.test']);
  assert.equal(getHrNotificationEmail(), 'hr@example.test');
});

test('a reporting manager is asked, with the others in copy, and nobody gets it twice', () => {
  const hr = ['hr@example.test', 'boss@example.test'];
  assert.deepEqual(approvalRecipients('lead@example.test', hr), {
    to: ['lead@example.test'],
    cc: hr,
  });
  assert.deepEqual(approvalRecipients('boss@example.test', hr), { to: hr, cc: [] });
  assert.deepEqual(approvalRecipients('lead@example.test', []), {
    to: ['lead@example.test'],
    cc: [],
  });
});

test('a confidential grievance stays with the HR mailbox, the first address', () => {
  set('hr@example.test, boss@example.test');
  assert.equal(getHrNotificationEmail(), 'hr@example.test');
  // A mistake in the first address must not hand grievances to the next person.
  set('hr@example, boss@example.test');
  assert.equal(getHrNotificationEmail(), null);
  assert.deepEqual(getHrNotificationEmails(), ['boss@example.test']);
});
