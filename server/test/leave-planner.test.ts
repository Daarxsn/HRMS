import test from 'node:test';
import assert from 'node:assert/strict';
import { planBreaks, type PlannerInput } from '../src/leave-planner.mts';
import { earlyWarnings, warningsFrom } from '../src/early-warnings.mts';
import { STANDARD_RULES, type RuleBook } from '../src/rules.mts';

const book: RuleBook = [{ from: '2000-01-01', rules: STANDARD_RULES }];

const plan = (more: Partial<PlannerInput> = {}) =>
  planBreaks({
    book,
    from: '2027-01-01',
    to: '2027-12-31',
    holidays: [],
    taken: new Map(),
    blocked: new Set(),
    balances: new Map([[2027, { casual: 8, earned: 10, floating: 4 }]]),
    ...more,
  });
const float = (date: string, name: string) => ({ date, name, kind: 'FLOATING' });

test('planner: one day beside a national holiday makes a three-day break', () => {
  const { short } = plan();
  // Republic Day is a Tuesday in 2027 and Gandhi Jayanti a Saturday.
  assert.deepEqual(
    short.map((b) => [b.startDate, b.endDate, b.daysOff, b.leaveDays]),
    [
      ['2027-01-24', '2027-01-26', 3, 1],
      ['2027-10-01', '2027-10-03', 3, 1],
    ],
  );
  assert.deepEqual(short[0].parts, [
    {
      type: 'EARNED',
      startDate: '2027-01-25',
      endDate: '2027-01-25',
      days: 1,
      requested: false,
    },
  ]);
  assert.equal(short[0].holidays[0].name, 'Republic Day');
});

test('planner: a break is only suggested when a holiday makes it longer than usual', () => {
  assert.deepEqual(plan({ from: '2027-03-01', to: '2027-07-31' }), { short: [], long: [] });
});

test('planner: floating holidays use floating leave and join up into a week', () => {
  const { short, long } = plan({
    from: '2027-03-01',
    to: '2027-04-30',
    holidays: [float('2027-03-23', 'Holi'), float('2027-03-26', 'Good Friday')],
  });
  const week = long[0];
  assert.deepEqual(
    [week.startDate, week.endDate, week.daysOff, week.leaveDays, week.floatingDays],
    ['2027-03-21', '2027-03-28', 8, 6, 2],
  );
  assert.deepEqual(
    week.parts.map((p) => [p.type, p.startDate, p.endDate, p.days]),
    [
      ['EARNED', '2027-03-22', '2027-03-22', 1],
      ['FLOATING', '2027-03-23', '2027-03-23', 1],
      ['EARNED', '2027-03-24', '2027-03-25', 2],
      ['FLOATING', '2027-03-26', '2027-03-26', 1],
      ['EARNED', '2027-03-27', '2027-03-27', 1],
    ],
  );
  assert.deepEqual(
    short.map((b) => [b.startDate, b.endDate]),
    [
      ['2027-03-21', '2027-03-23'],
      ['2027-03-26', '2027-03-28'],
    ],
  );
});

test('planner: never suggests more leave than is left', () => {
  const only = (casual: number, earned: number, floating: number) =>
    plan({
      from: '2027-03-01',
      to: '2027-04-30',
      holidays: [float('2027-03-23', 'Holi')],
      balances: new Map([[2027, { casual, earned, floating }]]),
    });
  assert.equal(only(1, 0, 1).short[0].parts[0].type, 'CASUAL');
  assert.deepEqual(only(0.5, 0.5, 4), { short: [], long: [] });
  // Without floating leave Holi is an ordinary working day, so nothing is gained.
  assert.deepEqual(only(8, 8, 0), { short: [], long: [] });
  assert.deepEqual(plan({ balances: new Map() }), { short: [], long: [] });
});

test('planner: leave already asked for is kept in the break and marked', () => {
  const holidays = [float('2027-03-26', 'Good Friday')];
  const range = { from: '2027-03-01', to: '2027-04-30', holidays };
  const one = plan({ ...range, taken: new Map([['2027-03-26', 'FLOATING']]) }).short[0];
  assert.deepEqual(
    one.parts.map((p) => [p.type, p.startDate, p.requested]),
    [
      ['FLOATING', '2027-03-26', true],
      ['EARNED', '2027-03-27', false],
    ],
  );
  const all = plan({
    ...range,
    taken: new Map([
      ['2027-03-26', 'FLOATING'],
      ['2027-03-27', 'EARNED'],
    ]),
  });
  assert.ok(all.short.every((b) => b.startDate !== '2027-03-26'));
});

