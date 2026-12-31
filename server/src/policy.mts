import net from 'node:net';
import { company } from './company.mts';

/** The clock the company works by. "India" in the names below means this one. */
export const TIME_ZONE = company.timeZone;
export const POLICY = Object.freeze({
  geofenceMeters: 80,
  standardStart: '09:00',
  standardEnd: '18:00',
  lateThreshold: '09:30',
  fixedLunchMinutes: 30,
  weeklyWorkDays: [1, 2, 3, 4, 5, 6],
  leaveEntitlements: { CASUAL: 8, SICK: 8, EARNED: 15, FLOATING: 4 },
  earnedLeaveMonthlyAccrual: 1,
  // First calendar year whose unused Earned Leave carries forward (system setting leave_el_carry_from_year).
  elCarryFromYear: 2026,
  learningAnnualDays: 8,
  // A completed shift with fewer net worked minutes than this (4.5 h) counts as a half day.
  halfDayMinNetMinutes: 270,
  wfhTypicalMonthlyCap: 4,
  gpsMaxAccuracyMeters: 100,
});

export function indiaParts(date: Date | string = new Date()) {
  const instant =
    typeof date === 'string' ? new Date(`${date.replace(' ', 'T').replace(/Z$/, '')}Z`) : date;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  return Object.fromEntries(
    parts.filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]),
  );
}
export const indiaDate = (date = new Date()) => {
  const p = indiaParts(date);
  return `${p.year}-${p.month}-${p.day}`;
};
export const indiaTime = (date = new Date()) => {
  const p = indiaParts(date);
  return `${p.hour}:${p.minute}:${p.second}`;
};
/** How far a zone's clock is ahead of UTC at a moment, in milliseconds. */
function zoneOffset(instant: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(instant);
  const of = (type: string) => Number(parts.find((part) => part.type === type)!.value);
  const shown = Date.UTC(
    of('year'),
    of('month') - 1,
    of('day'),
    of('hour'),
    of('minute'),
    of('second'),
  );
  return shown - Math.floor(instant / 1000) * 1000;
}

/**
 * The moment a clock in the zone shows this date and time (YYYY-MM-DD and HH:MM). The same code is in
 * client/src/lib/zone.ts: change both.
 */
export function instantAt(date: string, time: string, timeZone: string = TIME_ZONE): Date {
  const wall = Date.parse(`${date}T${time.length === 5 ? `${time}:00` : time}Z`);
  // The offset depends on the moment and the moment on the offset. The second look settles it when
  // the clocks change in between.
  const near = wall - zoneOffset(wall, timeZone);
  return new Date(wall - zoneOffset(near, timeZone));
}

/** Minutes the company's clock is ahead of UTC today, for SQL, which has no table of time zones. */
export const offsetMinutes = () => Math.round(zoneOffset(Date.now(), TIME_ZONE) / 60000);

export function nationalHolidayDates(year) {
  return [
    [1, 26],
    [8, 15],
    [10, 2],
  ].map(
    ([month, day]) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
  );
}
export function isScheduledWorkday(date, companyHolidayDates = new Set()) {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return (
    day !== 0 &&
    !companyHolidayDates.has(date) &&
    !nationalHolidayDates(Number(date.slice(0, 4))).includes(date)
  );
}

// Attendance can be recorded on any calendar day. The only blocked dates are
// fixed company holidays and the fixed national holidays defined by policy.
// Floating holidays are intentionally absent from the fixedHolidayDates set.
export function isAttendanceAllowed(date, fixedHolidayDates = new Set()) {
  return (
    !fixedHolidayDates.has(date) && !nationalHolidayDates(Number(date.slice(0, 4))).includes(date)
  );
}
export function normalizeClientIp(value) {
  let ip = String(value || '').trim();
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  return ip;
}
export function parseOfficeNetworkIps(value) {
  return [
    ...new Set(
      String(value || '')
        .split(/[;,]/)
        .map(normalizeClientIp)
        .filter((ip) => net.isIP(ip)),
    ),
  ];
}
export function isOfficeNetworkIpAllowed(clientIp, configuredIps) {
  const candidate = normalizeClientIp(clientIp);
  return parseOfficeNetworkIps(configuredIps).includes(candidate);
}
export function minutesOfTime(value) {
  const [hour, minute] = String(value).split(':').map(Number);
  return hour * 60 + minute;
}
export function distanceMeters(lat1, lon1, lat2, lon2) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const earth = 6371000;
  const dLat = radians(lat2 - lat1);
  const dLon = radians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * earth * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
