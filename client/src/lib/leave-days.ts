/** The days a leave request is made of. The same rules as `workingDaysInclusive` on the server. */
import { isDayOff, type RuleBook } from './rules';

export type CalendarHoliday = { date: string; name: string; kind: 'FIXED' | 'FLOATING' };

const noon = (date: string) => Date.parse(`${date}T12:00:00Z`);

export const addDays = (date: string, count: number) =>
  new Date(noon(date) + count * 86400000).toISOString().slice(0, 10);

/** Every date from the first to the last. Nothing for dates that make no sense, or over a year. */
export function daysBetween(start: string, end: string): string[] {
  const span = Math.round((noon(end) - noon(start)) / 86400000);
  return span >= 0 && span <= 366
    ? Array.from({ length: span + 1 }, (_, i) => addDays(start, i))
    : [];
}

type Holidays = Map<string, CalendarHoliday>;

/** Weekly days off and fixed holidays cost nothing. Floating holidays are workdays. */
export const countsAsLeave = (date: string, holidays: Holidays, book: RuleBook) =>
  !isDayOff(book, date) && holidays.get(date)?.kind !== 'FIXED';

export const countLeave = (start: string, end: string, holidays: Holidays, book: RuleBook) =>
  daysBetween(start, end).filter((date) => countsAsLeave(date, holidays, book)).length;

export const quarterOf = (date: string) =>
  `${date.slice(0, 4)}Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`;

/** A month as weeks from Sunday to Saturday, with gaps where another month's days would be. */
export function monthWeeks(month: string): (string | null)[][] {
  const first = `${month}-01`;
  const lead = new Date(noon(first)).getUTCDay();
  const length = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
  ).getUTCDate();
  return Array.from({ length: Math.ceil((lead + length) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => {
      const number = week * 7 + day - lead;
      return number >= 0 && number < length ? addDays(first, number) : null;
    }),
  );
}
