import { describe, expect, it } from 'vitest';
import {
  GROUPS,
  isTimeRule,
  OPENING,
  recordedChanges,
  changesBetween,
  firstOfNextMonth,
  type NumberRule,
} from '../client/src/lib/rule-changes';
import {
  changedRules,
  OPENING as SERVER_OPENING,
  RULE_NAMES,
  rulesSchema,
  STANDARD_RULES,
  type CompanyRules,
} from '../server/src/rules.mts';

const rows = GROUPS.flatMap((group) => group.rows);
const every = [1, 2, 3, 4, 5];
const words = (change: Partial<CompanyRules>) =>
  changesBetween(STANDARD_RULES, { ...STANDARD_RULES, ...change });

describe('the Company rules page', () => {
  it('has every rule once, by the name the server uses', () => {
    expect(Object.fromEntries(rows.map((row) => [row.key, row.name]))).toEqual(RULE_NAMES);
    expect(rows).toHaveLength(Object.keys(RULE_NAMES).length);
  });

  it('knows where a company’s first rules begin', () => {
    expect(OPENING).toBe(SERVER_OPENING);
  });

  it('allows the numbers the server allows', () => {
    const refused = (key: string, value: number) =>
      rulesSchema
        .safeParse({ ...STANDARD_RULES, [key]: value })
        .error?.issues.some((issue) => / must be a /.test(issue.message)) ?? false;
    for (const row of rows.filter((r): r is NumberRule => 'most' in r)) {
      const step = row.step ?? 1;
      const answers = [row.least, row.most, row.least + step].map((n) => refused(row.key, n));
      expect(answers, row.name).toEqual([false, false, false]);
      const outside = [row.least - step, row.most + step, row.least + step / 2];
      expect(
        outside.map((n) => refused(row.key, n)),
        row.name,
      ).toEqual([true, true, true]);
    }
    expect(rows.filter(isTimeRule).map((row) => row.key)).toEqual([
      'workStart',
      'workEnd',
      'lateFrom',
      'flexLatest',
    ]);
  });

  it('says what a change does', () => {
    expect(words({ lateFrom: '09:45' })).toEqual(['Late from 9:30 am becomes 9:45 am']);
    expect(words({ halfDayUnderMinutes: 240, lunchMinutes: 0 })).toEqual([
      'Lunch 30 minutes becomes none',
      'Half day under 4 hours 30 minutes of work becomes under 4 hours of work',
    ]);
    expect(words({ earnedCarryMax: 0, learningBudget: 1500000, probationMonths: 1 })).toEqual([
      'Most earned leave held 30 days becomes no limit',
      'Probation 4 months becomes 1 month',
      'Learning budget ₹24,000 becomes ₹15,00,000',
    ]);
    expect(
      words({
        daysOff: [
          { weekday: 6, weeks: [4, 2] },
          { weekday: 0, weeks: every },
        ],
      }),
    ).toEqual(['Weekly days off Sundays becomes Sundays and the 2nd and 4th Saturday']);
    expect(
      words({
        nationalHolidays: [
          { date: '01-26', name: 'Republic Day' },
          { date: '08-15', name: 'Freedom Day' },
          { date: '12-25', name: 'Christmas' },
        ],
      }),
    ).toEqual([
      'National holiday Independence Day on 15 August becomes Freedom Day',
      'National holiday Gandhi Jayanti on 2 October is removed',
      'National holiday Christmas on 25 December is added',
    ]);
  });

  it('sees a change exactly when the server does', () => {
    expect(words({})).toEqual([]);
    // The same days off in another order are no change. The server is never sent one.
    expect(words({ daysOff: [{ weeks: [5, 4, 3, 2, 1], weekday: 0 }] })).toEqual([]);
    for (const row of rows.filter((r): r is NumberRule => 'most' in r)) {
      const after = { ...STANDARD_RULES, [row.key]: STANDARD_RULES[row.key] + 1 };
      expect(changesBetween(STANDARD_RULES, after)).toHaveLength(1);
      expect(Object.keys(changedRules(STANDARD_RULES, after))).toEqual([row.key]);
    }
  });

  it('reads the audit trail', () => {
    const after = { ...STANDARD_RULES, lateFrom: '09:45', daysOff: [], floatingDays: 0 };
    expect(recordedChanges(changedRules(STANDARD_RULES, after) as any)).toEqual(
      changesBetween(STANDARD_RULES, after),
    );
  });

  it('starts on the first of next month', () => {
    expect(firstOfNextMonth('2026-12-31')).toBe('2027-01-01');
    expect(firstOfNextMonth('2027-01-31')).toBe('2027-02-01');
  });
});
