import { describe, expect, it } from 'vitest';
import {
  STANDARD_RULES,
  isDayOff,
  rulesOn,
  rulesSchema,
  type CompanyRules,
  type RuleBook,
} from '../server/src/rules.mts';

const book = (rules: Partial<CompanyRules>, from = '2000-01-01'): RuleBook => [
  { from, rules: { ...STANDARD_RULES, ...rules } },
];
const everyWeek = [1, 2, 3, 4, 5];
const secondAndFourthSaturday = [
  { weekday: 0, weeks: everyWeek },
  { weekday: 6, weeks: [2, 4] },
];

describe('the rules of a company', () => {
  it('are Falchion Xeniaa’s when nothing else is saved', () => {
    expect(STANDARD_RULES).toEqual({
      workStart: '09:00',
      workEnd: '18:00',
      lateFrom: '09:30',
      flexLatest: '10:30',
      reviewAfterMinutes: 90,
      lunchMinutes: 30,
      halfDayUnderMinutes: 270,
      daysOff: [{ weekday: 0, weeks: everyWeek }],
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
    });
    expect(rulesSchema.parse(STANDARD_RULES)).toEqual(STANDARD_RULES);
  });

  it('can give some Saturdays off and not others', () => {
    const rules = book({ daysOff: secondAndFourthSaturday });
    expect(isDayOff(rules, '2027-01-09')).toBe(true);
    expect(isDayOff(rules, '2027-01-23')).toBe(true);
    expect(isDayOff(rules, '2027-01-02')).toBe(false);
    expect(isDayOff(rules, '2027-01-30')).toBe(false);
    expect(isDayOff(rules, '2027-01-10')).toBe(true); // a Sunday
  });

  it('change on their date and not before', () => {
    const change: RuleBook = [
      ...book({ lateFrom: '09:30' }),
      ...book({ lateFrom: '09:45' }, '2027-02-01'),
      ...book({ lateFrom: '10:00' }, '2027-03-01'),
    ];
    expect(rulesOn(change, '2027-01-31').lateFrom).toBe('09:30');
    expect(rulesOn(change, '2027-02-01').lateFrom).toBe('09:45');
    expect(rulesOn(change, '2027-02-28').lateFrom).toBe('09:45');
    expect(rulesOn(change, '2028-01-01').lateFrom).toBe('10:00');
    // Earlier than the first version: the first is all there is.
    expect(rulesOn(book({}, '2027-02-01'), '2026-05-05').lateFrom).toBe('09:30');
  });
});

describe('rules that make no sense', () => {
  const problem = (rules: Partial<Record<keyof CompanyRules, unknown>>) => {
    const result = rulesSchema.safeParse({ ...STANDARD_RULES, ...rules });
    return result.success ? '' : result.error.issues.map((issue) => issue.message).join(' ');
  };
  it.each([
    ['late before the day starts', { lateFrom: '08:59' }, 'Late from'],
    ['late after the day ends', { lateFrom: '18:00' }, 'Late from'],
    ['an end before the start', { workEnd: '08:00' }, 'End of work'],
    ['an end at the start', { workEnd: '09:00' }, 'End of work'],
    ['a flexible start before the usual one', { flexLatest: '08:30' }, 'Latest flexible start'],
    ['HR deciding before anyone is late', { reviewAfterMinutes: 10 }, 'HR decides after'],
    ['a half day longer than the day', { halfDayUnderMinutes: 511 }, 'Half day'],
    [
      'no working day at all',
      { daysOff: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, weeks: everyWeek })) },
      'Weekly days off',
    ],
    [
      'the same weekday twice',
      {
        daysOff: [
          { weekday: 6, weeks: [1] },
          { weekday: 6, weeks: [2] },
        ],
      },
      'Weekly days off',
    ],
    [
      'a date that does not exist',
      { nationalHolidays: [{ date: '02-30', name: 'Never' }] },
      'National holidays',
    ],
    [
      'two holidays on one date',
      {
        nationalHolidays: [
          { date: '05-01', name: 'One' },
          { date: '05-01', name: 'Two' },
        ],
      },
      'National holidays',
    ],
    ['a time that is not one', { workStart: '25:00' }, 'Start of work'],
    ['a negative number', { casualSickDays: -1 }, 'Casual and sick leave'],
    ['a missing rule', { wfhNoticeHours: undefined }, 'Work-from-home notice'],
    ['something that is not a number', { learningBudget: 'lots' }, 'Learning budget'],
  ])('refuses %s and names it', (_what, rules, name) => expect(problem(rules)).toContain(name));

  it('says one thing once', () =>
    expect(problem({ lateFrom: '08:59' })).toBe(
      'Late from cannot be before work starts, and must be before it ends.',
    ));
  it('accepts a late office with a leap-day holiday and half days of leave', () =>
    expect(
      problem({
        workStart: '10:00',
        workEnd: '19:00',
        lateFrom: '10:15',
        flexLatest: '12:00',
        reviewAfterMinutes: 60,
        earnedPerMonth: 1.5,
        nationalHolidays: [{ date: '02-29', name: 'Leap day' }],
      }),
    ).toBe(''));
});
