// The HR rules a company can change: hours, days off, leave and benefits. A change is a new version
// with a start date, so days already worked keep the rules they were worked under. Saved versions
// come from store/rules-store.mts; policy.mts applies them. No database here.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

/** A weekday that is off in some weeks of the month: 0 is Sunday, and weeks run from 1 to 5. */
export type DayOff = { weekday: number; weeks: number[] };
export type CompanyRules = {
  workStart: string;
  workEnd: string;
  lateFrom: string;
  flexLatest: string;
  /** Minutes after the start before HR decides what a late day counts as. */
  reviewAfterMinutes: number;
  lunchMinutes: number;
  halfDayUnderMinutes: number;
  daysOff: DayOff[];
  /** The same dates every year, written 'MM-DD'. */
  nationalHolidays: { date: string; name: string }[];
  casualSickDays: number;
  earnedPerMonth: number;
  /** The most earned leave one year gives. */
  earnedDays: number;
  /** The most earned leave anyone can hold. 0 means no limit. */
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

const EVERY_WEEK = [1, 2, 3, 4, 5];

/** The rules of every copy until it saves its own: the first company's, as they were in 2026. */
export const STANDARD_RULES: CompanyRules = {
  workStart: '09:00',
  workEnd: '18:00',
  lateFrom: '09:30',
  flexLatest: '10:30',
  reviewAfterMinutes: 90,
  lunchMinutes: 30,
  halfDayUnderMinutes: 270,
  daysOff: [{ weekday: 0, weeks: EVERY_WEEK }],
  nationalHolidays: [
    { date: '01-26', name: 'Republic Day' },
    { date: '08-15', name: 'Independence Day' },
    { date: '10-02', name: 'Gandhi Jayanti' },
  ],
  casualSickDays: 8,
  earnedPerMonth: 1,
  earnedDays: 15,
  earnedCarryMax: 30,
  floatingDays: 4,
  learningDays: 8,
  learningPerQuarter: 2,
  learningBudget: 24000,
  wfhPerMonth: 4,
  wfhNoticeHours: 24,
  sickNoteFromDays: 3,
  probationMonths: 4,
  internPerMonth: 1,
  internPerYear: 12,
  encashAfterMonths: 12,
};

/** The rules in force on a date. Before the first version, the first is all there is. */
export function rulesOn(book: RuleBook, date: string): CompanyRules {
  return (book.filter((version) => version.from <= date).at(-1) ?? book[0]).rules;
}

/** Which one of its weekday a date is in its month: 1 for the first Saturday, and so on. */
const weekOfMonth = (date: string) => Math.ceil(Number(date.slice(8, 10)) / 7);

/** Whether a date is a weekly day off. Holidays are not looked at. */
export function isDayOff(book: RuleBook, date: string): boolean {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  return rulesOn(book, date).daysOff.some(
    (off) => off.weekday === weekday && off.weeks.includes(weekOfMonth(date)),
  );
}

// ------------------------------------------------------------ rules from before this file

const isTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const isNumber = (value: string) => value.trim() !== '' && Number.isFinite(Number(value));
/** Rules that used to be settings. They still give a company its rules until it saves some. */
const OLD_SETTINGS = {
  standard_start: 'workStart',
  standard_end: 'workEnd',
  late_threshold: 'lateFrom',
  fixed_lunch_minutes: 'lunchMinutes',
  wfh_monthly_cap: 'wfhPerMonth',
  leave_casual_sl_entitlement: 'casualSickDays',
  leave_earned_entitlement: 'earnedDays',
  leave_floating_entitlement: 'floatingDays',
  leave_el_max_carry_forward: 'earnedCarryMax',
} as const satisfies Record<string, keyof CompanyRules>;
export const OLD_SETTING_KEYS = Object.keys(OLD_SETTINGS);

export function rulesFromSettings(settings: Record<string, string>): CompanyRules {
  const rules: Record<string, unknown> = { ...STANDARD_RULES };
  for (const [setting, key] of Object.entries(OLD_SETTINGS)) {
    const value = String(settings[setting] ?? '').slice(0, 20);
    if (typeof STANDARD_RULES[key] === 'number') {
      if (isNumber(value)) rules[key] = Number(value);
    } else if (isTime(value)) rules[key] = value;
  }
  return rules as CompanyRules;
}

// ------------------------------------------------------------ what can be saved

/** What each rule is called on the Company rules page, in messages and in the audit trail. */
export const RULE_NAMES: Record<keyof CompanyRules, string> = {
  workStart: 'Start of work',
  workEnd: 'End of work',
  lateFrom: 'Late from',
  flexLatest: 'Latest flexible start',
  reviewAfterMinutes: 'HR decides after',
  lunchMinutes: 'Lunch',
  halfDayUnderMinutes: 'Half day',
  daysOff: 'Weekly days off',
  nationalHolidays: 'National holidays',
  casualSickDays: 'Casual and sick leave',
  earnedPerMonth: 'Earned leave a month',
  earnedDays: 'Earned leave a year',
  earnedCarryMax: 'Most earned leave held',
  floatingDays: 'Floating leave',
  learningDays: 'Learning time off a year',
  learningPerQuarter: 'Learning time off a quarter',
  learningBudget: 'Learning budget',
  wfhPerMonth: 'Work from home a month',
  wfhNoticeHours: 'Work-from-home notice',
  sickNoteFromDays: 'Doctor’s note',
  probationMonths: 'Probation',
  internPerMonth: 'Intern leave a month',
  internPerYear: 'Intern leave a year',
  encashAfterMonths: 'Paid for unused leave after',
};

const time = (key: keyof CompanyRules) => {
  const error = `${RULE_NAMES[key]} must be a time, such as 09:00.`;
  return z.string({ error }).regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error });
};
const number = (key: keyof CompanyRules, least: number, most: number, step = 1) => {
  const error = `${RULE_NAMES[key]} must be a ${step === 1 ? 'whole number' : 'number'} from ${least} to ${most}${step === 1 ? '' : `, in steps of ${step}`}.`;
  return z
    .number({ error })
    .min(least, { error })
    .max(most, { error })
    .refine((value) => Number.isInteger(value / step), { error });
};
const minutesOf = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));

