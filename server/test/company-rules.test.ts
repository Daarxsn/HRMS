import test from 'node:test';
import assert from 'node:assert/strict';
import {
  basisOf,
  changedRules,
  OPENING,
  rulesFromSettings,
  startProblem,
  STANDARD_RULES,
} from '../src/rules.mts';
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
    startProblem(from, { today: '2027-01-15', begun: true, last: null, ...more });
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

test('until anyone has checked in, the rules apply from the start and from no other day', () => {
  const now = { today: '2027-01-15', begun: false, last: null };
  assert.equal(startProblem(OPENING, now), null);
  assert.equal(startProblem(OPENING, { ...now, last: OPENING }), null, 'and can be saved again');
  for (const from of ['2027-01-15', '2027-02-01'])
    assert.match(startProblem(from, now)!, /Nobody has checked in yet/);
  assert.equal(startProblem(OPENING, { ...now, begun: true }), 'Choose a date after today.');
});

test('an edit knows which saved rules it was made from', () => {
  const saved = (lateFrom: string, from = '2027-02-01') => [
    { from, rules: { ...STANDARD_RULES, lateFrom } },
  ];
  assert.equal(basisOf(saved('09:45')), basisOf(saved('09:45')));
  const others = [[], saved('09:50'), saved('09:45', '2027-03-01')].map(basisOf);
  assert.equal(new Set([...others, basisOf(saved('09:45'))]).size, 4);
  // A database gives the fields back in an order of its own.
  const turned = Object.fromEntries(Object.entries(STANDARD_RULES).reverse()) as any;
  assert.equal(
    basisOf([{ from: '2027-02-01', rules: turned }]),
    basisOf([{ from: '2027-02-01', rules: STANDARD_RULES }]),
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
