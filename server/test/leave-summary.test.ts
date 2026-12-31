import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  earnedLeaveBalance,
  isHalfDayShift,
  leaveBalanceSummary,
  lifetimeEarnedLeave,
  needsLateReview,
  statusWithoutCheckIn,
  summarizeAttendance,
  type LateReview,
} from '../src/policy.mts';
import { STANDARD_RULES, type RuleBook } from '../src/rules.mts';

const book: RuleBook = [{ from: '2000-01-01', rules: STANDARD_RULES }];

// Joined 2025-03-15, no probation date: accrual starts the month after joining.
const employee = { joinedOn: '2025-03-15', probationEndDate: null };

test('half-day threshold is 270 net minutes: 269 is a half day, 270 is not', () => {
  assert.equal(STANDARD_RULES.halfDayUnderMinutes, 270);
  assert.equal(isHalfDayShift(269, STANDARD_RULES), true);
  assert.equal(isHalfDayShift(270, STANDARD_RULES), false);
  assert.equal(isHalfDayShift(0, STANDARD_RULES), true);
  assert.equal(isHalfDayShift(null, STANDARD_RULES), false);
});

test('lifetime earned leave carries forward across years with no cap and adds the opening balance', () => {
  // 2026 full year = 12, 2027 to 31 March = 3.
  const life = lifetimeEarnedLeave({
    book,
    ...employee,
    asOfDate: '2027-03-31',
    carryFromYear: 2026,
    openingBalance: 2.5,
  });
  assert.deepEqual(
    { opening: life.opening, accrued: life.accrued, total: life.total },
    { opening: 2.5, accrued: 15, total: 17.5 },
  );
  // Years before carryFromYear do not count: 2025 (9 months) is excluded.
  assert.equal(
    lifetimeEarnedLeave({ book, ...employee, asOfDate: '2026-10-21', carryFromYear: 2026 }).accrued,
    9,
  );
  // Lifetime total may exceed the per-year entitlement: 9 (2025) + 9 (2026) = 18 > 15.
  assert.equal(
    lifetimeEarnedLeave({ book, ...employee, asOfDate: '2026-10-21', carryFromYear: 2025 }).accrued,
    18,
  );
});

test('the per-year accrual cap still applies to each carried-forward year', () => {
  const life = lifetimeEarnedLeave({
    book: [{ from: '2000-01-01', rules: { ...STANDARD_RULES, earnedDays: 10 } }],
    joinedOn: '2020-01-01',
    probationEndDate: null,
    asOfDate: '2027-03-31',
    carryFromYear: 2026,
  });
  assert.equal(life.accrued, 13); // min(10, 12) for 2026 + 3 for 2027
});

test('an inactive employee stops accruing at the last working date and is not re-counted in later years', () => {
  const life = lifetimeEarnedLeave({
    book,
    ...employee,
    asOfDate: '2027-03-31',
    carryFromYear: 2026,
    employmentStatus: 'INACTIVE',
    lastWorkingDate: '2026-06-30',
  });
  assert.equal(life.accrued, 6);
  assert.equal(life.reviewRequired, false);
  const unknown = lifetimeEarnedLeave({
    book,
    ...employee,
    asOfDate: '2026-10-21',
    carryFromYear: 2026,
    employmentStatus: 'INACTIVE',
    lastWorkingDate: null,
  });
  assert.equal(unknown.reviewRequired, true);
});

test('earned leave remaining subtracts used, encashed and pending leave plus pending encashment', () => {
  const balance = earnedLeaveBalance({
    book,
    ...employee,
    asOfDate: '2027-03-31',
    carryFromYear: 2026,
    openingBalance: 2.5,
    used: 2,
    encashed: 3,
    pendingLeave: 1,
    pendingEncashment: 1,
  });
  assert.equal(balance.opening, 2.5);
  assert.equal(balance.accrued, 15);
  assert.equal(balance.pending, 2);
  assert.equal(balance.remaining, 10.5); // 2.5 + 15 - 2 - 3 - 2
  assert.equal(
    earnedLeaveBalance({ book, ...employee, asOfDate: '2026-10-21', used: 100 }).remaining,
    0,
  );
});

