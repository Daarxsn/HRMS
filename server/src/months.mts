// The rules for closing a month and for matching payslips to people. No database here: the route
// loads the data with store/month-store.mts and these functions work out the answer.
import { z } from 'zod';
import { POLICY, summarizeAttendance } from './policy.mts';
import { attendanceFrom, countedFrom, isStaffMember, worksAs } from './people.mts';

export const monthSchema = z
  .string()
  .regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'Choose a valid month, such as 2027-01.');

const MONTHS =
  'January February March April May June July August September October November December'.split(
    ' ',
  );
/** "2027-01" as "January 2027". */
export const monthLabel = (month: string) =>
  `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

export function monthRange(month: string) {
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0));
  return { from: `${month}-01`, to: last.toISOString().slice(0, 10) };
}
export const monthBefore = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1))
    .toISOString()
    .slice(0, 7);

/** Every month touched by two dates, first to last. */
export function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  for (let month = to.slice(0, 7); month >= from.slice(0, 7); month = monthBefore(month))
    months.unshift(month);
  return months;
}

export type MonthTotals = {
  workingDays: number;
  present: number;
  leaveDays: number;
  absent: number;
  late: number;
  halfDays: number;
  wfh: number;
  missingCheckOuts: number;
};
/** The same totals always give the same text, so a confirmation can tell when they have changed. */
export const totalsKey = (t: MonthTotals) =>
  [
    t.workingDays,
    t.present,
    t.leaveDays,
    t.absent,
    t.late,
    t.halfDays,
    t.wfh,
    t.missingCheckOuts,
  ].join('|');

export type MonthPerson = {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  department: string | null;
  worksAs: string | null;
  totals: MonthTotals;
  /** Days they checked in but never checked out. They count as worked. */
  missing: string[];
  confirmation: 'CONFIRMED' | 'CHANGED' | 'WAITING';
  confirmedAt: string | null;
  note: string | null;
};
export type MonthData = {
  people: any[];
  records: any[];
  /** Pending and approved leave that touches the month. */
  leaves: any[];
  /** Pending corrections for days in the month. */
  corrections: any[];
  holidays: string[];
  /** Each person's last working date, where one is recorded. */
  lastWorking: Map<string, string>;
  confirmations: any[];
  startsOn: string | null;
  lunchMinutes: number | null;
};

const day = (value: unknown) => String(value ?? '').slice(0, 10);
const longDay = (date: string) =>
  `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1].slice(0, 3)} ${date.slice(0, 4)}`;

/** Everyone's month, and what still has to be decided before it can be closed. */
export function buildMonth(month: string, data: MonthData, today: string) {
  const { from, to } = monthRange(month);
  const holidays = new Set(data.holidays);
  const byPerson = (rows: any[]) => {
    const groups = new Map<string, any[]>();
    for (const row of rows)
      groups.set(row.employee_id, [...(groups.get(row.employee_id) ?? []), row]);
    return groups;
  };
  const records = data.records.filter(
    (r) => day(r.attendance_date) >= from && day(r.attendance_date) <= to,
  );
  const recordsBy = byPerson(records);
  const leavesBy = byPerson(data.leaves.filter((l) => l.status === 'APPROVED'));
  const confirmed = new Map(data.confirmations.map((c) => [c.employee_id, c]));
  const nameOf = new Map(data.people.map((p) => [p.id, p.full_name]));

  const people: MonthPerson[] = data.people
    .filter((person) => {
      if (!isStaffMember(person) || String(attendanceFrom(person)) > to) return false;
      if (person.status === 'ACTIVE') return true;
      // Someone who left is still paid for the part of the month they worked.
      return (data.lastWorking.get(person.id) ?? '') >= from || recordsBy.has(person.id);
    })
    .map((person) => {
      const mine = recordsBy.get(person.id) ?? [];
      const left = person.status === 'ACTIVE' ? null : (data.lastWorking.get(person.id) ?? null);
      const start = countedFrom(attendanceFrom(person), data.startsOn);
      const summary = summarizeAttendance({
        from,
        to,
        today,
        joinedOn: start,
        lastWorkingDate: left,
        holidays,
        records: mine.map((r) => ({
          date: day(r.attendance_date),
          checkInAt: r.check_in_at,
          checkOutAt: r.check_out_at,
          status: r.status,
          checkInMethod: r.check_in_method,
          lateReview: r.late_review,
        })),
        leaves: (leavesBy.get(person.id) ?? []).map((l) => ({
          startDate: day(l.start_date),
          endDate: day(l.end_date),
          halfDay: l.half_day ?? null,
        })),
        lunchMinutes: data.lunchMinutes ?? POLICY.fixedLunchMinutes,
      });
      const missing = mine
        .filter((r) => r.check_in_at && !r.check_out_at && day(r.attendance_date) < today)
        .map((r) => day(r.attendance_date))
        .sort();
      const totals: MonthTotals = {
        workingDays: summary.workingDays,
        present: summary.present,
        leaveDays: summary.leaveDays,
        absent: summary.absent,
        late: summary.late,
        halfDays: summary.halfDays,
        wfh: summary.wfh,
        missingCheckOuts: missing.length,
      };
      const confirmation = confirmed.get(person.id);
      const state: MonthPerson['confirmation'] = !confirmation
        ? 'WAITING'
        : confirmation.totals === totalsKey(totals)
          ? 'CONFIRMED'
          : 'CHANGED';
      const notes = [
        start && start > from ? `Counted from ${longDay(start)}` : '',
        left && left <= to ? `Last working day ${longDay(left)}` : '',
        person.status !== 'ACTIVE' && !left ? 'Inactive, with no last working day recorded' : '',
      ].filter(Boolean);
      return {
        employeeId: person.id,
        employeeCode: person.employee_code,
        fullName: person.full_name,
        department: person.department ?? null,
        worksAs: worksAs(person),
        totals,
        missing,
        confirmation: state,
        confirmedAt: confirmation?.confirmed_at ?? null,
        note: notes.join('. ') || null,
      };
    })
    .sort(
      (a, b) =>
        a.fullName.localeCompare(b.fullName) || a.employeeCode.localeCompare(b.employeeCode),
    );

  const waiting = (kind: 'late' | 'correction' | 'leave', rows: any[], date: (r: any) => string) =>
    rows.map((r) => ({
      kind,
      employeeId: r.employee_id,
      name: nameOf.get(r.employee_id) ?? 'Unknown',
      date: day(date(r)),
    }));
  const decisions = [
    ...waiting(
      'late',
      records.filter((r) => r.late_review === 'PENDING'),
      (r) => r.attendance_date,
    ),
    ...waiting('correction', data.corrections, (r) => r.attendance_date),
    ...waiting(
      'leave',
      data.leaves.filter((l) => l.status === 'PENDING'),
      (l) => l.start_date,
    ),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  return { people, decisions };
}

/** Why the month cannot be closed yet, or null. */
export function closingProblem(m: {
  month: string;
  today: string;
  /** The time in India, "HH:MM". */
  time: string;
  firstMonth: string | null;
  decisions: number;
  missing: string[];
  acceptMissing: boolean;
}): string | null {
  const label = monthLabel(m.month);
  const { to } = monthRange(m.month);
  if (m.today <= to) return `${label} has not finished yet.`;
  if (m.firstMonth && m.month < m.firstMonth)
    return `Attendance was not recorded here in ${label}, so there is nothing to close.`;
  if (m.decisions)
    return `${m.decisions} ${m.decisions === 1 ? 'request is' : 'requests are'} still waiting for a decision in ${label}. Decide ${m.decisions === 1 ? 'it' : 'them'} first.`;
  // Until 6 am a shift from last night can still be checked out normally.
  const nextDay = new Date(`${to}T12:00:00Z`);
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  if (m.missing.includes(to) && m.today === nextDay.toISOString().slice(0, 10) && m.time < '06:00')
    return 'Someone is still on last night’s shift. Close the month after 6 am.';
  if (m.missing.length && !m.acceptMissing)
    return `${m.missing.length} ${m.missing.length === 1 ? 'day has' : 'days have'} no check-out in ${label}. Confirm that ${m.missing.length === 1 ? 'it counts' : 'they count'} as worked.`;
  return null;
}

// Quote every cell, and stop a spreadsheet running text that starts like a formula.
const csvCell = (value: unknown) => {
  if (typeof value === 'number') return String(value);
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
};
/** The payroll sheet: days only, since salaries are not kept here. */
export function payrollCsv(month: string, people: MonthPerson[]) {
  const confirmed = { CONFIRMED: 'Yes', CHANGED: 'Before a later change', WAITING: 'No' };
  const lines = [
    [
      'Month',
      'Employee code',
      'Name',
      'Department',
      'Works as',
      'Working days',
      'Present',
      'Leave',
      'Absent',
      'Late arrivals',
      'Short days',
      'Work-from-home days',
      'Days without check-out',
      'Confirmed by the person',
      'Note',
    ],
    ...people.map((p) => [
      monthLabel(month),
      p.employeeCode,
      p.fullName,
      p.department,
      p.worksAs === 'INTERN' ? 'Intern' : 'Employee',
      p.totals.workingDays,
      p.totals.present,
      p.totals.leaveDays,
      p.totals.absent,
      p.totals.late,
      p.totals.halfDays,
      p.totals.wfh,
      p.totals.missingCheckOuts,
      confirmed[p.confirmation],
      p.note,
    ]),
  ];
  return `\uFEFF${lines.map((cells) => cells.map(csvCell).join(',')).join('\r\n')}`;
}

/**
 * Whose payslip a file is, from the employee code in its name. The code may be written with or
 * without its dashes, but must stand on its own: FX-1 is not in "FX-12.pdf". Returns nobody when no
 * code matches, or when two people's do, because a guess could show someone another person's pay.
 */
export function matchPayslip<T extends { employee_code: string }>(filename: string, people: T[]) {
  const name = filename.replace(/\.pdf$/i, '').toUpperCase();
  // A code of digits only could be mistaken for the month or year in the name.
  const undated = name
    .replace(/(?<!\d)20\d{2}[^A-Z0-9]?(0[1-9]|1[0-2])(?!\d)/g, ' ')
    .replace(/(?<!\d)(0?[1-9]|1[0-2])[^A-Z0-9]?20\d{2}(?!\d)/g, ' ')
    .replace(/(?<!\d)20\d{2}(?!\d)/g, ' ');
  const found = people.flatMap((person) => {
    const parts = String(person.employee_code || '')
      .toUpperCase()
      .match(/[A-Z0-9]+/g);
    if (!parts) return [];
    const digitsOnly = parts.every((part) => /^\d+$/.test(part));
    const code = new RegExp(`(?<![A-Z0-9])${parts.join('[^A-Z0-9]*')}(?![A-Z0-9])`);
    const hit = code.exec(digitsOnly ? undated : name);
    return hit ? [{ person, start: hit.index, end: hit.index + hit[0].length }] : [];
  });
  // FX-1-A contains FX-1: the longer code is the one that was meant.
  const best = found.filter(
    (a) =>
      !found.some(
        (b) => b !== a && b.start <= a.start && b.end >= a.end && b.end - b.start > a.end - a.start,
      ),
  );
  return {
    person: best.length === 1 ? best[0].person : null,
    reason: best.length === 1 ? null : best.length ? ('SEVERAL' as const) : ('NONE' as const),
  };
}
