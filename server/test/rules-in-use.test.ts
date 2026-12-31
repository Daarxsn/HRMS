// The calculations with rules other than the standard ones, and with rules that change on a date.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  attendanceStatus,
  claimProblem,
  flexStartProblem,
  instantAt,
  internLeaveEntitlement,
  isAttendanceAllowed,
  isEligibleForLeaveEncashment,
  isScheduledWorkday,
  leaveBalanceSummary,
  lifetimeEarnedLeave,
  nationalHolidays,
  needsLateReview,
  probationAfter,
  recountedDays,
  sickNoteProblem,
  startAgain,
  summarizeAttendance,
  wfhNoticeProblem,
  workingDaysInclusive,
} from '../src/policy.mts';
import { shiftEndMinutes } from '../src/reminders.mts';
import { planBreaks } from '../src/leave-planner.mts';
import { STANDARD_RULES, type CompanyRules, type RuleBook } from '../src/rules.mts';

const every = [1, 2, 3, 4, 5];
const sundays = { weekday: 0, weeks: every };
const standard: RuleBook = [{ from: '2000-01-01', rules: STANDARD_RULES }];
const book = (rules: Partial<CompanyRules>): RuleBook => [
  { from: '2000-01-01', rules: { ...STANDARD_RULES, ...rules } },
];
const from = (date: string, rules: Partial<CompanyRules>): RuleBook => [
  ...standard,
  { from: date, rules: { ...STANDARD_RULES, ...rules } },
];
const someSaturdays = [sundays, { weekday: 6, weeks: [2, 4] }];
const allSaturdays = [sundays, { weekday: 6, weeks: every }];

test('leave is counted by the days off in force on each day', () => {
  assert.equal(workingDaysInclusive('2027-01-04', '2027-01-09', standard), 6);
  assert.equal(
    workingDaysInclusive('2027-01-04', '2027-01-09', book({ daysOff: someSaturdays })),
    5,
  );
  // Saturday 30 January is still a working day: the change comes on 1 February.
  const change = from('2027-02-01', { daysOff: allSaturdays });
  assert.equal(workingDaysInclusive('2027-01-28', '2027-02-02', change), 5);
  assert.equal(workingDaysInclusive('2027-02-01', '2027-02-07', change), 5);
});

test('national holidays follow the rules of their own date', () => {
  const change = from('2027-06-01', { nationalHolidays: [{ date: '12-25', name: 'Christmas' }] });
  assert.deepEqual(nationalHolidays(2027, change), [
    { date: '2027-01-26', name: 'Republic Day' },
    { date: '2027-12-25', name: 'Christmas' },
  ]);
  assert.equal(isAttendanceAllowed('2027-01-26', change), false);
  assert.equal(isAttendanceAllowed('2027-08-15', change), true);
  assert.equal(isScheduledWorkday('2027-12-25', change), false);
  const leapDay = book({ nationalHolidays: [{ date: '02-29', name: 'Leap day' }] });
  assert.deepEqual(nationalHolidays(2027, leapDay), []);
  assert.equal(nationalHolidays(2028, leapDay)[0].date, '2028-02-29');
});

const record = (date: string, checkIn: string, checkOut: string, status = 'ON_TIME') => ({
  date,
  checkInAt: instantAt(date, checkIn),
  checkOutAt: instantAt(date, checkOut),
  status,
  checkInMethod: 'GPS',
});
const month = (rules: RuleBook, first: string, last: string, records: any[] = []) =>
  summarizeAttendance({
    from: first,
    to: last,
    today: '2027-06-01',
    records,
    leaves: [],
    book: rules,
  });

