// Reminders that no request sets off. The timer (timer-routes.mts) runs them every 15 minutes, so
// each must be safe to run again: claimReminder lets one through per person per day.
import { indiaDate, indiaTime, minutesOfTime, POLICY } from './policy.mts';
import { notify } from './security.mts';
import { claimReminder, listOpenShifts, releaseReminder } from './store/alert-store.mts';
import { getSetting } from './store/workplace-store.mts';

/** Minutes after the end of the working day before anyone is reminded. */
const CHECKOUT_GRACE = 15;

/** When someone's day ends: the usual end, moved by as much as HR moved their start. */
export function shiftEndMinutes(
  approvedStart: string | null | undefined,
  start: string = POLICY.standardStart,
  end: string = POLICY.standardEnd,
): number {
  const moved = approvedStart ? minutesOfTime(approvedStart) - minutesOfTime(start) : 0;
  return minutesOfTime(end) + Math.max(0, moved);
}

/** Reminds everyone who is still checked in after their day ended, once. Returns how many. */
export async function remindToCheckOut(now = new Date()): Promise<number> {
  const today = indiaDate(now);
  const minutes = minutesOfTime(indiaTime(now));
  const [start, end] = await Promise.all([
    getSetting('standard_start'),
    getSetting('standard_end'),
  ]);
  const day: [string, string] = [start || POLICY.standardStart, end || POLICY.standardEnd];
  // Nobody's day ends before the usual time, so most runs stop here.
  if (minutes < shiftEndMinutes(null, ...day) + CHECKOUT_GRACE) return 0;
  let reminded = 0;
  for (const shift of await listOpenShifts(today)) {
    if (minutes < shiftEndMinutes(shift.approved_start, ...day) + CHECKOUT_GRACE) continue;
    const id = `checkout_${shift.employee_id}`;
    if (!(await claimReminder(id, today))) continue;
    try {
      await notify(
        shift.employee_id,
        'You have not checked out yet',
        'Open Attendance to check out. If you have already left, ask for an attendance correction instead.',
        'UPDATE',
        { type: 'checkout', date: today },
      );
      reminded += 1;
    } catch (error) {
      await releaseReminder(id);
      throw error;
    }
  }
  return reminded;
}