export function workingDaysInclusive(from, to, holidays = new Set()) {
  const start = new Date(`${from}T12:00:00Z`);
  const end = new Date(`${to}T12:00:00Z`);
  let days = 0;
  for (const d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const key = d.toISOString().slice(0, 10);
    if (d.getUTCDay() !== 0 && !holidays.has(key)) days += 1;
  }
  return days;
}
export function elapsedMinutes(start, end) {
  const parse = (value) =>
    value instanceof Date
      ? value.getTime()
      : new Date(
          value instanceof String || typeof value === 'string'
            ? `${String(value).replace(' ', 'T').replace(/Z$/, '')}Z`
            : value,
        ).getTime();
  const minutes = (parse(end) - parse(start)) / 60000;
  return Number.isFinite(minutes) ? Math.max(0, Math.round(minutes)) : 0;
}
export function netWorkedMinutes(
  start: any,
  end: any,
  fixedLunchMinutes: number = POLICY.fixedLunchMinutes,
) {
  return Math.max(0, elapsedMinutes(start, end) - fixedLunchMinutes);
}
export function attendanceStatus(
  checkIn,
  approvedStart,
  lateThreshold: string = POLICY.lateThreshold,
) {
  const local = indiaParts(checkIn);
  const threshold = minutesOfTime(approvedStart || lateThreshold);
  const checkedAt = Number(local.hour) * 60 + Number(local.minute) + Number(local.second) / 60;
  return (approvedStart ? checkedAt <= threshold : checkedAt < threshold)
    ? 'ON_TIME'
    : 'LATE_ENTRY';
}
export function expectedShiftStart(approvedStart) {
  return approvedStart || POLICY.standardStart;
}

export function hasPassedAbsenceCutoff(
  currentTime: string,
  scheduledStart: string | null | undefined,
  graceMinutes = 90,
) {
  const [hour, minute, second = 0] = String(currentTime).split(':').map(Number);
  if (![hour, minute, second].every(Number.isFinite)) return false;
  const grace = Number.isFinite(graceMinutes) ? Math.max(0, Math.round(graceMinutes)) : 90;
  const cutoffMinutes = minutesOfTime(scheduledStart || POLICY.standardStart) + grace;
  return hour * 60 + minute + second / 60 > cutoffMinutes;
}

/**
 * What a workday with no check-in shows as; null while it is still too early to say. Approved work from
 * home does not excuse it: people working from home check in too, so the day is absent without one.
 */
export function statusWithoutCheckIn(day: {
  onLeave: boolean;
  remote: boolean;
  pastCutoff: boolean;
}): 'ON_LEAVE' | 'ABSENT' | 'WFH' | null {
  if (day.onLeave) return 'ON_LEAVE';
  if (day.pastCutoff) return 'ABSENT';
  return day.remote ? 'WFH' : null;
}

/** What HR made of a very late check-in. PENDING until they decide. */
export type LateReview = 'PENDING' | 'HALF_DAY' | 'FULL_DAY' | 'LATE_ONLY';

/**
 * Whether HR has to decide what a check-in counts as: it was late and came after the absence cutoff
 * (10:30, or 90 minutes after an approved later start). Extra work on a Sunday never does.
 */
