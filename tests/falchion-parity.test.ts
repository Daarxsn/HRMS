import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { answersFor } from '../server/src/ask-hr.mts';
import { planBreaks } from '../server/src/leave-planner.mts';
import { buildMonth, payrollCsv } from '../server/src/months.mts';
import * as policy from '../server/src/policy.mts';
import { STANDARD_RULES, type RuleBook } from '../server/src/rules.mts';

const book: RuleBook = [{ from: '2000-01-01', rules: STANDARD_RULES }];

// What Falchion Xeniaa's rules gave on 31 December 2026, before rules could be changed. The file was
// written by the old code. Never write it again to make this test pass: a difference means that
// somebody's leave, attendance or pay would change.
const recorded = JSON.parse(
  fs.readFileSync(new URL('./fixtures/falchion-parity.json', import.meta.url), 'utf8'),
);

const next = (date: string, n = 1) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const range = (from: string, to: string) => {
  const dates: string[] = [];
  for (let d = from; d <= to; d = next(d)) dates.push(d);
  return dates;
};
const days = range('2026-01-01', '2027-12-31');
const monthEnds = days.filter((d) => next(d).endsWith('-01'));
const holidays = new Set(['2026-05-01', '2026-11-09', '2027-04-14', '2027-10-29']);

const people = [
  { id: 'employee', joined: '2025-03-15', probation: '2025-07-15' },
  { id: 'intern', joined: '2026-06-10', probation: null, intern: true },
  { id: 'probation', joined: '2026-10-05', probation: '2027-02-05' },
  { id: 'leaver', joined: '2024-01-08', probation: '2024-05-08', left: '2027-03-19' },
  { id: 'joined2020', joined: '2020-07-01', probation: '2020-11-01', opening: 12.5 },
  { id: 'nodate', joined: null, probation: null },
];

/** A made-up but fixed two years of attendance, with every kind of day in it. */
const records = days.flatMap((date, i) => {
  if (i % 11 === 5) return [];
  const minutes = [205, 239, 240, 241, 300, 301, 330, 150][i % 8]; // UTC, so 8:55 am to 11 am
  const at = (m: number) => new Date(Date.parse(`${date}T00:00:00Z`) + m * 60000).toISOString();
  const worked = [540, 299, 300, 301, 480, 620][i % 6];
  const checkIn = at(minutes);
  const status = policy.attendanceStatus(
    new Date(checkIn),
    i % 13 === 0 ? '10:15' : null,
    STANDARD_RULES,
  );
  const waits = policy.needsLateReview(
    { date, checkIn: new Date(checkIn), status, approvedStart: i % 13 === 0 ? '10:15' : null },
    book,
  );
  const lateReview = waits
    ? (['PENDING', 'HALF_DAY', 'FULL_DAY', 'LATE_ONLY'] as const)[Math.floor(i / 8) % 4]
    : null;
  return [
    {
      date,
      checkInAt: checkIn,
      checkOutAt: i % 17 === 3 ? null : at(minutes + worked),
      status,
      checkInMethod: i % 9 === 0 ? 'WFH' : 'WIFI',
      lateReview,
    },
  ];
});
const leaves = [
  { startDate: '2026-04-28', endDate: '2026-05-05' },
  { startDate: '2026-12-29', endDate: '2027-01-02' },
  { startDate: '2027-02-10', endDate: '2027-02-10', halfDay: 'FIRST' as const },
  { startDate: '2027-06-16', endDate: '2027-06-16', halfDay: 'SECOND' as const },
];
const usage = {
  'CASUAL:APPROVED': 2.5,
  'SICK:APPROVED': 1,
  'SICK:PENDING': 1,
  'FLOATING:APPROVED': 1,
  'LEARNING:PENDING': 2,
};

function balances(p: (typeof people)[number], asOfDate: string) {
  return policy.leaveBalanceSummary({
    asOfDate,
    isIntern: Boolean(p.intern),
    joinedOn: p.joined,
    probationEndDate: p.probation,
    employmentStatus: p.left && asOfDate > p.left ? 'INACTIVE' : 'ACTIVE',
    lastWorkingDate: p.left ?? null,
    book,
    carryFromYear: 2026,
    openingBalance: p.opening ?? 0,
    yearUsage: usage,
    casualSinceJoining: { used: 5.5, pending: 1 },
    earnedUsed: 3,
    earnedPending: 1,
    encashed: 2,
    encashmentPending: 0,
  });
}

