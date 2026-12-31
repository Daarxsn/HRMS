import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMonth,
  closingProblem,
  matchPayslip,
  monthBefore,
  monthLabel,
  monthRange,
  monthsBetween,
  payrollCsv,
  totalsKey,
  type MonthData,
} from '../src/months.mts';
import { STANDARD_RULES, type RuleBook } from '../src/rules.mts';

const book: RuleBook = [{ from: '2000-01-01', rules: STANDARD_RULES }];

test('months: ranges, names and neighbours', () => {
  assert.deepEqual(monthRange('2027-02'), { from: '2027-02-01', to: '2027-02-28' });
  assert.deepEqual(monthRange('2028-02'), { from: '2028-02-01', to: '2028-02-29' });
  assert.equal(monthBefore('2027-01'), '2026-12');
  assert.equal(monthLabel('2027-01'), 'January 2027');
  assert.deepEqual(monthsBetween('2026-12-30', '2027-02-01'), ['2026-12', '2027-01', '2027-02']);
  assert.deepEqual(monthsBetween('2027-02-01', '2027-01-01'), []);
});

const person = (id: string, more = {}) => ({
  id,
  employee_code: `FX-${id}`,
  full_name: `Person ${id}`,
  department: 'Studio',
  role: 'EMPLOYEE',
  user_type: 'EMPLOYEE',
  status: 'ACTIVE',
  joined_on: '2025-01-01',
  ...more,
});
const worked = (employee_id: string, attendance_date: string, more = {}) => ({
  employee_id,
  attendance_date,
  check_in_at: `${attendance_date} 04:00:00`,
  check_out_at: `${attendance_date} 13:00:00`,
  check_in_method: 'GPS',
  status: 'ON_TIME',
  late_review: null,
  ...more,
});
const month = (more: Partial<MonthData> = {}): MonthData => ({
  people: [person('1')],
  records: [],
  leaves: [],
  corrections: [],
  holidays: [],
  lastWorking: new Map(),
  confirmations: [],
  startsOn: '2026-12-24',
  ...more,
});

test('a month: present, leave and absent add up to the working days', () => {
  // January 2027 has 26 days that are not Sundays; the 26th is a national holiday.
  const { people } = buildMonth(
    '2027-01',
    month({
      holidays: ['2027-01-14'],
      records: [
        worked('1', '2027-01-01'),
        worked('1', '2027-01-02', { check_out_at: null }),
        worked('1', '2027-01-04', { status: 'LATE_ENTRY', late_review: 'HALF_DAY' }),
      ],
      leaves: [
        {
          employee_id: '1',
          start_date: '2027-01-05',
          end_date: '2027-01-06',
          half_day: null,
          status: 'APPROVED',
        },
      ],
    }),
    '2027-02-01',
    book,
  );
  const t = people[0].totals;
  assert.equal(t.workingDays, 24);
  assert.equal(t.present, 2.5);
  assert.equal(t.leaveDays, 2);
  assert.equal(t.absent, 19.5);
  assert.equal(t.present + t.leaveDays + t.absent, t.workingDays);
  assert.equal(t.missingCheckOuts, 1);
  assert.deepEqual(people[0].missing, ['2027-01-02']);
});

test('a month is counted only from the day attendance began here', () => {
  const { people } = buildMonth('2026-12', month(), '2027-01-02', book);
  // 24, 25, 26, 28, 29, 30 and 31 December.
  assert.equal(people[0].totals.workingDays, 7);
  assert.equal(people[0].note, 'Counted from 24 Dec 2026');
});

test('people who left are kept for the part of the month they worked', () => {
  const people = [
    person('1', { status: 'INACTIVE' }),
    person('2', { status: 'INACTIVE' }),
    person('3', { role: 'ADMIN', user_type: 'ADMIN' }),
    person('4', { joined_on: '2027-02-10' }),
    person('5', { role: 'ADMIN', user_type: 'ADMIN', works_as: 'INTERN' }),
  ];
  const built = buildMonth(
    '2027-01',
    month({
      people,
      lastWorking: new Map([
        ['1', '2027-01-09'],
        ['2', '2026-12-31'],
      ]),
    }),
    '2027-02-01',
    book,
  );
  assert.deepEqual(
    built.people.map((p) => p.employeeId),
    ['1', '5'],
  );
  // 1, 2, 4, 5, 6, 7, 8 and 9 January.
  assert.equal(built.people[0].totals.workingDays, 8);
  assert.equal(built.people[0].note, 'Last working day 9 Jan 2027');
});

