import { company } from './company';

/** The clock the company works by. "India" in the names of older helpers means this one. */
export const TIME_ZONE = company.timeZone;

/** How far a zone's clock is ahead of UTC at a moment, in milliseconds. */
function zoneOffset(instant: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(instant);
  const of = (type: string) => Number(parts.find((part) => part.type === type)!.value);
  const shown = Date.UTC(
    of('year'),
    of('month') - 1,
    of('day'),
    of('hour'),
    of('minute'),
    of('second'),
  );
  return shown - Math.floor(instant / 1000) * 1000;
}

/**
 * The moment a clock in the zone shows this date and time (YYYY-MM-DD and HH:MM). The same code is in
 * server/src/policy.mts: change both.
 */
export function instantAt(date: string, time: string, timeZone: string = TIME_ZONE): Date {
  const wall = Date.parse(`${date}T${time.length === 5 ? `${time}:00` : time}Z`);
  // The offset depends on the moment and the moment on the offset. The second look settles it when
  // the clocks change in between.
  const near = wall - zoneOffset(wall, timeZone);
  return new Date(wall - zoneOffset(near, timeZone));
}

/** "IST", or an offset such as "GMT+1" for a zone without a well-known short name. */
export const zoneLabel = (at: Date = new Date(), timeZone: string = TIME_ZONE) =>
  new Intl.DateTimeFormat('en-IN', { timeZone, timeZoneName: 'short' })
    .formatToParts(at)
    .find((part) => part.type === 'timeZoneName')!.value;