export function needsLateReview(c: {
  date: string;
  checkIn: Date | string;
  status: string;
  approvedStart?: string | null;
}): boolean {
  if (c.status !== 'LATE_ENTRY' || !isScheduledWorkday(c.date)) return false;
  const at = indiaParts(c.checkIn);
  // A night shift corrected to the following day is past any cutoff.
  if (`${at.year}-${at.month}-${at.day}` > c.date) return true;
  return hasPassedAbsenceCutoff(`${at.hour}:${at.minute}`, c.approvedStart);
}

export function earnedLeaveAccrualForEmployment(
  asOfDate: string,
  joinedOn: string | null | undefined,
  probationEndDate: string | null | undefined,
  employmentStatus: string | null | undefined,
  lastWorkingDate: string | null | undefined,
  entitlement = POLICY.leaveEntitlements.EARNED,
) {
  const status = String(employmentStatus || 'ACTIVE').toUpperCase();
  const validLastWorkingDate = /^\d{4}-\d{2}-\d{2}$/.test(
    String(lastWorkingDate || '').slice(0, 10),
  )
    ? String(lastWorkingDate).slice(0, 10)
    : '';
  if (status !== 'INACTIVE') {
    return {
      accrued: earnedLeaveAccrual(asOfDate, joinedOn, probationEndDate, entitlement),
      reviewRequired: false,
      accrualAsOf: asOfDate,
    };
  }
  if (!validLastWorkingDate) {
    return {
      accrued: earnedLeaveAccrual(asOfDate, joinedOn, probationEndDate, entitlement),
      reviewRequired: true,
      accrualAsOf: null,
    };
  }
  const accrualAsOf = validLastWorkingDate < asOfDate ? validLastWorkingDate : asOfDate;
  return {
    accrued: earnedLeaveAccrual(accrualAsOf, joinedOn, probationEndDate, entitlement),
    reviewRequired: false,
    accrualAsOf,
  };
}

export function earnedLeaveAccrual(
  asOfDate: string,
  joinedOn: string | null | undefined,
  probationEndDate: string | null | undefined,
  entitlement = POLICY.leaveEntitlements.EARNED,
) {
  const accrualStart = String(probationEndDate || joinedOn || '').slice(0, 10);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(asOfDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(accrualStart) ||
    accrualStart > asOfDate
  )
    return 0;
  const year = Number(asOfDate.slice(0, 4));
  const month = Number(asOfDate.slice(5, 7));
  const day = Number(asOfDate.slice(8, 10));
  const startYear = Number(accrualStart.slice(0, 4));
  const startMonth = Number(accrualStart.slice(5, 7));
  const firstEligibleMonth = startYear < year ? 1 : startYear > year ? 13 : startMonth + 1;
  const lastAccrualMonth = day === new Date(year, month, 0).getDate() ? month : month - 1;
  const cap = Number.isFinite(entitlement)
    ? Math.max(0, entitlement)
    : POLICY.leaveEntitlements.EARNED;
  return Math.max(0, Math.min(cap, lastAccrualMonth - firstEligibleMonth + 1));
}

export function isBirthdayToday(
  dateOfBirth: string | Date | null | undefined,
  asOf: Date | string = new Date(),
): boolean {
  if (!dateOfBirth) return false;
  const dobStr =
    typeof dateOfBirth === 'string'
      ? dateOfBirth.slice(0, 10)
      : dateOfBirth.toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dobStr)) return false;
  const p = indiaParts(asOf);
  const dobMonthDay = dobStr.slice(5, 10);
  const todayMonthDay = `${p.month}-${p.day}`;
  return dobMonthDay === todayMonthDay;
}

