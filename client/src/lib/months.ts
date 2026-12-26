/** "2027-01" as "January 2027", or just "January". */
export const monthName = (month: string, withYear = true) =>
  new Intl.DateTimeFormat('en-IN', {
    month: 'long',
    ...(withYear ? { year: 'numeric' } : {}),
  }).format(new Date(`${month}-15T12:00:00`));

/** The month `count` after (or, below zero, before) another. */
export const addMonths = (month: string, count: number) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + count, 1))
    .toISOString()
    .slice(0, 7);

/** "1 day", "2 days", "0.5 days". */
export const dayCount = (days: number) => `${days} ${days === 1 ? 'day' : 'days'}`;

export type MonthTotals = {
  workingDays: number;
  present: number;
  leaveDays: number;
  absent: number;
  late: number;
  halfDays: number;
  wfh: number;
  missingCheckOuts: number;
};

/** A month in one line: "22 working days: 19 present, 1 on leave, 2 absent". */
export const monthLine = (t: MonthTotals) =>
  `${t.workingDays} working ${t.workingDays === 1 ? 'day' : 'days'}: ${t.present} present${t.leaveDays ? `, ${t.leaveDays} on leave` : ''}, ${t.absent} absent`;
