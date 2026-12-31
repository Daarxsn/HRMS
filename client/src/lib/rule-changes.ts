// What the Company rules page shows: every rule with its name and limits, and a change in words. The
// server has the last word (RULE_NAMES and rulesSchema in server/src/rules.mts);
// tests/rule-changes.test.ts holds the two together.
import { clock, days, daysOffList, listOf, rupees } from './rule-words';
import type { CompanyRules, DayOff } from './rules';

type Rule<K extends keyof CompanyRules> = { key: K; name: string; help?: string };
type KeysOf<T> = {
  [K in keyof CompanyRules]: CompanyRules[K] extends T ? K : never;
}[keyof CompanyRules];
export type TimeRule = Rule<KeysOf<string>>;
export type NumberRule = Rule<KeysOf<number>> & {
  unit: 'days' | 'minutes' | 'hours' | 'months' | 'rupees';
  least: number;
  most: number;
  step?: number;
};
type ListRule = Rule<'daysOff' | 'nationalHolidays'>;

export const GROUPS: { name: string; rows: (TimeRule | NumberRule | ListRule)[] }[] = [
  {
    name: 'Hours',
    rows: [
      { key: 'workStart', name: 'Start of work' },
      { key: 'workEnd', name: 'End of work' },
      { key: 'lateFrom', name: 'Late from', help: 'A check-in from this time is marked late.' },
      {
        key: 'flexLatest',
        name: 'Latest flexible start',
        help: 'The latest start someone can ask for on a day.',
      },
      {
        key: 'reviewAfterMinutes',
        name: 'HR decides after',
        unit: 'minutes',
        least: 0,
        most: 480,
        help: 'Minutes after the start of work. A later check-in waits for HR.',
      },
      { key: 'lunchMinutes', name: 'Lunch', unit: 'minutes', least: 0, most: 180 },
      {
        key: 'halfDayUnderMinutes',
        name: 'Half day',
        unit: 'minutes',
        least: 0,
        most: 720,
        help: 'A shift with less work than this, without lunch, is a half day.',
      },
    ],
  },
  {
    name: 'Days off',
    rows: [
      { key: 'daysOff', name: 'Weekly days off' },
      { key: 'nationalHolidays', name: 'National holidays' },
    ],
  },
  {
    name: 'Leave',
    rows: [
      {
        key: 'casualSickDays',
        name: 'Casual and sick leave',
        unit: 'days',
        least: 0,
        most: 60,
        step: 0.5,
        help: 'A year, shared by both.',
      },
      {
        key: 'sickNoteFromDays',
        name: 'Doctor’s note',
        unit: 'days',
        least: 1,
        most: 30,
        help: 'Needed when sick leave is this long or longer.',
      },
      {
        key: 'earnedPerMonth',
        name: 'Earned leave a month',
        unit: 'days',
        least: 0,
        most: 5,
        step: 0.25,
      },
      {
        key: 'earnedDays',
        name: 'Earned leave a year',
        unit: 'days',
        least: 0,
        most: 60,
        step: 0.5,
        help: 'The most one year can give.',
      },
      {
        key: 'earnedCarryMax',
        name: 'Most earned leave held',
        unit: 'days',
        least: 0,
        most: 365,
        step: 0.5,
        help: '0 means no limit.',
      },
      {
        key: 'encashAfterMonths',
        name: 'Paid for unused leave after',
        unit: 'months',
        least: 0,
        most: 120,
        help: 'Months of service.',
      },
      {
        key: 'floatingDays',
        name: 'Floating leave',
        unit: 'days',
        least: 0,
        most: 30,
        help: 'A year.',
      },
      { key: 'probationMonths', name: 'Probation', unit: 'months', least: 0, most: 24 },
      {
        key: 'learningPerQuarter',
        name: 'Learning time off a quarter',
        unit: 'days',
        least: 0,
        most: 60,
        step: 0.5,
      },
      {
        key: 'learningDays',
        name: 'Learning time off a year',
        unit: 'days',
        least: 0,
        most: 60,
        step: 0.5,
      },
      {
        key: 'internPerMonth',
        name: 'Intern leave a month',
        unit: 'days',
        least: 0,
        most: 5,
        step: 0.5,
      },
      {
        key: 'internPerYear',
        name: 'Intern leave a year',
        unit: 'days',
        least: 0,
        most: 60,
        step: 0.5,
      },
    ],
  },
  {
    name: 'Benefits',
    rows: [
      {
        key: 'wfhPerMonth',
        name: 'Work from home a month',
        unit: 'days',
        least: 0,
        most: 31,
        help: 'For people who may work from home.',
      },
      {
        key: 'wfhNoticeHours',
        name: 'Work-from-home notice',
        unit: 'hours',
        least: 0,
        most: 720,
        help: 'For a planned day at home.',
      },
      {
        key: 'learningBudget',
        name: 'Learning budget',
        unit: 'rupees',
        least: 0,
        most: 10_000_000,
        help: 'For each person, each year.',
      },
    ],
  },
];
type Row = (typeof GROUPS)[number]['rows'][number];
export const isTimeRule = (row: Row): row is TimeRule =>
  !('unit' in row) && row.key !== 'daysOff' && row.key !== 'nationalHolidays';

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
/** 270 as 4 hours 30 minutes. */
export function minutesWords(minutes: number): string {
  const parts = [
    minutes >= 60 && plural(Math.floor(minutes / 60), 'hour'),
    minutes % 60 > 0 && plural(minutes % 60, 'minute'),
  ];
  return parts.filter(Boolean).join(' ') || '0 minutes';
}