test('a month that has been worked keeps its totals when the rules change later', () => {
  const records = [
    record('2027-01-04', '09:40', '18:00', 'LATE_ENTRY'),
    record('2027-01-05', '09:00', '13:50'),
    record('2027-01-09', '09:00', '18:00'),
  ];
  const change = from('2027-02-01', {
    daysOff: allSaturdays,
    lateFrom: '10:00',
    lunchMinutes: 0,
    halfDayUnderMinutes: 200,
  });
  const before = month(standard, '2027-01-01', '2027-01-31', records);
  assert.deepEqual(month(change, '2027-01-01', '2027-01-31', records), before);
  assert.equal(before.late, 1);
  assert.equal(before.halfDays, 1);
  assert.equal(month(standard, '2027-02-01', '2027-02-28').workingDays, 24);
  assert.equal(month(change, '2027-02-01', '2027-02-28').workingDays, 20);
});

test('a day already saved as late stays late when a later rule would call it on time', () => {
  const late = [record('2027-01-04', '09:40', '18:00', 'LATE_ENTRY')];
  assert.equal(month(book({ lateFrom: '10:00' }), '2027-01-04', '2027-01-04', late).late, 1);
});

const tenToSeven = book({
  workStart: '10:00',
  workEnd: '19:00',
  lateFrom: '10:15',
  flexLatest: '12:00',
  reviewAfterMinutes: 60,
});
const rules = tenToSeven[0].rules;
const at = (time: string) => instantAt('2027-01-04', time);

test('lateness follows the hours of the company', () => {
  assert.equal(attendanceStatus(at('10:14'), null, rules), 'ON_TIME');
  assert.equal(attendanceStatus(at('10:15'), null, rules), 'LATE_ENTRY');
  const review = (time: string, approvedStart: string | null = null) =>
    needsLateReview(
      { date: '2027-01-04', checkIn: at(time), status: 'LATE_ENTRY', approvedStart },
      tenToSeven,
    );
  assert.equal(review('11:00'), false);
  assert.equal(review('11:01'), true);
  assert.equal(review('12:01', '12:00'), false);
  assert.equal(review('13:01', '12:00'), true);
  const saturday = {
    date: '2027-01-09',
    checkIn: instantAt('2027-01-09', '15:00'),
    status: 'LATE_ENTRY',
  };
  assert.equal(needsLateReview(saturday, tenToSeven), true);
  assert.equal(needsLateReview(saturday, book({ daysOff: someSaturdays })), false);
});

test('a flexible start stays within the hours of the company', () => {
  assert.equal(flexStartProblem('10:00', rules), null);
  assert.equal(flexStartProblem('12:00', rules), null);
  assert.equal(
    flexStartProblem('12:01', rules),
    'A flex start must be between 10:00 AM and 12:00 PM.',
  );
  assert.equal(
    flexStartProblem('08:59', STANDARD_RULES),
    'A flex start must be between 9:00 AM and 10:30 AM.',
  );
});

test('the working day ends by the hours of the company', () => {
  assert.equal(shiftEndMinutes(null, rules), 19 * 60);
  assert.equal(shiftEndMinutes('11:30', rules), 20 * 60 + 30);
  assert.equal(shiftEndMinutes('09:00', rules), 19 * 60);
});

const plan = (rules: RuleBook, holidays: { date: string; name: string; kind: string }[]) =>
  planBreaks({
    from: '2027-03-01',
    to: '2027-04-30',
    holidays,
    taken: new Map(),
    blocked: new Set(),
    balances: new Map([[2027, { casual: 6, earned: 6, floating: 0 }]]),
    book: rules,
  });

test('the leave planner knows the weekend of the company', () => {
  const friday = [{ date: '2027-03-26', name: 'Good Friday', kind: 'FIXED' }];
  // Thursday to Sunday with one day of leave, where Saturday is off.
  const [best] = plan(book({ daysOff: allSaturdays }), friday).short;
  assert.deepEqual([best.startDate, best.endDate, best.leaveDays], ['2027-03-25', '2027-03-28', 1]);
  // A normal weekend with a day added is not an idea worth showing.
  for (const daysOff of [[sundays], someSaturdays, allSaturdays]) {
    const { short, long } = plan(book({ daysOff }), []);
    assert.deepEqual([...short, ...long], []);
  }
});

// ---------------------------------------------------------------- leave and benefits

const longService = { joinedOn: '2020-01-01', probationEndDate: null, carryFromYear: 2027 };
const earned = (asOfDate: string, rules: RuleBook) =>
  lifetimeEarnedLeave({ ...longService, asOfDate, book: rules });

