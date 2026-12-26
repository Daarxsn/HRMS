export type Sky = 'sunrise' | 'day' | 'sunset' | 'night';

const puneClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/**
 * The light outside the window on the sign-in screen, by the clock in Pune wherever the device is.
 * The hours are wide enough for the earliest and latest sunrise and sunset of the year there.
 */
export function skyAt(now: Date): Sky {
  const [hours, minutes] = puneClock.format(now).split(':').map(Number);
  const time = hours * 60 + minutes;
  if (time >= 5 * 60 + 45 && time < 8 * 60) return 'sunrise';
  if (time >= 8 * 60 && time < 17 * 60) return 'day';
  if (time >= 17 * 60 && time < 19 * 60 + 15) return 'sunset';
  return 'night';
}
