// Quiet notes for administrators about people who may need a rest. Worked out from attendance and
// approved leave that is already recorded; nothing new is collected and nothing is stored.
import { indiaDate, isScheduledWorkday, netWorkedMinutes } from './policy.mts';
import { countedFrom } from './people.mts';
import { rulesOn, type RuleBook } from './rules.mts';

export const NO_DAY_OFF_DAYS = 90;
export const LONG_DAYS_WINDOW = 14;
export const LONG_DAY_MINUTES = 600;
export const LONG_DAYS_LIMIT = 5;

export type EarlyWarning = {
  employeeId: string;
  name: string;
  /** No leave and no absence on any working day of the last 90 days. */
  noDayOff: boolean;
  /** Days over 10 hours in the last two weeks, or 0 when there are fewer than five. */
  longDays: number;
};

const day = (value: unknown) => String(value ?? '').slice(0, 10);
const daysBefore = (date: string, n: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
/** The first day the warnings look at. */
export const warningsFrom = (today: string = indiaDate()) => daysBefore(today, NO_DAY_OFF_DAYS);

export function earlyWarnings(input: {
  today: string;
  people: { id: string; full_name: string; joined_on: string | null }[];
  records: { employee_id: string; attendance_date: string; check_in_at: any; check_out_at: any }[];
  /** Approved leave, half days included. */
  leaves: { employee_id: string; start_date: string; end_date: string }[];
  /** Fixed company holidays. National days are known already. */
  holidays: string[];
  /** The setting attendance_starts_on. */
  startsOn: string | null;
  book: RuleBook;
}): EarlyWarning[] {
  const { today } = input;
  const from = warningsFrom(today);
  const longFrom = daysBefore(today, LONG_DAYS_WINDOW - 1);
  const holidays = new Set(input.holidays);
  const workdays: string[] = [];
  for (let n = NO_DAY_OFF_DAYS; n >= 1; n--) {
    const date = daysBefore(today, n);
    if (isScheduledWorkday(date, input.book, holidays)) workdays.push(date);
  }
  return input.people.flatMap((person) => {
    const mine = input.records.filter((r) => r.employee_id === person.id && r.check_in_at);
    const present = new Set(mine.map((r) => day(r.attendance_date)));
    const leave = input.leaves.filter((l) => l.employee_id === person.id);
    const start = countedFrom(person.joined_on, input.startsOn);
    const noDayOff =
      Boolean(start && start <= from) &&
      workdays.every(
        (date) =>
          present.has(date) &&
          !leave.some((l) => day(l.start_date) <= date && day(l.end_date) >= date),
      );
    const longDays = mine.filter(
      (r) =>
        day(r.attendance_date) >= longFrom &&
        day(r.attendance_date) <= today &&
        r.check_out_at &&
        netWorkedMinutes(
          r.check_in_at,
          r.check_out_at,
          rulesOn(input.book, day(r.attendance_date)).lunchMinutes,
        ) > LONG_DAY_MINUTES,
    ).length;
    const tooLong = longDays >= LONG_DAYS_LIMIT;
    return noDayOff || tooLong
      ? [
          {
            employeeId: person.id,
            name: person.full_name,
            noDayOff,
            longDays: tooLong ? longDays : 0,
          },
        ]
      : [];
  });
}
