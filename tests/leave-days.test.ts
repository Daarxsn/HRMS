import { describe, expect, it } from 'vitest';
import {
  countLeave,
  daysBetween,
  monthWeeks,
  quarterOf,
  type CalendarHoliday,
} from '../client/src/lib/leave-days';
import { atWorkAt, clockLabel, shiftSpan } from '../client/src/lib/day-time';
import { workingDaysInclusive } from '../server/src/policy.mts';
import { STANDARD_RULES, type RuleBook } from '../server/src/rules.mts';

const book: RuleBook = [{ from: '2000-01-01', rules: STANDARD_RULES }];
/** An office that closes on the 2nd and 4th Saturday, and on every Saturday from 10 February. */
const saturdays = (weeks: number[]) => ({
  ...STANDARD_RULES,
  daysOff: [...STANDARD_RULES.daysOff, { weekday: 6, weeks }],
});
const other: RuleBook = [
  { from: '2000-01-01', rules: saturdays([2, 4]) },
  { from: '2027-02-10', rules: saturdays([1, 2, 3, 4, 5]) },
];

const list: CalendarHoliday[] = [
  { date: '2027-01-14', name: 'Makar Sankranti', kind: 'FLOATING' },
  { date: '2027-01-26', name: 'Republic Day', kind: 'FIXED' },
];
const holidays = new Map(list.map((h) => [h.date, h]));

describe('leave days in the calendar', () => {
  it('skips Sundays and fixed holidays, and counts floating ones', () => {
    // Fri 22 to Wed 27: a Sunday and Republic Day fall out.
    expect(countLeave('2027-01-22', '2027-01-27', holidays, book)).toBe(4);
    expect(countLeave('2027-01-14', '2027-01-14', holidays, book)).toBe(1);
    expect(countLeave('2027-01-24', '2027-01-24', holidays, book)).toBe(0);
  });

  it.each([
    ['Sundays off', book],
    ['some Saturdays off, then all of them', other],
  ])('counts the same as the server for every start and length: %s', (_, rules) => {
    const fixed = new Set(['2027-01-26']);
    for (const start of daysBetween('2026-12-20', '2027-03-31'))
      for (const end of daysBetween(start, '2027-03-31'))
        if (
          countLeave(start, end, holidays, rules) !== workingDaysInclusive(start, end, rules, fixed)
        )
          throw new Error(`${start} to ${end}`);
    expect(countLeave('2027-02-01', '2027-02-28', holidays, rules)).toBe(rules === book ? 24 : 21);
  });

  it('gives nothing for dates that make no sense', () => {
    expect(daysBetween('2027-01-05', '2027-01-04')).toEqual([]);
    expect(daysBetween('0002-01-05', '2027-01-04')).toEqual([]);
    expect(daysBetween('', '2027-01-04')).toEqual([]);
  });

  it('lays out months, leap years included', () => {
    const february = monthWeeks('2028-02').flat();
    expect(february.filter(Boolean)).toHaveLength(29);
    expect(monthWeeks('2027-01')[0]).toEqual([
      null,
      null,
      null,
      null,
      null,
      '2027-01-01',
      '2027-01-02',
    ]);
    expect(quarterOf('2027-03-31')).toBe('2027Q1');
    expect(quarterOf('2027-04-01')).toBe('2027Q2');
  });
});

describe('who was at work', () => {
  // Stored times are UTC: 03:30 is 9:00 am in India.
  const rows = [
    { full_name: 'Late', check_in_at: '2027-01-04 05:30:00', check_out_at: null },
    { full_name: 'Early', check_in_at: '2027-01-04 03:30:00', check_out_at: '2027-01-04 08:30:00' },
    { full_name: 'Night', check_in_at: '2027-01-04 14:30:00', check_out_at: '2027-01-04 20:30:00' },
    { full_name: 'Away', check_in_at: null, check_out_at: null },
  ];
  const at = (minute: number) => atWorkAt(rows, minute).map((row) => row.full_name);

  it('counts from the check-in up to the check-out', () => {
    expect(at(539)).toEqual([]);
    expect(at(540)).toEqual(['Early']);
    expect(at(700)).toEqual(['Early', 'Late']);
    expect(at(840)).toEqual(['Late']);
  });

  it('keeps a night shift in until midnight', () => {
    expect(shiftSpan(rows[2])).toEqual({ in: 1200, out: 1440 });
    expect(at(1439)).toEqual(['Late', 'Night']);
  });

  it('writes the time in words', () => {
    expect([clockLabel(0), clockLabel(545), clockLabel(725)]).toEqual([
      '12:00 am',
      '9:05 am',
      '12:05 pm',
    ]);
  });
});