const daysOffError = `${RULE_NAMES.daysOff} must name each weekday once, with the weeks it is off.`;
const daysOff = z
  .array(
    z.object({
      weekday: z.number({ error: daysOffError }).int().min(0).max(6),
      weeks: z
        .array(z.number().int().min(1).max(5), { error: daysOffError })
        .min(1, { error: daysOffError }),
    }),
    { error: daysOffError },
  )
  .refine((list) => new Set(list.map((off) => off.weekday)).size === list.length, {
    error: daysOffError,
  })
  // Every week needs a day of work, or nobody could ever be present in it.
  .refine(
    (list) =>
      EVERY_WEEK.every(
        (week) =>
          new Set(list.filter((off) => off.weeks.includes(week)).map((off) => off.weekday)).size <
          7,
      ),
    { error: `${RULE_NAMES.daysOff} must leave at least one working day in every week.` },
  );

const holidaysError = `${RULE_NAMES.nationalHolidays} need a real date and a name, with each date once.`;
const nationalHolidays = z
  .array(
    z.object({
      // 2028 is a leap year, so 29 February is allowed.
      date: z.string().refine((date) => {
        const day = new Date(`2028-${date}T12:00:00Z`);
        return !Number.isNaN(day.getTime()) && day.toISOString().slice(5, 10) === date;
      }, holidaysError),
      name: z.string().trim().min(2, holidaysError).max(80, holidaysError),
    }),
    { error: holidaysError },
  )
  .max(30, `${RULE_NAMES.nationalHolidays} can have 30 dates at most.`)
  .refine((list) => new Set(list.map((h) => h.date)).size === list.length, holidaysError);

