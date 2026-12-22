// For checks that write or delete an attendance record directly: the app keeps a copy of each day in
// attendance_months, so a planted record needs its copy too, or months.mjs reports it.
import { FieldPath, FieldValue } from 'firebase-admin/firestore';

const summary = (db, r) =>
  db.collection('attendance_months').doc(`${r.employee_id}__${r.attendance_date.slice(0, 7)}`);

export const plantSummary = (db, record) =>
  summary(db, record).set(
    {
      employee_id: record.employee_id,
      month: record.attendance_date.slice(0, 7),
      days: { [record.attendance_date]: record },
    },
    { merge: true },
  );

export async function unplantRecord(db, table, id) {
  const ref = db.collection(table).doc(id);
  const record = (await ref.get()).data();
  await ref.delete();
  if (table === 'attendance_records')
    await summary(db, record).update(
      new FieldPath('days', record.attendance_date),
      FieldValue.delete(),
    );
}