test('earned leave follows the monthly amount and the yearly limit', () => {
  const generous = book({ earnedPerMonth: 1.5, earnedDays: 18 });
  assert.equal(earned('2027-12-31', generous).accrued, 18);
  assert.equal(earned('2027-03-31', generous).accrued, 4.5);
  // Fourteen a year at most, though 1.5 a month would come to 18.
  assert.equal(earned('2027-12-31', book({ earnedPerMonth: 1.5, earnedDays: 14 })).accrued, 14);
});

test('raising the limit in 2028 does not change what was earned in 2027', () => {
  const change: RuleBook = [
    ...book({ earnedPerMonth: 2, earnedDays: 15, earnedCarryMax: 0 }),
    {
      from: '2028-01-01',
      rules: { ...STANDARD_RULES, earnedPerMonth: 2, earnedDays: 24, earnedCarryMax: 0 },
    },
  ];
  assert.equal(earned('2027-12-31', change).accrued, 15);
  assert.equal(earned('2028-12-31', change).accrued, 15 + 24);
  // A higher monthly amount counts from its own month on, never backwards.
  const july = from('2027-07-01', { earnedPerMonth: 2, earnedDays: 30 });
  assert.equal(earned('2027-12-31', july).accrued, 6 + 12);
});

test('the most earned leave held is a rule, and 0 means no limit', () => {
  const tenYears = (rules: RuleBook) =>
    lifetimeEarnedLeave({ ...longService, asOfDate: '2036-12-31', book: rules }).total;
  assert.equal(tenYears(standard), 30);
  assert.equal(tenYears(book({ earnedCarryMax: 45 })), 45);
  assert.equal(tenYears(book({ earnedCarryMax: 0 })), 120);
});

const balances = (rules: RuleBook, more = {}) =>
  leaveBalanceSummary({
    asOfDate: '2027-06-30',
    isIntern: false,
    ...longService,
    book: rules,
    yearUsage: { 'CASUAL:APPROVED': 6 },
    casualSinceJoining: { used: 6, pending: 0 },
    earnedUsed: 0,
    earnedPending: 0,
    encashed: 0,
    encashmentPending: 0,
    ...more,
  });

test('a total lowered below what was used leaves nothing, never less', () => {
  assert.equal(balances(standard).casualSick.remaining, 2);
  assert.equal(balances(book({ casualSickDays: 5 })).casualSick.remaining, 0);
});

test('leave asked for next year is measured by the totals of next year', () => {
  const change = from('2028-01-01', { casualSickDays: 10, floatingDays: 2, learningDays: 4 });
  const totals = (more = {}) => {
    const { casualSick, floating, learning } = balances(change, { yearUsage: {}, ...more });
    return [casualSick, floating, learning].map((pool) => pool.entitlement);
  };
  assert.deepEqual(totals(), [8, 4, 8]);
  assert.deepEqual(totals({ year: 2028 }), [10, 2, 4]);
});

test('interns earn by the month and stop at the yearly limit', () => {
  const half = book({ internPerMonth: 0.5, internPerYear: 5 });
  const asOf = new Date('2027-06-20T06:00:00Z');
  assert.equal(internLeaveEntitlement('2027-01-10', half, asOf), 3);
  assert.equal(internLeaveEntitlement('2026-01-10', half, asOf), 5);
  // One day a month until May, two a month from the month that starts after the change.
  const change = from('2027-05-01', { internPerMonth: 2 });
  assert.equal(internLeaveEntitlement('2027-01-10', change, asOf), 4 + 4);
});

test('probation and payment for unused leave follow the rules', () => {
  assert.equal(probationAfter('2027-01-31', book({ probationMonths: 1 })), '2027-02-28');
  assert.equal(probationAfter('2027-01-31', book({ probationMonths: 0 })), '2027-01-31');
  assert.equal(
    probationAfter('2027-01-10', from('2027-02-01', { probationMonths: 6 })),
    '2027-05-10',
  );
  const asOf = new Date('2027-06-20T06:00:00Z');
  const paid = (months: number) =>
    isEligibleForLeaveEncashment(
      '2027-01-10',
      5,
      book({ encashAfterMonths: months })[0].rules,
      asOf,
    );
  assert.deepEqual([paid(5), paid(6)], [true, false]);
});

