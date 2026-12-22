// Checks that every attendance_months summary matches the records and exits it summarises, both
// ways. Run it after the suites that write attendance (attendance.mjs, admin.mjs, the e2e tests):
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 node scripts/firestore-checks/months.mjs
import { isDeepStrictEqual } from 'node:util';
if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Emulator only.');
const { initializeApp } = await import('firebase-admin/app');
const { getFirestore } = await import('firebase-admin/firestore');
initializeApp({ projectId: 'demo-hrms' });
const db = getFirestore();
const all = async (name) => (await db.collection(name).get()).docs;

const exits = new Map();
for (const d of await all('temporary_exits'))
  exits.set(d.get('attendance_id'), (exits.get(d.get('attendance_id')) || 0) + 1);
const expected = new Map(
  (await all('attendance_records')).map((d) => [
    `${d.get('employee_id')}__${d.get('attendance_date')}`,
    { ...d.data(), exit_count: exits.get(d.id) || 0 },
  ]),
);
let wrong = 0;
let days = 0;
for (const doc of await all('attendance_months')) {
  for (const [date, day] of Object.entries(doc.get('days'))) {
    days += 1;
    const key = `${doc.get('employee_id')}__${date}`;
    const record = expected.get(key);
    expected.delete(key);
    if (
      doc.id === `${doc.get('employee_id')}__${date.slice(0, 7)}` &&
      isDeepStrictEqual(record, { ...day, exit_count: day.exit_count || 0 })
    )
      continue;
    wrong += 1;
    console.log('DIFF', doc.id, date, JSON.stringify({ record, day }));
  }
}
for (const key of expected.keys()) console.log('MISSING', key);
wrong += expected.size;
console.log(`${days} summarised days, ${wrong} wrong`);
process.exit(wrong || !days ? 1 : 0);
