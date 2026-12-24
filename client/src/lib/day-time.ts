import { useEffect, useState } from 'react';
import { toInstant } from './api';

/** Minutes since midnight in India for a stored time, so it can be placed on a day's line. */
export function indiaMinute(value?: string | number | Date | null): number | null {
  const date = toInstant(value);
  // India has one time zone and no clock changes: always UTC + 5:30.
  return date ? (Math.floor(date.getTime() / 60000) + 330) % 1440 : null;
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