export function calculateTenureMonths(
  joinedOn: string | Date | null | undefined,
  asOf: Date | string = new Date(),
): number {
  if (!joinedOn) return 0;
  const joinStr =
    typeof joinedOn === 'string' ? joinedOn.slice(0, 10) : joinedOn.toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(joinStr)) return 0;
  const p = indiaParts(asOf);
  const joinYear = Number(joinStr.slice(0, 4));
  const joinMonth = Number(joinStr.slice(5, 7));
  const joinDay = Number(joinStr.slice(8, 10));
  const currentYear = Number(p.year);
  const currentMonth = Number(p.month);
  const currentDay = Number(p.day);

  let months = (currentYear - joinYear) * 12 + (currentMonth - joinMonth);
  if (currentDay < joinDay) {
    months -= 1;
  }
  return Math.max(0, months);
}

export function isEligibleForLeaveEncashment(
  joinedOn: string | Date | null | undefined,
  earnedBalance: number,
  asOf: Date | string = new Date(),
): boolean {
  return calculateTenureMonths(joinedOn, asOf) >= 12 && Number(earnedBalance) >= 1;
}

export function internLeaveEntitlement(
  joinedOn: string | Date | null | undefined,
  asOf: Date | string = new Date(),
  /** Days taken or asked for since joining that fall in other calendar years. */
  otherYears = 0,
): number {
  if (!joinedOn) return 1;
  const tenureMonths = calculateTenureMonths(joinedOn, asOf);
  // Interns accrue leave at 1 day per month worked, min 1 day upon joining. The balance carries on
  // over 1 January: every day taken since joining counts against it. At most 12 days fall in one
  // calendar year, so days that belong to other years do not use up this year's 12.
  return Math.max(1, Math.min(12 + otherYears, tenureMonths + 1));
}

export function getCalendarQuarter(dateStr: string): number {
  const month = Number(dateStr.slice(5, 7));
  return Math.floor((month - 1) / 3) + 1;
}

// ---------------------------------------------------------------------------
// Leave balances and attendance counts. Pure functions (no DB): callers fetch the
// aggregates, these decide the numbers, so the employee balance and the admin
// summary can never disagree.
// ---------------------------------------------------------------------------

const round2 = (value: number) => Math.round(value * 100) / 100;
const asDays = (value: unknown) => {
  const days = Number(value);
  return Number.isFinite(days) ? days : 0;
};

/** True for a completed shift whose net worked minutes (after lunch) are below the half-day threshold. */
export function isHalfDayShift(netMinutes: number | null | undefined): boolean {
  return Number.isFinite(netMinutes) && Number(netMinutes) < POLICY.halfDayMinNetMinutes;
}

type EarnedLeaveInput = {
  asOfDate: string;
  joinedOn: string | null | undefined;
  probationEndDate: string | null | undefined;
  employmentStatus?: string | null;
  lastWorkingDate?: string | null;
  entitlement?: number;
  /** First calendar year whose unused days carry forward. */
  carryFromYear?: number;
  /** Days carried in from before the system. */
  openingBalance?: number;
  /** Ceiling on the carried total (opening + accrued). 0 or absent means no ceiling. */
  maxCarryForward?: number;
};

/**
 * Lifetime Earned Leave: opening balance plus the per-year accrual (1/month after probation,
 * capped per calendar year) for every year from carryFromYear through the as-of year.
 * `accrued` excludes the opening balance; `total` is opening + accrued.
 */
