// Firestore only. One summary document per employee per month (`attendance_months`), holding a copy
// of each day's attendance record and how many temporary exits it had. Firestore bills per document
// read, so a year for 30 people is 360 reads from here instead of about 9,000 from
// attendance_records.
//
// attendance_records stays the source of truth. Every write to it goes through createAttendance or
// updateAttendance, which change the summary in the same transaction, so the two cannot drift apart.
import { FieldValue } from 'firebase-admin/firestore';
import { firestore, stamped, uniqueGuard } from './firestore.mts';

type Tx = FirebaseFirestore.Transaction;
type Key = { id: string; employee_id: string; attendance_date: string };

const monthId = (employee: string, date: string) => `${employee}__${date.slice(0, 7)}`;

function mergeDay(tx: Tx, record: Key, fields: Record<string, unknown>) {
  const date = String(record.attendance_date).slice(0, 10);
  tx.set(
    firestore().collection('attendance_months').doc(monthId(record.employee_id, date)),
    { employee_id: record.employee_id, month: date.slice(0, 7), days: { [date]: fields } },
    { merge: true },
  );
}

/** Stores a new day, with the guard that allows one record per employee per day. */
export function createAttendance(tx: Tx, row: Key & Record<string, unknown>) {
  tx.create(uniqueGuard('uq_attendance_employee_date', row)!, {
    table: 'attendance_records',
    id: row.id,
  });
  tx.set(firestore().collection('attendance_records').doc(row.id), row);
  mergeDay(tx, row, row);
}

/** Changes a stored day. `record` is the row as read in this transaction. */
export function updateAttendance(tx: Tx, record: Key, fields: Record<string, unknown>) {
  const update = stamped('attendance_records', fields);
  tx.update(firestore().collection('attendance_records').doc(record.id), update);
  mergeDay(tx, record, update);
}

/** Counts one more temporary exit from a stored day. */
export function countExit(tx: Tx, record: Key) {
  mergeDay(tx, record, { exit_count: FieldValue.increment(1) });
}

/**
 * Attendance records dated `from` to `to`, for one employee or everyone, in no particular order.
 * A single day reads the records themselves; anything longer reads the month summaries, whose rows
 * also carry `exit_count`.
 */
export async function attendanceBetween(from: string, to: string, employee?: string | null) {
  const db = firestore();
  const scope = (collection: string): FirebaseFirestore.Query =>
    employee
      ? db.collection(collection).where('employee_id', '==', employee)
      : db.collection(collection);
  if (from === to) {
    const snap = await scope('attendance_records').where('attendance_date', '==', from).get();
    return snap.docs.map((d): any => ({ id: d.id, ...d.data() }));
  }
  const snap = await scope('attendance_months')
    .where('month', '>=', from.slice(0, 7))
    .where('month', '<=', to.slice(0, 7))
    .get();
  return snap.docs
    .flatMap((d): any[] => Object.values(d.get('days')))
    .filter((r) => r.attendance_date >= from && r.attendance_date <= to);
}