test('leave balance summary: shared CL+SL pool, yearly floating/learning, interns have no earned leave', () => {
  const base = {
    book,
    ...employee,
    asOfDate: '2026-10-21',
    isIntern: false,
    carryFromYear: 2026,
    yearUsage: {
      'CASUAL:APPROVED': 2,
      'SICK:APPROVED': 1.5,
      'CASUAL:PENDING': 0.5,
      'FLOATING:APPROVED': 1,
    },
    casualSinceJoining: { used: 3.5, pending: 0.5 },
    earnedUsed: 2,
    earnedPending: 1,
    encashed: 0,
    encashmentPending: 0,
  };
  const summary = leaveBalanceSummary(base);
  assert.deepEqual(summary.casualSick, { entitlement: 8, used: 3.5, pending: 0.5, remaining: 4 });
  assert.deepEqual(summary.floating, { entitlement: 4, used: 1, pending: 0, remaining: 3 });
  assert.deepEqual(summary.learning, { entitlement: 8, used: 0, pending: 0, remaining: 8 });
  assert.equal(summary.earned.accrued, 9);
  assert.equal(summary.earned.remaining, 6); // 9 - 2 - 1
  const intern = leaveBalanceSummary({
    book,
    ...base,
    isIntern: true,
    joinedOn: '2026-07-26',
  });
  assert.equal(intern.earned.remaining, 0);
  assert.equal(intern.casualSick.entitlement, 3); // 2 completed months + 1
});

test("an intern's leave carries on over 1 January and stays at most 12 days in one year", () => {
  const intern = (asOfDate: string, joinedOn: string, used: number, usedThisYear: number) =>
    leaveBalanceSummary({
      book,
      asOfDate,
      isIntern: true,
      joinedOn,
      probationEndDate: null,
      yearUsage: { 'CASUAL:APPROVED': usedThisYear },
      casualSinceJoining: { used, pending: 0 },
      earnedUsed: 0,
      earnedPending: 0,
      encashed: 0,
      encashmentPending: 0,
    }).casualSick.remaining;
  // Joined 1 September, took 3 of 4 days: one is left on 31 December, and two on 1 January.
  assert.equal(intern('2026-12-31', '2026-09-01', 3, 3), 1);
  assert.equal(intern('2027-01-01', '2026-09-01', 3, 0), 2);
  // Nothing taken: the days stay.
  assert.equal(intern('2027-01-01', '2026-09-01', 0, 0), 5);
  // Accrual does not stop after a year of service.
  assert.equal(intern('2027-12-31', '2026-01-01', 12, 0), 12);
  assert.equal(intern('2027-12-31', '2026-01-01', 20, 8), 4);
  // 24 days earned and none taken, but no more than 12 in one year.
  assert.equal(intern('2027-12-31', '2026-01-01', 0, 0), 12);
  assert.equal(intern('2027-12-31', '2026-01-01', 5, 5), 7);
  // More taken than earned never shows below zero.
  assert.equal(intern('2027-01-01', '2026-12-01', 5, 0), 0);
});

// 2026-10-02 is a national holiday (Fri), 10-04 a Sunday. Times are UTC: 03:30Z = 09:00 IST.
const record = (
  date: string,
  checkIn: string,
  checkOut: string | null,
  extra: { status?: string; method?: string; lateReview?: LateReview } = {},
) => ({
  date,
  checkInAt: `${date} ${checkIn}`,
  checkOutAt: checkOut ? `${date} ${checkOut}` : null,
  status: extra.status ?? 'ON_TIME',
  checkInMethod: extra.method ?? 'GPS',
  lateReview: extra.lateReview ?? null,
});

test('attendance summary counts late, wfh, half days, half-day leave and absences', () => {
  const counts = summarizeAttendance({
    book,
    from: '2026-10-01',
    to: '2026-10-31', // clamped to today
    today: '2026-10-09',
    holidays: new Set(['2026-10-07']),
    records: [
      record('2026-10-01', '03:30:00', '12:30:00'), // net 510, full day
      record('2026-10-03', '04:15:00', '07:00:00', { status: 'LATE_ENTRY' }), // net 135, late + half
      record('2026-10-05', '03:30:00', '08:30:00', { method: 'WFH' }), // net 270, NOT a half day
      record('2026-10-06', '03:30:00', '08:29:00'), // net 269, half day
      record('2026-10-04', '03:30:00', '12:30:00'), // Sunday, not a scheduled workday
      record('2026-10-07', '03:30:00', '12:30:00'), // company holiday, not a scheduled workday
    ],
    leaves: [{ startDate: '2026-10-08', endDate: '2026-10-08', halfDay: 'FIRST' }],
  });
  assert.deepEqual(counts, {
    workingDays: 6, // 1, 3, 5, 6, 8, 9 (2 national holiday, 4 Sunday, 7 company holiday)
    present: 4,
    late: 1,
    wfh: 1,
    halfDays: 2,
    leaveDays: 0.5,
    absent: 0.5, // 8 Oct: half-day leave with no check-in; today (9 Oct) is never absent
    awaitingHr: 0,
  });
});

