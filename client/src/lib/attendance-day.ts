// What one attendance row counts as, once HR has decided about a late arrival. The server applies
// the same rule to the monthly totals (summarizeAttendance in server/src/policy.mts).

/** The part of the day that counts as present, and the part that counts as absent. */
export function dayShare(row: any): { present: number; absent: number } {
  if (row?.status === 'ABSENT') return { present: 0, absent: 1 };
  if (row?.status !== 'ON_TIME' && row?.status !== 'LATE_ENTRY') return { present: 0, absent: 0 };
  const absent = row.late_review === 'FULL_DAY' ? 1 : row.late_review === 'HALF_DAY' ? 0.5 : 0;
  return { present: 1 - absent, absent };
}

/** Working from home that day: checked in remotely or, this morning, approved and still to check in. */
export const isRemoteDay = (row: any) => row?.check_in_method === 'WFH';

export const lateDecisionLabels: Record<string, string> = {
  PENDING: 'Waiting for HR',
  HALF_DAY: 'Half day off',
  FULL_DAY: 'Full day off',
  LATE_ONLY: 'Late only',
};

export const lateArrivalNotice =
  'You’re marked late. HR will decide if this is a half day or a full day off.';