export const rulesSchema: z.ZodType<CompanyRules> = z
  .object({
    workStart: time('workStart'),
    workEnd: time('workEnd'),
    lateFrom: time('lateFrom'),
    flexLatest: time('flexLatest'),
    reviewAfterMinutes: number('reviewAfterMinutes', 0, 480),
    lunchMinutes: number('lunchMinutes', 0, 180),
    halfDayUnderMinutes: number('halfDayUnderMinutes', 0, 720),
    daysOff,
    nationalHolidays,
    casualSickDays: number('casualSickDays', 0, 60, 0.5),
    earnedPerMonth: number('earnedPerMonth', 0, 5, 0.25),
    earnedDays: number('earnedDays', 0, 60, 0.5),
    earnedCarryMax: number('earnedCarryMax', 0, 365, 0.5),
    floatingDays: number('floatingDays', 0, 30),
    learningDays: number('learningDays', 0, 60, 0.5),
    learningPerQuarter: number('learningPerQuarter', 0, 60, 0.5),
    learningBudget: number('learningBudget', 0, 10_000_000),
    wfhPerMonth: number('wfhPerMonth', 0, 31),
    wfhNoticeHours: number('wfhNoticeHours', 0, 720),
    sickNoteFromDays: number('sickNoteFromDays', 1, 30),
    probationMonths: number('probationMonths', 0, 24),
    internPerMonth: number('internPerMonth', 0, 5, 0.5),
    internPerYear: number('internPerYear', 0, 60, 0.5),
    encashAfterMonths: number('encashAfterMonths', 0, 120),
  })
  .superRefine((rules, ctx) => {
    const refuse = (key: keyof CompanyRules, why: string) =>
      ctx.addIssue({ code: 'custom', path: [key], message: `${RULE_NAMES[key]} ${why}` });
    const [start, end, late, flex] = [
      rules.workStart,
      rules.workEnd,
      rules.lateFrom,
      rules.flexLatest,
    ].map(minutesOf);
    // The rest is measured against the day, so a day that ends before it starts is reported alone.
    if (end <= start) return refuse('workEnd', 'must be after work starts.');
    if (late < start || late >= end)
      return refuse('lateFrom', 'cannot be before work starts, and must be before it ends.');
    if (flex < start || flex >= end)
      refuse('flexLatest', 'cannot be before work starts, and must be before it ends.');
    if (start + rules.reviewAfterMinutes < late || start + rules.reviewAfterMinutes >= end)
      refuse(
        'reviewAfterMinutes',
        'cannot come before the time people count as late, or after the working day.',
      );
    if (rules.halfDayUnderMinutes > end - start - rules.lunchMinutes)
      refuse('halfDayUnderMinutes', 'cannot need more work than a whole day without lunch has.');
  });

const longDate = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${date}T12:00:00Z`),
  );

/** The start of every company's first rules, before any date the HRMS works with. */
export const OPENING = '2000-01-01';

/**
 * Why rules cannot start on a date, or null. `begun` is whether anyone has checked in, and `last` is
 * when the newest saved version starts.
 */
export function startProblem(
  from: string,
  now: { today: string; begun: boolean; last: string | null },
): string | null {
  if (now.begun && from <= now.today) return 'Choose a date after today.';
  // There is nothing to rewrite yet, and leave looks back to when people joined. Rules that began on
  // a later day would leave the time before it to the standard ones, which are another company's.
  if (!now.begun && from !== OPENING)
    return 'Nobody has checked in yet, so the rules apply from the start and need no date. Reload the page and save them again.';
  // Every version holds all the rules, so an earlier one would be undone when that one starts.
  if (now.last && from < now.last)
    return `Another change starts on ${longDate(now.last)}. Change or remove that one first.`;
  return null;
}

/** The same for the same saved versions, whichever order a database gives the fields in. */
export function basisOf(saved: RuleBook): string {
  const sorted = (_key: string, value: any) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value;
  return createHash('sha256').update(JSON.stringify(saved, sorted)).digest('hex').slice(0, 32);
}

/** What differs between two sets of rules: each rule with its old and new value. */
export function changedRules(before: CompanyRules, after: CompanyRules) {
  const keys = Object.keys(RULE_NAMES) as (keyof CompanyRules)[];
  return Object.fromEntries(
    keys
      .filter((key) => !isDeepStrictEqual(before[key], after[key]))
      .map((key) => [key, [before[key], after[key]]]),
  );
}