const facts = (intern: boolean) => ({
  today: '2026-12-31',
  rules: STANDARD_RULES,
  settings: {
    standard_start: '09:00',
    standard_end: '18:00',
    late_threshold: '09:30',
    fixed_lunch_minutes: '30',
    geofence_meters: '80',
    wfh_monthly_cap: '4',
    leave_casual_sl_entitlement: '8',
    leave_earned_entitlement: '15',
    leave_floating_entitlement: '4',
    leave_el_max_carry_forward: '30',
  },
  intern,
  wfhEnabled: true,
  wfhThisMonth: 1,
  joinedOn: '2026-06-10',
  probationEnd: '2026-10-10',
  tenureMonths: 6,
  manager: 'Om Example',
  balances: ['CASUAL', 'SICK', 'EARNED', 'FLOATING', 'LEARNING'].map((type) => ({
    type,
    entitlement: 8,
    accrued: 8,
    used: 0,
    pending: 0,
    remaining: 5,
    reviewRequired: false,
  })),
  holidays: [{ date: '2027-01-26', name: 'Republic Day', kind: 'FIXED' }],
  learningLeft: 9000,
  policies: [],
});

function month(name: string) {
  const { from, to } = { from: `${name}-01`, to: monthEnds.find((d) => d.startsWith(name))! };
  return buildMonth(
    name,
    {
      people: people.map((p) => ({
        id: p.id,
        employee_code: p.id,
        full_name: p.id,
        role: p.intern ? 'INTERN' : 'EMPLOYEE',
        works_as: null,
        status: p.left && p.left < from ? 'INACTIVE' : 'ACTIVE',
        joined_on: p.joined,
        created_at: '2026-01-01 00:00:00',
      })),
      records: people.flatMap((p) =>
        records
          .filter((r) => r.date >= from && r.date <= to)
          .map((r) => ({
            employee_id: p.id,
            attendance_date: r.date,
            check_in_at: r.checkInAt,
            check_out_at: r.checkOutAt,
            status: r.status,
            check_in_method: r.checkInMethod,
            late_review: r.lateReview,
          })),
      ),
      leaves: [],
      corrections: [],
      holidays: [...holidays],
      lastWorking: new Map([['leaver', '2027-03-19']]),
      confirmations: [],
      startsOn: '2026-12-31',
    },
    next(to),
    book,
  );
}

function measure() {
  return {
    workdays: days.filter((d) => policy.isScheduledWorkday(d, book, holidays)),
    checkInBlocked: days.filter((d) => !policy.isAttendanceAllowed(d, book, holidays)),
    leaveDays: days
      .filter((_, i) => i % 5 === 0)
      .flatMap((d) =>
        [0, 1, 6, 13, 40].map((n) => policy.workingDaysInclusive(d, next(d, n), book, holidays)),
      ),
    records: records.map((r) => `${r.date} ${r.status} ${r.lateReview}`),
    absentAfter: ['09:29', '10:30', '10:31', '11:45', '11:46'].map((time) => [
      policy.hasPassedAbsenceCutoff(time, null, STANDARD_RULES),
      policy.hasPassedAbsenceCutoff(time, '10:15', STANDARD_RULES),
    ]),
    shortDays: [0, 269, 270, 271].map((n) => policy.isHalfDayShift(n, STANDARD_RULES)),
    probation: ['2026-10-31', '2027-01-15', '2027-08-31'].map((d) =>
      policy.probationAfter(d, book),
    ),
    encash: people.map((p) =>
      monthEnds.map((d) =>
        policy.isEligibleForLeaveEncashment(p.joined, 1, STANDARD_RULES, `${d} 06:00:00`),
      ),
    ),
    balances: people.map((p) => monthEnds.map((d) => balances(p, d))),
    attendance: people.map((p) =>
      monthEnds.map((to) =>
        policy.summarizeAttendance({
          from: `${to.slice(0, 7)}-01`,
          to,
          today: '2027-11-17',
          joinedOn: p.joined,
          lastWorkingDate: p.left,
          holidays,
          records,
          leaves,
          book,
        }),
      ),
    ),
    payroll: ['2026-12', '2027-01', '2027-03', '2027-04'].map((m) =>
      payrollCsv(m, month(m).people),
    ),
    planner: planBreaks({
      book,
      from: '2027-01-01',
      to: '2027-12-31',
      holidays: [
        { date: '2027-04-14', name: 'Company day', kind: 'FIXED' },
        { date: '2027-10-29', name: 'Diwali', kind: 'FLOATING' },
      ],
      taken: new Map([['2027-08-14', 'EARNED']]),
      blocked: new Set(['2027-01-25']),
      balances: new Map([[2027, { casual: 8, earned: 12, floating: 4 }]]),
    }),
    askHr: [false, true].map((intern) => answersFor(facts(intern))),
  };
}

describe('Falchion Xeniaa’s own rules', () => {
  const now = JSON.parse(JSON.stringify(measure()));
  for (const part of Object.keys(recorded))
    it(`give the same ${part} as before`, () => expect(now[part]).toEqual(recorded[part]));
  it('are compared in full', () => expect(Object.keys(now)).toEqual(Object.keys(recorded)));
});