test('a confirmation stops counting when the figures behind it change', () => {
  const before = buildMonth('2027-01', month(), '2027-02-01', book).people[0];
  assert.equal(before.confirmation, 'WAITING');
  const confirmations = [
    { employee_id: '1', totals: totalsKey(before.totals), confirmed_at: '2027-02-01 05:00:00' },
  ];
  const same = buildMonth('2027-01', month({ confirmations }), '2027-02-01', book).people[0];
  assert.equal(same.confirmation, 'CONFIRMED');
  const records = [worked('1', '2027-01-01')];
  const after = buildMonth('2027-01', month({ confirmations, records }), '2027-02-01', book)
    .people[0];
  assert.equal(after.confirmation, 'CHANGED');
});

test('what is still waiting for a decision is listed by day', () => {
  const { decisions } = buildMonth(
    '2027-01',
    month({
      records: [worked('1', '2027-01-12', { late_review: 'PENDING', status: 'LATE_ENTRY' })],
      corrections: [{ employee_id: '1', attendance_date: '2027-01-08' }],
      leaves: [
        { employee_id: '1', start_date: '2027-01-30', end_date: '2027-02-02', status: 'PENDING' },
      ],
    }),
    '2027-02-01',
    book,
  );
  assert.deepEqual(
    decisions.map((d) => [d.kind, d.date]),
    [
      ['correction', '2027-01-08'],
      ['late', '2027-01-12'],
      ['leave', '2027-01-30'],
    ],
  );
});

test('a month closes only once it is over and decided', () => {
  const ask = (more = {}) =>
    closingProblem({
      month: '2027-01',
      today: '2027-02-01',
      time: '09:00',
      firstMonth: '2026-12',
      decisions: 0,
      missing: [],
      acceptMissing: false,
      ...more,
    });
  assert.equal(ask(), null);
  assert.match(ask({ today: '2027-01-31' })!, /has not finished yet/);
  assert.match(ask({ month: '2026-11' })!, /nothing to close/);
  assert.match(ask({ decisions: 1 })!, /1 request is still waiting/);
  assert.match(ask({ missing: ['2027-01-05'] })!, /1 day has no check-out/);
  assert.equal(ask({ missing: ['2027-01-05'], acceptMissing: true }), null);
  // Until 6 am, last night's shift can still be checked out.
  const night = { missing: ['2027-01-31'], acceptMissing: true };
  assert.match(ask({ ...night, time: '02:00' })!, /after 6 am/);
  assert.equal(ask({ ...night, time: '06:00' }), null);
  assert.equal(ask({ ...night, time: '02:00', today: '2027-02-02' }), null);
});

test('the payroll sheet cannot run a formula', () => {
  const people = buildMonth(
    '2027-01',
    month({ people: [person('1', { full_name: '=HYPERLINK("x")' })] }),
    '2027-02-01',
    book,
  ).people;
  const [head, row] = payrollCsv('2027-01', people).slice(1).split('\r\n');
  assert.equal(head.split(',').length, 15);
  assert.ok(row.includes(`"'=HYPERLINK(""x"")"`));
  assert.ok(row.startsWith('"January 2027","FX-1"'));
});

test('a payslip goes to the person whose code is in its name', () => {
  const people = ['FX-1', 'FX-12', 'FX-1-A', '1001', '12', 'FXI003'].map((employee_code) => ({
    employee_code,
  }));
  const who = (name: string) => {
    const { person: found, reason } = matchPayslip(name, people);
    return found?.employee_code ?? reason;
  };
  assert.equal(who('FX-1.pdf'), 'FX-1');
  assert.equal(who('fx1_January.pdf'), 'FX-1');
  assert.equal(who('Payslip FX-12 Jan 2027.PDF'), 'FX-12');
  assert.equal(who('FX-1-A 2027-01.pdf'), 'FX-1-A');
  assert.equal(who('1001-2027-01.pdf'), '1001');
  assert.equal(who('fxi003.pdf'), 'FXI003');
  // A month in the name is not employee 12, and part of a longer code is nobody.
  assert.equal(who('payslip-2026-12.pdf'), 'NONE');
  assert.equal(who('payslip 12-2026.pdf'), 'NONE');
  assert.equal(who('FX-123.pdf'), 'NONE');
  assert.equal(who('AFX-1.pdf'), 'NONE');
  assert.equal(who('FX-1 and FX-12.pdf'), 'SEVERAL');
});