function numberWords(row: NumberRule, n: number): string {
  if (n === 0) return row.key === 'earnedCarryMax' ? 'no limit' : 'none';
  if (row.key === 'halfDayUnderMinutes') return `under ${minutesWords(n)} of work`;
  if (row.unit === 'rupees') return rupees(n);
  if (row.unit === 'days') return days(n);
  return row.unit === 'minutes' ? minutesWords(n) : plural(n, row.unit.slice(0, -1));
}

/** 15 August, from 08-15. */
export const holidayDate = (date: string) =>
  new Date(`2028-${date}T12:00:00Z`).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
  });

const sameDaysOff = (a: DayOff[], b: DayOff[]) => {
  const inOrder = (list: DayOff[]) =>
    list
      .map((off) => `${off.weekday}:${[...off.weeks].sort()}`)
      .sort()
      .join();
  return inOrder(a) === inOrder(b);
};

/** What differs between two sets of rules, a sentence each: "Late from 9:30 am becomes 9:45 am". */
export function changesBetween(before: CompanyRules, after: CompanyRules): string[] {
  return GROUPS.flatMap((group) => group.rows).flatMap((row) => {
    if (row.key === 'daysOff') {
      if (sameDaysOff(before.daysOff, after.daysOff)) return [];
      const [old, now] = [before, after].map((rules) => listOf(daysOffList(rules)) || 'none');
      return `${row.name} ${old} becomes ${now}`;
    }
    if (row.key === 'nationalHolidays') {
      const dates = [...before.nationalHolidays, ...after.nationalHolidays].map((h) => h.date);
      return [...new Set(dates)].sort().flatMap((date) => {
        const [old, now] = [before, after].map(
          (rules) => rules.nationalHolidays.find((h) => h.date === date)?.name,
        );
        if (old === now) return [];
        const start = `National holiday ${old ?? now} on ${holidayDate(date)}`;
        return `${start} ${!old ? 'is added' : !now ? 'is removed' : `becomes ${now}`}`;
      });
    }
    if (before[row.key] === after[row.key]) return [];
    const say = (rules: CompanyRules) =>
      isTimeRule(row)
        ? clock(rules[row.key])
        : numberWords(row as NumberRule, rules[row.key as NumberRule['key']]);
    return `${row.name} ${say(before)} becomes ${say(after)}`;
  });
}

/** The same for what the audit trail keeps: each changed rule with its old and new value. */
export function recordedChanges(changes: Record<string, [unknown, unknown]>): string[] {
  const [before, after] = [0, 1].map((side) => ({
    daysOff: [],
    nationalHolidays: [],
    ...Object.fromEntries(Object.entries(changes).map(([key, pair]) => [key, pair[side]])),
  })) as unknown as [CompanyRules, CompanyRules];
  return changesBetween(before, after);
}

/** The start of a company's first rules, as in server/src/rules.mts. */
export const OPENING = '2000-01-01';
export const firstOfNextMonth = (today: string) => {
  const [year, month] = today.split('-').map(Number);
  return new Date(Date.UTC(year, month, 1, 12)).toISOString().slice(0, 10);
};
