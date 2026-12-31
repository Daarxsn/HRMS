import net from 'node:net';
import { company } from './company.mts';
import { clock, numberWord, rupees } from './rule-words.mts';
import { isDayOff, rulesOn, type CompanyRules, type RuleBook } from './rules.mts';

/** The clock the company works by. "India" in the names below means this one. */
export const TIME_ZONE = company.timeZone;
// Not rules of the company (those are in rules.mts), but what holds while a setting is missing.
export const GEOFENCE_METERS = 80;
export const GPS_MAX_ACCURACY_METERS = 100;
/** First calendar year whose unused Earned Leave carries forward (leave_el_carry_from_year). */
export const EL_CARRY_FROM_YEAR = 2026;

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

/** The holiday that falls on the same date every year, by the rules of that date. */
const nationalHolidayOn = (book: RuleBook, date: string) =>
  rulesOn(book, date).nationalHolidays.find((holiday) => holiday.date === date.slice(5));

/** A year's national holidays, earliest first. */
export function nationalHolidays(year: number, book: RuleBook): { date: string; name: string }[] {
  const days = new Set(book.flatMap(({ rules }) => rules.nationalHolidays.map((h) => h.date)));
  return [...days].sort().flatMap((day) => {
    const date = `${year}-${day}`;
    // 29 February is only there in a leap year.
    const holiday = isCalendarDate(date) && nationalHolidayOn(book, date);
    return holiday ? [{ date, name: holiday.name }] : [];
  });
}
const isCalendarDate = (date: string) => {
  const day = new Date(`${date}T12:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === date;
};

export function isScheduledWorkday(
  date: string,
  book: RuleBook,
  companyHolidays: Set<string> = new Set(),
): boolean {
  return !isDayOff(book, date) && !companyHolidays.has(date) && !nationalHolidayOn(book, date);
}

// Attendance can be recorded on any calendar day. The only blocked dates are
// fixed company holidays and the national holidays in the company's rules.
// Floating holidays are intentionally absent from the fixedHolidayDates set.
export function isAttendanceAllowed(
  date: string,
  book: RuleBook,
  fixedHolidays: Set<string> = new Set(),
): boolean {
  return !fixedHolidays.has(date) && !nationalHolidayOn(book, date);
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
export function minutesOfTime(value: string): number {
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
/** Working days between two dates. `holidays` holds every holiday that counts, national ones too. */
export function workingDaysInclusive(
  from: string,
  to: string,
  book: RuleBook,
  holidays: Set<string> = new Set(),
): number {
  const start = new Date(`${from}T12:00:00Z`);
  const end = new Date(`${to}T12:00:00Z`);
  let days = 0;
  for (const d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const key = d.toISOString().slice(0, 10);
    if (!isDayOff(book, key) && !holidays.has(key)) days += 1;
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
// Where the functions below take `rules`, they are the rules of the day that was worked, not of today.
export function netWorkedMinutes(start: any, end: any, lunchMinutes: number) {
  return Math.max(0, elapsedMinutes(start, end) - lunchMinutes);
}
export function attendanceStatus(
  checkIn: Date | string,
  approvedStart: string | null | undefined,
  rules: CompanyRules,
) {
  const local = indiaParts(checkIn);
  const threshold = minutesOfTime(approvedStart || rules.lateFrom);
  const checkedAt = Number(local.hour) * 60 + Number(local.minute) + Number(local.second) / 60;
  return (approvedStart ? checkedAt <= threshold : checkedAt < threshold)
    ? 'ON_TIME'
    : 'LATE_ENTRY';
}

/** What is wrong with a flexible start time, or null. */
export function flexStartProblem(startTime: string, rules: CompanyRules): string | null {
  const { workStart, flexLatest } = rules;
  return startTime >= workStart && startTime <= flexLatest
    ? null
    : `A flex start must be between ${clock(workStart).toUpperCase()} and ${clock(flexLatest).toUpperCase()}.`;
}

export function hasPassedAbsenceCutoff(
  currentTime: string,
  approvedStart: string | null | undefined,
  rules: CompanyRules,
) {
  const [hour, minute, second = 0] = String(currentTime).split(':').map(Number);
  if (![hour, minute, second].every(Number.isFinite)) return false;
  const cutoffMinutes = minutesOfTime(approvedStart || rules.workStart) + rules.reviewAfterMinutes;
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
 * (`reviewAfterMinutes` after the start of work, or after an approved later start). Extra work on a
 * day off never does.
 */
export function needsLateReview(
  c: {
    date: string;
    checkIn: Date | string;
    status: string;
    approvedStart?: string | null;
  },
  book: RuleBook,
): boolean {
  if (c.status !== 'LATE_ENTRY' || !isScheduledWorkday(c.date, book)) return false;
  const at = indiaParts(c.checkIn);
  // A night shift corrected to the following day is past any cutoff.
  if (`${at.year}-${at.month}-${at.day}` > c.date) return true;
  return hasPassedAbsenceCutoff(`${at.hour}:${at.minute}`, c.approvedStart, rulesOn(book, c.date));
}

export function earnedLeaveAccrualForEmployment(
  asOfDate: string,
  joinedOn: string | null | undefined,
  probationEndDate: string | null | undefined,
  employmentStatus: string | null | undefined,
  lastWorkingDate: string | null | undefined,
  book: RuleBook,
) {
  const status = String(employmentStatus || 'ACTIVE').toUpperCase();
  const validLastWorkingDate = /^\d{4}-\d{2}-\d{2}$/.test(
    String(lastWorkingDate || '').slice(0, 10),
  )
    ? String(lastWorkingDate).slice(0, 10)
    : '';
  if (status !== 'INACTIVE') {
    return {
      accrued: earnedLeaveAccrual(asOfDate, joinedOn, probationEndDate, book),
      reviewRequired: false,
      accrualAsOf: asOfDate,
    };
  }
  if (!validLastWorkingDate) {
    return {
      accrued: earnedLeaveAccrual(asOfDate, joinedOn, probationEndDate, book),
      reviewRequired: true,
      accrualAsOf: null,
    };
  }
  const accrualAsOf = validLastWorkingDate < asOfDate ? validLastWorkingDate : asOfDate;
  return {
    accrued: earnedLeaveAccrual(accrualAsOf, joinedOn, probationEndDate, book),
    reviewRequired: false,
    accrualAsOf,
  };
}

/**
 * Earned Leave of one calendar year up to a date. Each month gives what the rules said at its end,
 * so a change is never paid backwards, and the yearly limit is the one in force on the date.
 */
export function earnedLeaveAccrual(
  asOfDate: string,
  joinedOn: string | null | undefined,
  probationEndDate: string | null | undefined,
  book: RuleBook,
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
  let earned = 0;
  for (let m = firstEligibleMonth; m <= lastAccrualMonth; m += 1) {
    const monthEnd = new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10);
    earned += rulesOn(book, monthEnd).earnedPerMonth;
  }
  return round2(Math.min(rulesOn(book, asOfDate).earnedDays, earned));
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
  rules: CompanyRules,
  asOf: Date | string = new Date(),
): boolean {
  return (
    calculateTenureMonths(joinedOn, asOf) >= rules.encashAfterMonths && Number(earnedBalance) >= 1
  );
}

export function internLeaveEntitlement(
  joinedOn: string | Date | null | undefined,
  book: RuleBook,
  asOf: Date | string = new Date(),
  /** Days taken or asked for since joining that fall in other calendar years. */
  otherYears = 0,
): number {
  const p = indiaParts(asOf);
  const { internPerMonth, internPerYear } = rulesOn(book, `${p.year}-${p.month}-${p.day}`);
  if (!joinedOn) return internPerMonth;
  const joined =
    typeof joinedOn === 'string' ? joinedOn.slice(0, 10) : joinedOn.toISOString().slice(0, 10);
  // Interns get days for each month worked, the first one on joining, by the rules in force when
  // that month began. The balance carries on over 1 January: every day taken since joining counts
  // against it. The yearly limit is for one calendar year, so days that belong to other years do
  // not use it up.
  let earned = 0;
  for (let month = 0; month <= calculateTenureMonths(joinedOn, asOf); month += 1)
    earned += rulesOn(book, monthsAfter(joined, month)).internPerMonth;
  return round2(Math.min(internPerYear + otherYears, earned));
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
export function isHalfDayShift(
  netMinutes: number | null | undefined,
  rules: CompanyRules,
): boolean {
  return Number.isFinite(netMinutes) && Number(netMinutes) < rules.halfDayUnderMinutes;
}

type EarnedLeaveInput = {
  asOfDate: string;
  joinedOn: string | null | undefined;
  probationEndDate: string | null | undefined;
  employmentStatus?: string | null;
  lastWorkingDate?: string | null;
  book: RuleBook;
  /** First calendar year whose unused days carry forward. */
  carryFromYear?: number;
  /** Days carried in from before the system. */
  openingBalance?: number;
};

/**
 * Lifetime Earned Leave: opening balance plus the per-year accrual (by the month after probation,
 * capped per calendar year) for every year from carryFromYear through the as-of year.
 * `accrued` excludes the opening balance; `total` is opening + accrued, up to the most anyone can hold.
 */
export function lifetimeEarnedLeave(input: EarnedLeaveInput) {
  const currentYear = Number(input.asOfDate.slice(0, 4));
  let accrued = 0;
  let reviewRequired = false;
  let accrualAsOf: string | null = input.asOfDate;
  for (let year = input.carryFromYear ?? EL_CARRY_FROM_YEAR; year <= currentYear; year += 1) {
    const isCurrentYear = year === currentYear;
    const result = earnedLeaveAccrualForEmployment(
      isCurrentYear ? input.asOfDate : `${year}-12-31`,
      input.joinedOn,
      input.probationEndDate,
      input.employmentStatus,
      input.lastWorkingDate,
      input.book,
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
  const cap = rulesOn(input.book, input.asOfDate).earnedCarryMax;
  const total = cap > 0 ? Math.min(cap, uncapped) : uncapped;
  return {
    opening,
    accrued,
    total,
    cappedAt: total < uncapped ? cap : null,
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
  book: RuleBook;
  /** The calendar year the usage is for, when it is a later one than that of `asOfDate`. */
  year?: number;
  carryFromYear?: number;
  openingBalance?: number;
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
  // Totals that start again each year are those of the year asked about.
  const rules = rulesOn(
    input.book,
    input.year && String(input.year) > input.asOfDate.slice(0, 4)
      ? `${input.year}-01-01`
      : input.asOfDate,
  );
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
    ? internLeaveEntitlement(input.joinedOn, input.book, input.asOfDate, Math.max(0, otherYears))
    : rules.casualSickDays;
  const earnedEntitlement = input.isIntern ? 0 : rulesOn(input.book, input.asOfDate).earnedDays;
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
        book: input.book,
        carryFromYear: input.carryFromYear,
        openingBalance: input.openingBalance,
        used: input.earnedUsed,
        encashed: input.encashed,
        pendingLeave: input.earnedPending,
        pendingEncashment: input.encashmentPending,
      });
  return {
    earned: { entitlement: earnedEntitlement, ...earned },
    casualSick: pool(casualEntitlement, casual.used, casual.pending),
    floating: pool(rules.floatingDays, usage('FLOATING', 'APPROVED'), usage('FLOATING', 'PENDING')),
    learning: pool(rules.learningDays, usage('LEARNING', 'APPROVED'), usage('LEARNING', 'PENDING')),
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
 * to the last working date). Only scheduled workdays count: not days off, company or national
 * holidays. Each day is judged by the rules in force on it, so changing them leaves the past alone.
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
  book: RuleBook;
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
  for (const date of datesBetween(start, end)) {
    if (!isScheduledWorkday(date, input.book, holidays)) continue;
    const rules = rulesOn(input.book, date);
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
        isHalfDayShift(
          netWorkedMinutes(record.checkInAt, record.checkOutAt, rules.lunchMinutes),
          rules,
        )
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

/** The same day a number of months later. */
function monthsAfter(date: string, months: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  // 31 October has no 31 February to land on: use the last day of that month.
  if (d.getUTCDate() !== day) d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}
/** The default end of probation, by the rules in force on the joining date. */
export const probationAfter = (joinedOn: string, book: RuleBook): string =>
  monthsAfter(joinedOn, rulesOn(book, joinedOn).probationMonths);

// ---------------------------------------------------------------- when the rules change

/** Days of leave between two dates. `fixed` are the holidays from the calendar. */
export function leaveDays(start: string, end: string, book: RuleBook, fixed: string[]): number {
  const national = nationalHolidays(Number(start.slice(0, 4)), book).map(({ date }) => date);
  return workingDaysInclusive(start, end, book, new Set([...fixed, ...national]));
}

/** What a request for leave counts as once the working days are no longer those it was counted by. */
export function recountedDays(
  request: {
    start_date: string;
    end_date: string;
    days: number | string;
    half_day?: string | null;
  },
  before: RuleBook,
  after: RuleBook,
  fixed: string[],
): number {
  const count = (book: RuleBook) => leaveDays(request.start_date, request.end_date, book, fixed);
  // Only the difference is applied, so anything else about the request stays as it was.
  const change = (count(after) - count(before)) * (request.half_day ? 0.5 : 1);
  return Math.max(0, round2(Number(request.days) + change));
}

/**
 * What changes in a person's record when a new company saves its own first rules: a probation date
 * and an opening balance that came from the rules before. Whatever HR gave stays as it is.
 * `entered` is whether the person entered the joining date, which is when a balance is worked out.
 */
export function startAgain(
  person: {
    joined_on: string | null;
    probation_end_date: string | null;
    el_opening_balance: number | string | null;
  },
  entered: boolean,
  carryFrom: number,
  before: RuleBook,
  after: RuleBook,
): { probation_end_date?: string; el_opening_balance?: number } {
  const joined = person.joined_on;
  if (!joined) return {};
  const probation = person.probation_end_date;
  const usual = probation === probationAfter(joined, before);
  const next = usual ? probationAfter(joined, after) : probation;
  const opening = (until: string | null, book: RuleBook) =>
    earnedLeaveAccrual(`${carryFrom - 1}-12-31`, joined, until, book);
  const balance = Number(person.el_opening_balance || 0);
  const nextBalance =
    entered && balance === opening(probation, before) ? opening(next, after) : balance;
  return {
    ...(next && next !== probation ? { probation_end_date: next } : {}),
    ...(nextBalance !== balance ? { el_opening_balance: nextBalance } : {}),
  };
}

// ---------------------------------------------------------------- what a request can be refused for

/** Sick leave this long needs a doctor’s note: the message to refuse it with, or null. */
export function sickNoteProblem(calendarDays: number, rules: CompanyRules): string | null {
  const from = rules.sickNoteFromDays;
  if (calendarDays < from) return null;
  return from > 1
    ? `A doctor’s note is required for sick leave of ${numberWord(from)} or more consecutive days.`
    : 'A doctor’s note is required for sick leave.';
}

/** Whether a planned day at home is asked for too late. */
export function wfhNoticeProblem(date: string, now: number, rules: CompanyRules): string | null {
  const hours = rules.wfhNoticeHours;
  return instantAt(date, '00:00').getTime() - now < hours * 3600000 && hours > 0
    ? `Planned WFH requests should be submitted at least ${hours} hours ahead. Choose emergency if this is unexpected.`
    : null;
}

/** Why a course cannot be claimed. `committed` is what this year's other claims come to. */
export function claimProblem(amount: number, committed: number, rules: CompanyRules) {
  if (amount > rules.learningBudget)
    return `A claim cannot be more than the learning budget of ${rupees(rules.learningBudget)} a year.`;
  const remaining = Math.max(0, rules.learningBudget - committed);
  return amount > remaining
    ? `Claim of ${rupees(amount)} exceeds remaining annual learning budget (${rupees(remaining)} available).`
    : null;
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