export function lifetimeEarnedLeave(input: EarnedLeaveInput) {
  const currentYear = Number(input.asOfDate.slice(0, 4));
  let accrued = 0;
  let reviewRequired = false;
  let accrualAsOf: string | null = input.asOfDate;
  for (let year = input.carryFromYear ?? POLICY.elCarryFromYear; year <= currentYear; year += 1) {
    const isCurrentYear = year === currentYear;
    const result = earnedLeaveAccrualForEmployment(
      isCurrentYear ? input.asOfDate : `${year}-12-31`,
      input.joinedOn,
      input.probationEndDate,
      input.employmentStatus,
      input.lastWorkingDate,
      input.entitlement,
    );
    if (result.reviewRequired) reviewRequired = true;
    if (isCurrentYear) accrualAsOf = result.accrualAsOf;
    // A last working date in an earlier year stops accrual: the helper would otherwise
    // report that earlier year's total again for every later year.
    if (!result.accrualAsOf || result.accrualAsOf.startsWith(String(year)))
      accrued += result.accrued;
  }
  const opening = Math.max(0, asDays(input.openingBalance));
  // Earned Leave accumulates across years, so without a ceiling the balance grows without bound
  // (a 2020 joiner reaches 60 days by 2030) and the submit check validates against that number.
  const uncapped = round2(opening + accrued);
  const cap = Number(input.maxCarryForward);
  const total = Number.isFinite(cap) && cap > 0 ? Math.min(round2(cap), uncapped) : uncapped;
  return {
    opening,
    accrued,
    total,
    cappedAt: total < uncapped ? round2(cap) : null,
    reviewRequired,
    accrualAsOf,
  };
}

/** Earned Leave position: remaining = max(0, opening + accrued - used - encashed - pending). */
export function earnedLeaveBalance(
  input: EarnedLeaveInput & {
    used?: number;
    encashed?: number;
    pendingLeave?: number;
    pendingEncashment?: number;
  },
) {
  const life = lifetimeEarnedLeave(input);
  const used = asDays(input.used);
  const encashed = asDays(input.encashed);
  const pending = round2(asDays(input.pendingLeave) + asDays(input.pendingEncashment));
  return {
    opening: life.opening,
    accrued: life.accrued,
    used,
    encashed,
    pending,
    remaining: Math.max(0, round2(life.total - used - encashed - pending)),
    reviewRequired: life.reviewRequired,
    accrualAsOf: life.accrualAsOf,
  };
}

/** Days within the current calendar year keyed `${leave_type}:${status}`, e.g. 'CASUAL:APPROVED'. */
export type LeaveUsage = Record<string, number>;

/**
 * Every leave pool for one employee as of `asOfDate`. CL and SL share one pool, which starts again
 * each calendar year for employees and carries on from the joining date for interns; Floating and
 * Learning reset each calendar year; Earned Leave carries forward (see lifetimeEarnedLeave).
 */
