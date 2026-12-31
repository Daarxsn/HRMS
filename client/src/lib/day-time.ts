import { useEffect, useState } from 'react';
import { toInstant } from './api';
import { TIME_ZONE } from './zone';

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
});

/** Minutes since midnight on the company's clock for a stored time, so it can be placed on a day's line. */
export function indiaMinute(value?: string | number | Date | null): number | null {
  const date = toInstant(value);
  if (!date) return null;
  const [hours, minutes] = clock.format(date).split(':').map(Number);
  return hours * 60 + minutes;
}

/** "9 am" for a whole hour. */
export const hourLabel = (minute: number) => {
  const hour = Math.floor(minute / 60) % 24;
  return `${hour % 12 || 12} ${hour < 12 ? 'am' : 'pm'}`;
};

/** "3 h 05 min", for reading at a glance. */
export const spanLabel = (minutes: number) =>
  `${Math.floor(minutes / 60)} h ${String(Math.max(0, minutes) % 60).padStart(2, '0')} min`;

/** The calendar day before a YYYY-MM-DD one. */
export const dayBefore = (date: string) => {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
};

/**
 * A shift from yesterday that is still open in the small hours, so it can be closed after midnight.
 * Later in the day an open shift is a forgotten check-out, which needs a correction instead.
 */
export function openNightShift(rows: any[], today: string, now: number) {
  if ((indiaMinute(now) ?? 1440) >= 6 * 60) return null;
  if (rows.some((row) => row.attendance_date === today && row.check_in_at)) return null;
  const yesterday = dayBefore(today);
  return (
    rows.find((row) => row.attendance_date === yesterday && row.check_in_at && !row.check_out_at) ||
    null
  );
}

/** The current time, refreshed every half minute while the page is open. */
export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** "11:20 am" for a minute of the day. */
export const clockLabel = (minute: number) => {
  const hour = Math.floor(minute / 60) % 24;
  return `${hour % 12 || 12}:${String(minute % 60).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`;
};

/**
 * When someone was at work today, in minutes since midnight. Null without a check-in; `out` is null
 * while they are still in, and midnight for a shift that ran past it.
 */
export function shiftSpan(row: any): { in: number; out: number | null } | null {
  const inAt = indiaMinute(row?.check_in_at);
  const outAt = indiaMinute(row?.check_out_at);
  if (inAt === null) return null;
  return { in: inAt, out: outAt === null ? null : outAt < inAt ? 1440 : outAt };
}

/** The people who were at work at a minute of the day, in the order they arrived. */
export const atWorkAt = (rows: any[], minute: number) =>
  rows
    .map((row) => ({ row, span: shiftSpan(row) }))
    .filter(({ span }) => span && span.in <= minute && (span.out === null || span.out > minute))
    .sort((a, b) => a.span!.in - b.span!.in)
    .map(({ row }) => row);
