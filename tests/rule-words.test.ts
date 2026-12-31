import { describe, expect, it } from 'vitest';
import * as client from '../client/src/lib/rule-words';
import * as server from '../server/src/rule-words.mts';
import { STANDARD_RULES, type CompanyRules } from '../server/src/rules.mts';

const every = [1, 2, 3, 4, 5];
const off = (...daysOff: [number, number[]][]): CompanyRules => ({
  ...STANDARD_RULES,
  daysOff: daysOff.map(([weekday, weeks]) => ({ weekday, weeks })),
});

describe.each([
  ['server', server],
  ['client', client],
])('rules in words, %s', (_, words) => {
  it('says the hours', () => {
    expect(words.hoursWords(STANDARD_RULES)).toBe('9:00 am to 6:00 pm');
    expect(words.hoursWords({ ...STANDARD_RULES, workStart: '10:00', workEnd: '19:30' })).toBe(
      '10:00 am to 7:30 pm',
    );
    expect(words.clock('12:15')).toBe('12:15 pm');
    expect(words.clock('00:05')).toBe('12:05 am');
    expect(words.clock('09:00', 90)).toBe('10:30 am');
  });

  it.each([
    [off([0, every]), 'Monday to Saturday', 'Sundays and holidays'],
    [
      off([0, every], [6, [2, 4]]),
      'Monday to Friday, and the 1st, 3rd and 5th Saturday',
      'Sundays, the 2nd and 4th Saturday and holidays',
    ],
    [off([6, every], [0, every]), 'Monday to Friday', 'Saturdays, Sundays and holidays'],
    [off([5, every], [6, every]), 'Sunday to Thursday', 'Fridays, Saturdays and holidays'],
    [
      off([3, every], [0, every]),
      'Monday, Tuesday and Thursday to Saturday',
      'Wednesdays, Sundays and holidays',
    ],
    [off(), 'Every day', 'holidays'],
  ])('says the working days %#', (rules, working, free) => {
    expect(words.daysWords(rules)).toBe(working);
    expect(words.daysOffWords(rules)).toBe(free);
  });

  it('says days, money and small numbers', () => {
    expect([1, 2, 0.5].map(words.days)).toEqual(['1 day', '2 days', '0.5 days']);
    expect(words.rupees(24000)).toBe('₹24,000');
    expect([3, 12].map(words.numberWord)).toEqual(['three', '12']);
  });
});
