import test from 'node:test';
import assert from 'node:assert/strict';
import { changedRules, rulesFromSettings, startProblem, STANDARD_RULES } from '../src/rules.mts';
import { accessFor } from '../src/security.mts';

test('with nothing saved, the rules are the standard ones with the old settings laid over them', () => {
  assert.deepEqual(rulesFromSettings({}), STANDARD_RULES);
  assert.deepEqual(
    rulesFromSettings({
      standard_start: '10:00',
      standard_end: '19:00',
      late_threshold: '10:15',
      fixed_lunch_minutes: '0',
      wfh_monthly_cap: '6',
      leave_casual_sl_entitlement: '7',
      leave_earned_entitlement: '18',
      leave_floating_entitlement: '3',
      leave_el_max_carry_forward: '45',
      office_name: 'Somewhere',
    }),
    {
      ...STANDARD_RULES,
      workStart: '10:00',
      workEnd: '19:00',
      lateFrom: '10:15',
      lunchMinutes: 0,
      wfhPerMonth: 6,
      casualSickDays: 7,
      earnedDays: 18,
      floatingDays: 3,
      earnedCarryMax: 45,
    },
  );
});

test('a setting that cannot be read leaves the standard rule', () => {
  assert.deepEqual(
    rulesFromSettings({ late_threshold: '', fixed_lunch_minutes: 'x', wfh_monthly_cap: '' }),
    STANDARD_RULES,
  );
});

test('a change starts after today, and after any change that is already waiting', () => {
  const problem = (from: string, more = {}) =>
    startProblem(from, { today: '2027-01-15', attendance: true, last: null, ...more });
  assert.equal(problem('2027-01-16'), null);
  assert.equal(problem('2027-01-15'), 'Choose a date after today.');
  assert.equal(problem('2026-12-01'), 'Choose a date after today.');
  assert.match(
    problem('2027-01-31', { last: '2027-02-01' })!,
    /Another change starts on 1 February 2027/,
  );
  assert.equal(problem('2027-02-01', { last: '2027-02-01' }), null, 'the same date is replaced');
  assert.equal(problem('2027-03-01', { last: '2027-02-01' }), null);
});

test('a new company with no attendance yet can start its first rules on any date', () => {
  assert.equal(
    startProblem('2026-01-01', { today: '2027-01-15', attendance: false, last: null }),
    null,
  );
});

test('only a Super Admin may change the rules', () => {
  const may = (role: string) =>
    accessFor({ role, user_type: role }).capabilities.includes('company_rules');
  assert.equal(may('SUPER_ADMIN'), true);
  for (const role of ['ADMIN', 'EMPLOYEE', 'INTERN']) assert.equal(may(role), false);
});

test('the list of changes ignores the order a database gives the fields in', () => {
  const stored = {
    ...STANDARD_RULES,
    daysOff: [{ weeks: [1, 2, 3, 4, 5], weekday: 0 }],
    lateFrom: '09:45',
  };
  assert.deepEqual(changedRules(STANDARD_RULES, stored), { lateFrom: ['09:30', '09:45'] });
});
