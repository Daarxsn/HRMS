// The company's rules in words. client/src/lib/rule-words.ts is the same code, because the two
// services are built apart; tests/rule-words.test.ts runs on both.
import type { CompanyRules } from './rules.mts';

/** A time as people say it: 9:00 am. */
export function clock(time: string, plusMinutes = 0): string {
  const minutes = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + plusMinutes;
  const hour = Math.floor(minutes / 60);
  return `${hour % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`;
}
/** 1 day, 2 days, 0.5 days. */
export const days = (n: number) => `${Number(n)} ${Number(n) === 1 ? 'day' : 'days'}`;
export const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
/** Small whole numbers written out, as they are in a sentence. */
export const numberWord = (n: number) =>
  ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][n] ?? String(n);

/** Sundays, holidays and Mondays. */
export const listOf = (items: string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const NTH = ['', '1st', '2nd', '3rd', '4th', '5th'];
/** Which weeks of the month each weekday is off, from Monday to Sunday. */
const weeksOff = (rules: CompanyRules) =>
  [1, 2, 3, 4, 5, 6, 0].map((weekday) => ({
    name: WEEKDAYS[weekday],
    off: rules.daysOff.find((day) => day.weekday === weekday)?.weeks ?? [],
  }));
const inWeeks = (name: string, weeks: number[]) =>
  `the ${listOf([...weeks].sort().map((week) => NTH[week]))} ${name}`;

/** Working hours: 9:00 am to 6:00 pm. */
export const hoursWords = (rules: CompanyRules) =>
  `${clock(rules.workStart)} to ${clock(rules.workEnd)}`;

/** Working days: Monday to Friday, and the 1st, 3rd and 5th Saturday. */
export function daysWords(rules: CompanyRules): string {
  const week = weeksOff(rules);
  const always = week.map((day) => !day.off.length);
  if (always.every(Boolean)) return 'Every day';
  // Days in a row are named by the first and the last; a week can run over Sunday into Monday.
  const runs: string[] = [];
  const first = always.findIndex((works, i) => works && !always[(i + 6) % 7]);
  for (let i = 0; first >= 0 && i < 7; i++) {
    const length = [0, 1, 2, 3, 4, 5, 6].findIndex((n) => !always[(first + i + n) % 7]);
    if (!length) continue;
    const names = Array.from({ length }, (_, n) => week[(first + i + n) % 7].name);
    runs.push(...(length > 2 ? [`${names[0]} to ${names.at(-1)}`] : names));
    i += length;
  }
  const some = week
    .filter((day) => day.off.length && day.off.length < 5)
    .map((day) =>
      inWeeks(
        day.name,
        [1, 2, 3, 4, 5].filter((n) => !day.off.includes(n)),
      ),
    );
  return [listOf(runs), listOf(some)].filter(Boolean).join(', and ');
}

/** Days off each week, for the middle of a sentence: Sundays and the 2nd and 4th Saturday. */
export const daysOffList = (rules: CompanyRules): string[] => {
  const week = weeksOff(rules);
  return [
    ...week.filter((day) => day.off.length === 5).map((day) => `${day.name}s`),
    ...week
      .filter((day) => day.off.length && day.off.length < 5)
      .map((day) => inWeeks(day.name, day.off)),
  ];
};
/** Everything that is not a working day: Sundays and holidays. */
export const daysOffWords = (rules: CompanyRules) => listOf([...daysOffList(rules), 'holidays']);