test('notice, doctor’s notes and the learning budget are named in the message', () => {
  const strict = {
    ...STANDARD_RULES,
    wfhNoticeHours: 48,
    sickNoteFromDays: 2,
    learningBudget: 10000,
  };
  const now = instantAt('2027-01-04', '09:00').getTime();
  assert.equal(wfhNoticeProblem('2027-01-07', now, strict), null);
  assert.match(wfhNoticeProblem('2027-01-06', now, strict)!, /at least 48 hours ahead/);
  assert.equal(wfhNoticeProblem('2027-01-05', now, { ...strict, wfhNoticeHours: 0 }), null);

  assert.equal(sickNoteProblem(1, strict), null);
  assert.match(sickNoteProblem(2, strict)!, /of two or more consecutive days/);
  assert.equal(
    sickNoteProblem(3, STANDARD_RULES),
    'A doctor’s note is required for sick leave of three or more consecutive days.',
  );
  assert.equal(
    sickNoteProblem(1, { ...strict, sickNoteFromDays: 1 }),
    'A doctor’s note is required for sick leave.',
  );

  assert.equal(claimProblem(10000, 0, strict), null);
  assert.match(claimProblem(10001, 0, strict)!, /₹10,000/);
  assert.match(claimProblem(5000, 6000, strict)!, /₹4,000 available/);
});

test('leave already asked for is counted again when the working days change', () => {
  const old = book({});
  const off = [0, 6].map((weekday) => ({ weekday, weeks: [1, 2, 3, 4, 5] }));
  const now = [...old, { from: '2027-02-01', rules: { ...STANDARD_RULES, daysOff: off } }];
  const ask = (start_date: string, end_date: string, days: number | string, half_day?: string) => ({
    start_date,
    end_date,
    days,
    half_day,
  });
  const fortnight = ask('2027-02-01', '2027-02-13', '12.00');
  assert.equal(recountedDays(fortnight, old, now, []), 10);
  assert.equal(recountedDays({ ...fortnight, days: 10 }, now, old, []), 12, 'and back again');
  assert.equal(recountedDays(ask('2027-01-25', '2027-01-30', 6), old, now, []), 6, 'before it');
  assert.equal(recountedDays(ask('2027-02-06', '2027-02-06', 0.5, 'FIRST'), old, now, []), 0);
  assert.equal(recountedDays(ask('2027-02-06', '2027-02-06', 0, 'FIRST'), now, old, []), 0.5);
  // A holiday added since keeps the count it had; only the change itself is applied.
  assert.equal(recountedDays(fortnight, old, now, ['2027-02-06']), 11);
});

test('a new company’s own rules decide the dates and leave its first people came with', () => {
  const own = book({ probationMonths: 6, earnedPerMonth: 2, earnedDays: 24 });
  const person = (more = {}) => ({
    joined_on: '2020-03-10',
    probation_end_date: '2020-07-10',
    el_opening_balance: '12.00',
    ...more,
  });
  const change = (p: any, entered = true) => startAgain(p, entered, 2027, book({}), own);
  assert.deepEqual(change(person()), { probation_end_date: '2020-09-10', el_opening_balance: 24 });
  // What HR gave is kept: another probation date, or a balance from the staff list.
  assert.deepEqual(change(person({ probation_end_date: '2020-04-01' })), {
    el_opening_balance: 24,
  });
  assert.deepEqual(change(person(), false), { probation_end_date: '2020-09-10' });
  assert.deepEqual(change(person({ el_opening_balance: '7.50' })), {
    probation_end_date: '2020-09-10',
  });
  assert.deepEqual(change(person({ joined_on: null, probation_end_date: null })), {});
  assert.deepEqual(startAgain(person(), true, 2027, own, own), {});
});
