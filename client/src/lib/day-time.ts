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

/** The current time, refreshed every half minute while the page is open. */
export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