export function leaveBalanceSummary(input: {
  asOfDate: string;
  isIntern: boolean;
  joinedOn: string | null | undefined;
  probationEndDate: string | null | undefined;
  employmentStatus?: string | null;
  lastWorkingDate?: string | null;
  casualSlEntitlement?: number;
  earnedEntitlement?: number;
  floatingEntitlement?: number;
  carryFromYear?: number;
  openingBalance?: number;
  /** Ceiling on carried Earned Leave; 0 or absent means no ceiling. */
  maxCarryForward?: number;
  yearUsage: LeaveUsage;
  /** Casual and sick days since joining, every year together. Only interns are measured by it. */
  casualSinceJoining: { used: number; pending: number };
  /** Approved / pending EARNED leave days with a start year on or after carryFromYear. */
  earnedUsed: number;
  earnedPending: number;
  /** Approved / pending encashment days created on or after carryFromYear. */
  encashed: number;
  encashmentPending: number;
}) {
  const usage = (type: string, status: string) => asDays(input.yearUsage[`${type}:${status}`]);
  const pool = (entitlement: number, used: number, pending: number) => ({
    entitlement,
    used,
    pending,
    remaining: Math.max(0, round2(entitlement - used - pending)),
  });
  const casualYear = {
    used: usage('CASUAL', 'APPROVED') + usage('SICK', 'APPROVED'),
    pending: usage('CASUAL', 'PENDING') + usage('SICK', 'PENDING'),
  };
  // An intern's leave does not start again each year, so all of it is counted.
  const casual = input.isIntern
    ? {
        used: asDays(input.casualSinceJoining.used),
        pending: asDays(input.casualSinceJoining.pending),
      }
    : casualYear;
  const otherYears = casual.used + casual.pending - casualYear.used - casualYear.pending;
  const casualEntitlement = input.isIntern
    ? internLeaveEntitlement(input.joinedOn, input.asOfDate, Math.max(0, otherYears))
    : (input.casualSlEntitlement ?? POLICY.leaveEntitlements.CASUAL);
  const earnedEntitlement = input.isIntern
    ? 0
    : (input.earnedEntitlement ?? POLICY.leaveEntitlements.EARNED);
  const earned = input.isIntern
    ? {
        opening: 0,
        accrued: 0,
        used: asDays(input.earnedUsed),
        encashed: asDays(input.encashed),
        pending: round2(asDays(input.earnedPending) + asDays(input.encashmentPending)),
        remaining: 0,
        reviewRequired: false,
        accrualAsOf: input.asOfDate as string | null,
      }
    : earnedLeaveBalance({
        asOfDate: input.asOfDate,
        joinedOn: input.joinedOn,
        probationEndDate: input.probationEndDate,
        employmentStatus: input.employmentStatus,
        lastWorkingDate: input.lastWorkingDate,
        entitlement: earnedEntitlement,
        carryFromYear: input.carryFromYear,
        openingBalance: input.openingBalance,
        maxCarryForward: input.maxCarryForward,
        used: input.earnedUsed,
        encashed: input.encashed,
        pendingLeave: input.earnedPending,
        pendingEncashment: input.encashmentPending,
      });
  return {
    earned: { entitlement: earnedEntitlement, ...earned },
    casualSick: pool(casualEntitlement, casual.used, casual.pending),
    floating: pool(
      input.floatingEntitlement ?? POLICY.leaveEntitlements.FLOATING,
      usage('FLOATING', 'APPROVED'),
      usage('FLOATING', 'PENDING'),
    ),
    learning: pool(
      POLICY.learningAnnualDays,
      usage('LEARNING', 'APPROVED'),
      usage('LEARNING', 'PENDING'),
    ),
  };
}

function datesBetween(from: string, to: string): string[] {
  const dates: string[] = [];
  for (
    const day = new Date(`${from}T12:00:00Z`), end = new Date(`${to}T12:00:00Z`);
    day <= end;
    day.setUTCDate(day.getUTCDate() + 1)
  )
    dates.push(day.toISOString().slice(0, 10));
  return dates;
}

export type AttendanceDay = {
  date: string;
  checkInAt: string | Date | null;
  checkOutAt: string | Date | null;
  status: string | null;
  checkInMethod: string | null;
  lateReview?: LateReview | null;
};
export type ApprovedLeaveSpan = {
  startDate: string;
  endDate: string;
  halfDay?: 'FIRST' | 'SECOND' | null;
};

/**
 * Attendance counts for [from, to] (to is clamped to today, from to the joining date and `to`
 * to the last working date). Only scheduled workdays count: Mon-Sat minus company and national holidays.
 * `absent` is a workday strictly before today with no check-in, less any approved leave covering it
 * (a half-day leave with no check-in is 0.5 absent). A late arrival HR made a half or full day off
 * moves that much from present to absent, and is then not also counted as a short half day.
 * `awaitingHr` is how many late arrivals still have no decision; they count as present until then.
 */