test('only a late check-in after 10:30, or 90 minutes after an approved start, goes to HR', () => {
  // 2026-10-08 is a Thursday. Times are UTC: 05:00Z = 10:30 IST.
  const at = (time: string, extra = {}) =>
    needsLateReview(
      {
        date: '2026-10-08',
        checkIn: `2026-10-08 ${time}`,
        status: 'LATE_ENTRY',
        ...extra,
      },
      book,
    );
  assert.equal(at('04:15:00'), false); // 9:45
  assert.equal(at('05:00:59'), false); // still 10:30 on the clock
  assert.equal(at('05:01:00'), true); // 10:31
  assert.equal(at('05:01:00', { status: 'ON_TIME' }), false);
  assert.equal(at('07:00:00', { approvedStart: '11:00:00' }), false); // 12:30
  assert.equal(at('07:01:00', { approvedStart: '11:00:00' }), true);
  assert.equal(
    needsLateReview(
      { date: '2026-10-04', checkIn: '2026-10-04 07:00:00', status: 'LATE_ENTRY' },
      book,
    ),
    false, // Sunday
  );
  assert.equal(at('05:01:00', { checkIn: '2026-10-08 19:00:00' }), true); // 00:30 the next day
});

test('approved work from home without a check-in is absent, once the morning has passed', () => {
  const day = { onLeave: false, remote: true, pastCutoff: true };
  assert.equal(statusWithoutCheckIn(day), 'ABSENT');
  assert.equal(statusWithoutCheckIn({ ...day, pastCutoff: false }), 'WFH');
  assert.equal(statusWithoutCheckIn({ ...day, onLeave: true }), 'ON_LEAVE');
  assert.equal(statusWithoutCheckIn({ ...day, remote: false, pastCutoff: false }), null);
});

test('an HR decision moves a late arrival from present to absent, once', () => {
  const day = (lateReview: LateReview, checkOut: string | null, halfDay?: 'FIRST' | 'SECOND') =>
    summarizeAttendance({
      book,
      from: '2026-10-08',
      to: '2026-10-08',
      today: '2026-10-09',
      records: [record('2026-10-08', '06:00:00', checkOut, { status: 'LATE_ENTRY', lateReview })],
      leaves: halfDay ? [{ startDate: '2026-10-08', endDate: '2026-10-08', halfDay }] : [],
    });
  const pick = ({ present, absent, halfDays, awaitingHr }: ReturnType<typeof day>) => [
    present,
    absent,
    halfDays,
    awaitingHr,
  ];
  assert.deepEqual(pick(day('PENDING', '13:00:00')), [1, 0, 0, 1]);
  assert.deepEqual(pick(day('LATE_ONLY', '13:00:00')), [1, 0, 0, 0]);
  assert.deepEqual(pick(day('HALF_DAY', '13:00:00')), [0.5, 0.5, 0, 0]);
  assert.deepEqual(pick(day('FULL_DAY', '13:00:00')), [0, 1, 0, 0]);
  // Worked under 4.5 hours: counted as short only when HR has not already taken it off.
  assert.deepEqual(pick(day('LATE_ONLY', '08:00:00')), [1, 0, 1, 0]);
  assert.deepEqual(pick(day('HALF_DAY', '08:00:00')), [0.5, 0.5, 0, 0]);
  // The other half is already on leave: the day never adds up to more than one.
  assert.deepEqual(pick(day('HALF_DAY', '08:00:00', 'SECOND')), [0, 0.5, 0, 0]);
  assert.deepEqual(pick(day('FULL_DAY', '08:00:00', 'SECOND')), [0, 0.5, 0, 0]);
});

