// The company's rules as the pages use them. The server decides (server/src/rules.mts); this is the
// same reading of them, because the two services are built apart. tests/leave-days.test.ts and
// tests/client-rules.test.ts hold the two together.

/** A weekday that is off in some weeks of the month: 0 is Sunday, and weeks run from 1 to 5. */
export type DayOff = { weekday: number; weeks: number[] };
export type CompanyRules = {
  workStart: string;
  workEnd: string;
  lateFrom: string;
  flexLatest: string;
  reviewAfterMinutes: number;
  lunchMinutes: number;
  halfDayUnderMinutes: number;
  daysOff: DayOff[];
  nationalHolidays: { date: string; name: string }[];
  casualSickDays: number;
  earnedPerMonth: number;
  earnedDays: number;
  earnedCarryMax: number;
  floatingDays: number;
  learningDays: number;
  learningPerQuarter: number;
  learningBudget: number;
  wfhPerMonth: number;
  wfhNoticeHours: number;
  sickNoteFromDays: number;
  probationMonths: number;
  internPerMonth: number;
  internPerYear: number;
  encashAfterMonths: number;
};
/** Every version, oldest first. Never empty. */
export type RuleBook = { from: string; rules: CompanyRules }[];

/** The rules in force on a date. Before the first version, the first is all there is. */
export function rulesOn(book: RuleBook, date: string): CompanyRules {
  return (book.filter((version) => version.from <= date).at(-1) ?? book[0]).rules;
}

/** Whether a date is a weekly day off. Holidays are not looked at. */
export function isDayOff(book: RuleBook, date: string): boolean {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  const week = Math.ceil(Number(date.slice(8, 10)) / 7);
  return rulesOn(book, date).daysOff.some(
    (off) => off.weekday === weekday && off.weeks.includes(week),
  );
}

/** The holiday that falls on the same date every year, by the rules of that date. */
export const nationalHolidayOn = (book: RuleBook, date: string) =>
  rulesOn(book, date).nationalHolidays.find((holiday) => holiday.date === date.slice(5));