export function summarizeAttendance(input: {
  from: string;
  to: string;
  today: string;
  joinedOn?: string | null;
  lastWorkingDate?: string | null;
  holidays?: Set<string>;
  records: AttendanceDay[];
  leaves: ApprovedLeaveSpan[];
  lunchMinutes?: number;
}) {
  const holidays = input.holidays ?? new Set<string>();
  const joined = String(input.joinedOn || '').slice(0, 10);
  const lastWorking = String(input.lastWorkingDate || '').slice(0, 10);
  const start = /^\d{4}-\d{2}-\d{2}$/.test(joined) && joined > input.from ? joined : input.from;
  let end = input.to < input.today ? input.to : input.today;
  if (/^\d{4}-\d{2}-\d{2}$/.test(lastWorking) && lastWorking < end) end = lastWorking;
  const counts = {
    workingDays: 0,
    present: 0,
    late: 0,
    wfh: 0,
    halfDays: 0,
    leaveDays: 0,
    absent: 0,
    awaitingHr: 0,
  };
  if (start > end) return counts;

  const leaveByDate = new Map<string, number>();
  const morningsOff = new Set<string>();
  for (const leave of input.leaves) {
    const first = leave.startDate > start ? leave.startDate : start;
    const last = leave.endDate < end ? leave.endDate : end;
    if (first > last) continue;
    for (const date of datesBetween(first, last)) {
      leaveByDate.set(date, Math.min(1, (leaveByDate.get(date) ?? 0) + (leave.halfDay ? 0.5 : 1)));
      if (leave.halfDay === 'FIRST') morningsOff.add(date);
    }
  }
  const checkedIn = new Map(
    input.records.filter((record) => record.checkInAt).map((record) => [record.date, record]),
  );
  const lunch = input.lunchMinutes ?? POLICY.fixedLunchMinutes;
  for (const date of datesBetween(start, end)) {
    if (!isScheduledWorkday(date, holidays)) continue;
    counts.workingDays += 1;
    const leave = leaveByDate.get(date) ?? 0;
    counts.leaveDays += leave;
    const record = checkedIn.get(date);
    if (record) {
      // Net out any approved leave on this date so present + leave + absent never exceeds 1.
      const off = Math.min(
        1 - leave,
        record.lateReview === 'FULL_DAY' ? 1 : record.lateReview === 'HALF_DAY' ? 0.5 : 0,
      );
      counts.present += 1 - leave - off;
      counts.absent += off;
      if (record.lateReview === 'PENDING') counts.awaitingHr += 1;
      // Someone on leave for the morning is expected to arrive later.
      if (record.status === 'LATE_ENTRY' && !morningsOff.has(date)) counts.late += 1;
      if (record.checkInMethod === 'WFH') counts.wfh += 1;
      if (
        !off &&
        !leave && // Half a day of leave already accounts for the short day.
        record.checkOutAt &&
        isHalfDayShift(netWorkedMinutes(record.checkInAt, record.checkOutAt, lunch))
      )
        counts.halfDays += 1;
    } else if (date < input.today) {
      counts.absent += 1 - leave;
    }
  }
  counts.present = round2(counts.present);
  counts.leaveDays = round2(counts.leaveDays);
  counts.absent = round2(counts.absent);
  return counts;
}

/** The default end of probation: four months after joining. */
export function probationAfter(joinedOn: string): string {
  const d = new Date(`${joinedOn}T12:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + 4);
  // 31 October has no 31 February to land on: use the last day of that month.
  if (d.getUTCDate() !== day) d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}

/** What is wrong with the times given for a day's attendance, or null when they are possible. */
export function correctionTimesProblem(c: {
  date: string;
  checkIn?: Date | null;
  checkOut?: Date | null;
  now?: Date;
}): string | null {
  const now = c.now ?? new Date();
  const nextDay = new Date(`${c.date}T12:00:00Z`);
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  const dayOf = (time: Date) => {
    const at = indiaParts(time);
    return `${at.year}-${at.month}-${at.day}`;
  };
  if (c.checkIn && dayOf(c.checkIn) !== c.date)
    return 'The check-in time must be on the day being corrected.';
  if (c.checkOut && ![c.date, nextDay.toISOString().slice(0, 10)].includes(dayOf(c.checkOut)))
    return 'The check-out time must be on the day being corrected or the morning after.';
  if ((c.checkIn && c.checkIn > now) || (c.checkOut && c.checkOut > now))
    return 'Attendance times cannot be in the future.';
  if (c.checkIn && c.checkOut && c.checkOut <= c.checkIn)
    return 'Check-out must be after check-in. Please verify the timestamps.';
  return null;
}
