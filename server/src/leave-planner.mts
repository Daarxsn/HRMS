// The leave planner's rules: which days to take off for the longest breaks. No database here: the
// route loads the calendar, the balances and what is already booked, and this works out the answer.
import { nationalHolidays } from './policy.mts';
import { isDayOff, rulesOn, type RuleBook } from './rules.mts';

const SHORT_LIST = 6;
const LONG_LIST = 4;

type LeaveType = 'CASUAL' | 'EARNED' | 'FLOATING';
export type PlannerBalance = { casual: number; earned: number; floating: number };
export type PlannerInput = {
  /** The first and last day that can be asked for. */
  from: string;
  to: string;
  /** The company calendar for every year between them. */
  holidays: { date: string; name: string; kind: string }[];
  /** Full days already asked for or approved, with their leave type. */
  taken: Map<string, string>;
  /** Days that cannot be asked for, such as a day with a work-from-home request. */
  blocked: Set<string>;
  /** What is left in each calendar year. */
  balances: Map<number, PlannerBalance>;
  book: RuleBook;
};
export type BreakPart = {
  type: string;
  startDate: string;
  endDate: string;
  days: number;
  /** Already asked for, so there is nothing left to do for it. */
  requested: boolean;
};
export type Break = {
  startDate: string;
  endDate: string;
  daysOff: number;
  /** Leave days it takes, counting any already asked for. */
  leaveDays: number;
  floatingDays: number;
  holidays: { date: string; name: string; kind: 'FIXED' | 'FLOATING' }[];
  parts: BreakPart[];
};

const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const span = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000) + 1;
/** Working days in the busiest kind of week the company has. */
const fullWeek = (book: RuleBook, date: string) =>
  7 -
  Math.min(
    ...[1, 2, 3, 4, 5].map(
      (week) => rulesOn(book, date).daysOff.filter((off) => off.weeks.includes(week)).length,
    ),
  );
/** Days off in a row that this many leave days give in a week without holidays. */
const ordinary = (leaveDays: number, workdays: number) =>
  leaveDays + (7 - workdays) * (1 + Math.floor(leaveDays / workdays));

export function planBreaks(input: PlannerInput): { short: Break[]; long: Break[] } {
  const fixed = new Map<string, string>();
  const floating = new Map<string, string>();
  for (const h of input.holidays) (h.kind === 'FLOATING' ? floating : fixed).set(h.date, h.name);
  // A year either side, so a break that touches New Year sees the days beyond it.
  for (
    let year = Number(input.from.slice(0, 4)) - 1;
    year <= Number(input.to.slice(0, 4)) + 1;
    year++
  )
    for (const { date, name } of nationalHolidays(year, input.book)) fixed.set(date, name);
  const isOff = (date: string) => isDayOff(input.book, date) || fixed.has(date);

  const found: (Break & { gain: number; spent: number })[] = [];
  for (let first = input.from; first <= input.to; first = addDays(first, 1)) {
    if (isOff(first) || input.blocked.has(first)) continue;
    let startDate = first;
    while (isOff(addDays(startDate, -1))) startDate = addDays(startDate, -1);
    // Next to leave already booked, the longer break that includes it is the one to show.
    if (input.taken.has(addDays(startDate, -1))) continue;
    const days: string[] = [];
    for (
      let last = first;
      // A request, and the balance it uses, belongs to one calendar year.
      last <= input.to && last.slice(0, 4) === first.slice(0, 4) && !input.blocked.has(last);
      last = addDays(last, 1)
    ) {
      if (isOff(last)) continue;
      days.push(last);
      if (days.filter((d) => !floating.has(d)).length > fullWeek(input.book, first)) break;
      let endDate = last;
      while (isOff(addDays(endDate, 1))) endDate = addDays(endDate, 1);
      if (input.taken.has(addDays(endDate, 1))) continue;
      const suggestion = suggest(startDate, endDate, days);
      if (suggestion) found.push(suggestion);
    }
  }

  function suggest(startDate: string, endDate: string, days: string[]) {
    const left = input.balances.get(Number(days[0].slice(0, 4)));
    if (!left) return null;
    // A floating holiday uses floating leave while there is some, and any other leave after that.
    let floatingLeft = Math.floor(left.floating);
    const planned = days.map((date) => {
      const booked = input.taken.get(date);
      if (booked) return { date, type: booked, requested: true };
      const useFloating = floating.has(date) && floatingLeft > 0;
      if (useFloating) floatingLeft -= 1;
      return { date, type: useFloating ? 'FLOATING' : '', requested: false };
    });
    if (planned.every((d) => d.requested)) return null;
    const needed = planned.filter((d) => !d.type).length;
    // Earned leave first: casual leave is shared with sick days.
    const type: LeaveType | null =
      Math.floor(left.earned) >= needed
        ? 'EARNED'
        : Math.floor(left.casual) >= needed
          ? 'CASUAL'
          : null;
    if (needed && !type) return null;
    for (const d of planned) if (!d.type) d.type = type!;

    const floatingDays = planned.filter((d) => d.type === 'FLOATING').length;
    const spent = planned.length - floatingDays;
    // The most ordinary leave days one suggestion asks for is a full working week.
    const workdays = fullWeek(input.book, days[0]);
    if (spent > workdays) return null;
    const daysOff = span(startDate, endDate);
    const gain = daysOff - ordinary(spent, workdays);
    if (daysOff < 3 || gain < 1) return null;

    const parts: BreakPart[] = [];
    for (const d of planned) {
      const part = parts.at(-1);
      if (part && part.type === d.type && part.requested === d.requested) {
        part.endDate = d.date;
        part.days += 1;
      } else
        parts.push({
          type: d.type,
          startDate: d.date,
          endDate: d.date,
          days: 1,
          requested: d.requested,
        });
    }
    const holidays: Break['holidays'] = [];
    for (let date = startDate; date <= endDate; date = addDays(date, 1))
      if (fixed.has(date)) holidays.push({ date, name: fixed.get(date)!, kind: 'FIXED' });
      else if (floating.has(date))
        holidays.push({ date, name: floating.get(date)!, kind: 'FLOATING' });
    // Where only some Saturdays are off, a longer weekend is not news without a holiday in it.
    if (!holidays.length) return null;
    return {
      startDate,
      endDate,
      daysOff,
      leaveDays: planned.length,
      floatingDays,
      holidays,
      parts,
      gain,
      spent,
    };
  }

  // The most extra days off first, then whatever costs the least leave, then the soonest.
  found.sort(
    (a, b) =>
      b.gain - a.gain ||
      a.spent - b.spent ||
      a.floatingDays - b.floatingDays ||
      a.startDate.localeCompare(b.startDate),
  );
  const choose = (list: typeof found, most: number): Break[] => {
    const chosen: typeof found = [];
    for (const b of list) {
      if (chosen.length === most) break;
      if (chosen.every((c) => c.endDate < b.startDate || c.startDate > b.endDate)) chosen.push(b);
    }
    return chosen
      .sort((a, b) => a.startDate.localeCompare(b.startDate))
      .map(({ gain: _gain, spent: _spent, ...b }) => b);
  };
  return {
    short: choose(
      found.filter((b) => b.daysOff <= 4),
      SHORT_LIST,
    ),
    long: choose(
      found.filter((b) => b.daysOff > 4),
      LONG_LIST,
    ),
  };
}