test('planner: skips days that cannot be asked for', () => {
  const { short } = plan({ to: '2027-02-28', blocked: new Set(['2027-01-25']) });
  assert.ok(short.every((b) => b.startDate > '2027-01-25' || b.endDate < '2027-01-25'));
  assert.equal(plan({ from: '2027-01-26', to: '2027-02-28' }).short.length, 0);
});

test('planner: a request stays inside one year but sees the holidays beyond it', () => {
  const { short } = plan({
    from: '2027-12-01',
    to: '2028-01-31',
    holidays: [{ date: '2028-01-01', name: 'New Year', kind: 'FIXED' }],
    balances: new Map([
      [2027, { casual: 8, earned: 0, floating: 0 }],
      [2028, { casual: 8, earned: 0, floating: 0 }],
    ]),
  });
  // 31 December 2027 is a Friday, 1 January a Saturday.
  assert.deepEqual([short[0].startDate, short[0].endDate], ['2027-12-31', '2028-01-02']);
  assert.ok(
    short.every((b) => b.parts.every((p) => p.startDate.slice(0, 4) === p.endDate.slice(0, 4))),
  );
});

// ---------------------------------------------------------------- early warnings

const TODAY = '2027-04-01';
const dates = (from: string, to: string) => {
  const list: string[] = [];
  for (let t = Date.parse(`${from}T12:00:00Z`); t <= Date.parse(`${to}T12:00:00Z`); t += 86400000)
    list.push(new Date(t).toISOString().slice(0, 10));
  return list;
};
const record = (date: string, hours = 9) => ({
  employee_id: 'a',
  attendance_date: date,
  check_in_at: `${date} 03:30:00`,
  check_out_at: new Date(Date.parse(`${date}T03:30:00Z`) + (hours + 0.5) * 3600000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' '),
});
const everyDay = dates(warningsFrom(TODAY), '2027-03-31')
  .filter((d) => new Date(`${d}T12:00:00Z`).getUTCDay() !== 0 && d !== '2027-01-26')
  .map((d) => record(d));
const warn = (more = {}) =>
  earlyWarnings({
    today: TODAY,
    people: [{ id: 'a', full_name: 'Asha', joined_on: '2025-01-01' }],
    records: everyDay,
    leaves: [],
    holidays: [],
    startsOn: '2026-12-24',
    book,
    ...more,
  });

test('early warning: no day off in 90 days', () => {
  assert.deepEqual(warn(), [{ employeeId: 'a', name: 'Asha', noDayOff: true, longDays: 0 }]);
  // Any leave, an absence, or too short a history means no note.
  const leave = { employee_id: 'a', start_date: '2027-02-03', end_date: '2027-02-03' };
  assert.deepEqual(warn({ leaves: [leave] }), []);
  assert.deepEqual(warn({ records: everyDay.slice(1) }), []);
  assert.deepEqual(warn({ startsOn: '2027-01-02' }), []);
  assert.deepEqual(warn({ people: [{ id: 'a', full_name: 'Asha', joined_on: '2027-02-01' }] }), []);
});

test('early warning: attendance began on 24 December, so the first note can come on 24 March', () => {
  assert.equal(warningsFrom('2027-03-24'), '2026-12-24');
  assert.ok(warningsFrom('2027-03-23') < '2026-12-24');
});

test('early warning: more than ten hours on five days within two weeks', () => {
  const start = { startsOn: '2027-03-15' };
  const long = (list: string[], hours = 10.1) => list.map((d) => record(d, hours));
  const five = dates('2027-03-22', '2027-03-26');
  assert.equal(warn({ ...start, records: long(five) })[0].longDays, 5);
  assert.deepEqual(warn({ ...start, records: long(five.slice(1)) }), []);
  assert.deepEqual(warn({ ...start, records: long(five, 10) }), []);
  // The two weeks are today and the thirteen days before it.
  assert.equal(warn({ ...start, records: long(dates('2027-03-19', '2027-03-23')) }).length, 1);
  assert.equal(warn({ ...start, records: long(dates('2027-03-18', '2027-03-22')) }).length, 0);
  // A day without a check-out has no length.
  const open = long(five).map((r, i) => (i ? r : { ...r, check_out_at: null }));
  assert.deepEqual(warn({ ...start, records: open as any }), []);
});
