import { describe, expect, it } from 'vitest';
import * as client from '../client/src/lib/rules';
import { daysBetween } from '../client/src/lib/leave-days';
import { nationalHolidays, probationAfter } from '../server/src/policy.mts';
import * as server from '../server/src/rules.mts';

const every = [1, 2, 3, 4, 5];
/** Saturdays become partly off, and probation shorter, in the middle of a month. */
const book: server.RuleBook = [
  { from: '2000-01-01', rules: server.STANDARD_RULES },
  {
    from: '2027-02-10',
    rules: {
      ...server.STANDARD_RULES,
      workStart: '10:00',
      probationMonths: 3,
      daysOff: [
        { weekday: 0, weeks: every },
        { weekday: 6, weeks: [2, 4] },
      ],
      nationalHolidays: [{ date: '03-17', name: 'Founders day' }],
    },
  },
];

describe('the rules in the browser', () => {
  it('reads every day as the server does', () => {
    const national = new Map(nationalHolidays('2027', book).map((h) => [h.date, h.name]));
    for (const date of daysBetween('2027-01-01', '2027-12-31')) {
      expect(client.rulesOn(book, date)).toBe(server.rulesOn(book, date));
      expect(client.isDayOff(book, date), date).toBe(server.isDayOff(book, date));
      expect(client.nationalHolidayOn(book, date)?.name, date).toBe(national.get(date));
    }
    expect(client.rulesOn(book, '1999-01-01')).toBe(book[0].rules);
  });

  it('ends probation on the same day', () => {
    for (const joined of daysBetween('2026-09-20', '2027-06-30'))
      expect(client.probationEnd(joined, book), joined).toBe(probationAfter(joined, book));
  });

  it('writes a span of time once per half day', () => {
    expect(client.timeSpan('09:00', '09:30')).toBe('9:00–9:30 AM');
    expect(client.timeSpan('09:00', '09:30', ' to ')).toBe('9:00 to 9:30 AM');
    expect(client.timeSpan('11:30', '12:15')).toBe('11:30 AM–12:15 PM');
    expect(client.timeSpan('10:00', '10:00')).toBe('10:00 AM');
  });
});