test('an open shift is present but never a half day', () => {
  const counts = summarizeAttendance({
    book,
    from: '2026-10-08',
    to: '2026-10-08',
    today: '2026-10-09',
    records: [record('2026-10-08', '03:30:00', null)],
    leaves: [],
  });
  assert.equal(counts.present, 1);
  assert.equal(counts.halfDays, 0);
  assert.equal(counts.absent, 0);
});

test('absent excludes today, holidays, Sundays and days covered by approved leave', () => {
  const counts = summarizeAttendance({
    book,
    from: '2026-10-03',
    to: '2026-10-09',
    today: '2026-10-09',
    holidays: new Set(['2026-10-07']),
    records: [],
    leaves: [{ startDate: '2026-10-05', endDate: '2026-10-05', halfDay: null }],
  });
  // Workdays: 3 (Sat), 5, 6, 8, 9. Absent: 3, 6, 8 (5 is on leave, 9 is today).
  assert.equal(counts.workingDays, 5);
  assert.equal(counts.leaveDays, 1);
  assert.equal(counts.absent, 3);
  assert.equal(counts.present, 0);
});

test('a half-day leave with a check-in is not absent; leave is counted at 0.5', () => {
  const counts = summarizeAttendance({
    book,
    from: '2026-10-08',
    to: '2026-10-08',
    today: '2026-10-09',
    records: [record('2026-10-08', '03:30:00', '12:30:00')],
    leaves: [{ startDate: '2026-10-08', endDate: '2026-10-08', halfDay: 'SECOND' }],
  });
  assert.equal(counts.absent, 0);
  assert.equal(counts.leaveDays, 0.5);
});

test('leave for the morning explains a late arrival and a short day; leave for the afternoon only the short day', () => {
  const day = (halfDay: 'FIRST' | 'SECOND' | null) =>
    summarizeAttendance({
      book,
      from: '2026-10-08',
      to: '2026-10-08',
      today: '2026-10-09',
      // 13:30 to 18:00 in India.
      records: [{ ...record('2026-10-08', '08:00:00', '12:30:00'), status: 'LATE_ENTRY' }],
      leaves: halfDay ? [{ startDate: '2026-10-08', endDate: '2026-10-08', halfDay }] : [],
    });
  assert.deepEqual([day('FIRST').late, day('FIRST').halfDays], [0, 0]);
  assert.deepEqual([day('SECOND').late, day('SECOND').halfDays], [1, 0]);
  assert.deepEqual([day(null).late, day(null).halfDays], [1, 1]);
  assert.deepEqual([day('FIRST').present, day('FIRST').leaveDays], [0.5, 0.5]);
});

test('attendance counting starts at the joining date and ignores leave beyond today', () => {
  const counts = summarizeAttendance({
    book,
    from: '2026-10-01',
    to: '2026-10-31',
    today: '2026-10-09',
    joinedOn: '2026-10-08',
    records: [],
    leaves: [{ startDate: '2026-10-09', endDate: '2026-10-20', halfDay: null }],
  });
  assert.equal(counts.workingDays, 2); // 8 and 9 Oct
  assert.equal(counts.absent, 1); // 8 Oct only
  assert.equal(counts.leaveDays, 1); // 9 Oct only; 10 Oct onwards is after today
});

test('migration 017 adds the opening balance, half-day column, carry-forward setting and cancels fake encashment rows', () => {
  const sql = fs.readFileSync(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../migrations/017_leave_carry_forward_and_half_days.sql',
    ),
    'utf8',
  );
  assert.match(sql, /el_opening_balance DECIMAL\(6,2\) NOT NULL DEFAULT 0/);
  assert.match(sql, /half_day ENUM\(''FIRST'',''SECOND''\) NULL/);
  assert.match(sql, /'leave_el_carry_from_year', '2026'/);
  assert.match(sql, /SET status = 'CANCELLED'[\s\S]*Approved Earned Leave Encashment/);
  // The migration runner splits statements on semicolons and tracks quotes without
  // understanding comments, so comments must contain neither.
  for (const line of sql.split('\n').filter((l) => l.trimStart().startsWith('--')))
    assert.doesNotMatch(line, /[;'"`]/, `comment breaks the migration splitter: ${line}`);
});
