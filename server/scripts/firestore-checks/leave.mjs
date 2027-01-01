// Leave and encashment writes on the Firestore backend: the rules that stop leave being overspent or
// double-booked, including under concurrency. Needs the emulator, the copied test data (a plain
// reseed, without seed-leave-history.sql) and an API started with DATA_BACKEND=firestore on port 3201.
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 node scripts/firestore-checks/leave.mjs
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
initializeApp({ projectId: 'demo-hrms' });
const db = getFirestore();
const API = 'http://127.0.0.1:3201/api';
let pass = 0,
  fail = 0;
const check = (name, ok, extra = '') => {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  (' + extra + ')' : ''}`);
};
const login = async (u) => {
  const r = await fetch(`${API}/auth/demo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: `${u}@example.test` }),
  });
  return (r.headers.get('set-cookie') || '').split(';')[0];
};
const call = (c, method, path, body) =>
  fetch(`${API}${path}`, {
    method,
    headers: { cookie: c, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
const json = async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) });
const emp = async (u) =>
  (await db.collection('employees').where('email_lower', '==', `${u}@example.test`).get()).docs[0];
const casualLeft = async (c) =>
  (await json(await call(c, 'GET', '/leave/balances'))).body.balances.find(
    (b) => b.type === 'CASUAL',
  ).remaining;

const kabir = await emp('kabir.joshi');
for (const c of ['leave_requests', 'wfh_requests', 'attendance_records'])
  for (const d of (await db.collection(c).where('employee_id', '==', kabir.id).get()).docs)
    await d.ref.delete();

const k = await login('kabir.joshi');
const other = await login('mira.desai');
const intern = await login('dev.malhotra');
const aarav = await login('aarav.mehta');
const admin = await login('om.admin');
const leave = (c, type, startDate, endDate = startDate, extra = {}) =>
  call(c, 'POST', '/leave', {
    type,
    startDate,
    endDate,
    reason: 'Personal errand to run',
    ...extra,
  });

// --- a normal request
const start = await casualLeft(k);
const r1 = await json(await leave(k, 'CASUAL', '2027-03-08'));
check('casual leave request created', r1.status === 201 && r1.body.days === 1);
const doc1 = (await db.collection('leave_requests').doc(r1.body.id).get()).data();
check(
  'stored as PENDING with days in MySQL\'s "1.00" format',
  doc1?.status === 'PENDING' && doc1?.days === '1.00',
);
// The balance screen shows this year's pools; a request draws on the pool of its own year (by design:
// the year-aware check that stopped one pool being spent twice). So prove the display with the next
// working day too, as long as this year still has one.
const indiaNow = () => new Date(Date.now() + 5.5 * 3600_000);
const now = await casualLeft(k);
check(
  'a request draws on the balance of its own year only',
  now === start - (indiaNow().getUTCFullYear() === 2027 ? 1 : 0),
  `${start} -> ${now}`,
);
const holidays = new Set(
  (await db.collection('company_holidays').get()).docs.map((d) =>
    String(d.data().holiday_date).slice(0, 10),
  ),
);
const soon = indiaNow();
do soon.setUTCDate(soon.getUTCDate() + 1);
while (soon.getUTCDay() === 0 || holidays.has(soon.toISOString().slice(0, 10)));
if (soon.getUTCFullYear() === indiaNow().getUTCFullYear()) {
  const thisYear = await json(await leave(k, 'CASUAL', soon.toISOString().slice(0, 10)));
  check(
    'a pending request for this year reduces the balance shown',
    thisYear.status === 201 && (await casualLeft(k)) === now - 1,
    `${now} -> ${await casualLeft(k)}`,
  );
  await call(k, 'DELETE', `/leave/${thisYear.body.id}`);
}
check(
  'an overlapping request is refused (409)',
  (await leave(k, 'CASUAL', '2027-03-08')).status === 409,
);
check(
  'a request larger than the balance is refused',
  (await leave(k, 'CASUAL', '2027-04-05', '2027-04-17')).status === 400,
);
check(
  "a 3-day sick leave without a doctor's note is refused",
  (await leave(k, 'SICK', '2027-04-19', '2027-04-21')).status === 400,
);
check(
  'an intern cannot take Earned Leave',
  (await leave(intern, 'EARNED', '2027-03-09')).status === 400,
);
check(
  'leave spanning two years must be split',
  (await leave(k, 'CASUAL', '2027-12-31', '2028-01-03')).status === 400,
);

// --- half-day leave coexists with WFH; a full day does not
await db.collection('wfh_requests').doc('chk-wfh').set({
  id: 'chk-wfh',
  employee_id: kabir.id,
  request_date: '2027-03-10',
  status: 'APPROVED',
  active_request_date: '2027-03-10',
});
check(
  'full-day leave on an approved WFH day is refused',
  (await leave(k, 'CASUAL', '2027-03-10')).status === 409,
);
const half = await json(await leave(k, 'CASUAL', '2027-03-10', '2027-03-10', { halfDay: 'FIRST' }));
check(
  'half-day leave on an approved WFH day is allowed',
  half.status === 201 && half.body.days === 0.5,
);
check(
  'half-day stored as "0.50"',
  (await db.collection('leave_requests').doc(half.body.id).get()).data()?.days === '0.50',
);

// --- overspending under concurrency: fire more 2-day requests than the balance can hold
const left = 8 - 1 - 0.5; // the 2027 pool: 8 days, minus the pending 2027-03-08 day and the half day above
const dates = [
  ['2027-05-03', '2027-05-04'],
  ['2027-05-10', '2027-05-11'],
  ['2027-05-17', '2027-05-18'],
  ['2027-05-24', '2027-05-25'],
  ['2027-05-31', '2027-06-01'],
  ['2027-06-07', '2027-06-08'],
];
const burst = await Promise.all(
  dates.map(([s, e]) => leave(k, 'CASUAL', s, e).then((r) => r.status)),
);
const ok = burst.filter((s) => s === 201).length;
check(
  'six simultaneous 2-day requests: only as many as the 2027 pool holds',
  ok === Math.floor(left / 2),
  `${left} days left; ${ok} accepted (${burst.join(',')})`,
);
// Exactly half a 2027 day should remain: one more half day fits, the next does not.
check(
  'exactly half a 2027 day remains: a half-day request fits',
  (await leave(k, 'CASUAL', '2027-06-14', '2027-06-14', { halfDay: 'FIRST' })).status === 201,
);
check(
  'and the pool is now empty: the next half day is refused',
  (await leave(k, 'CASUAL', '2027-06-21', '2027-06-21', { halfDay: 'FIRST' })).status === 400,
);

// --- Learning Time Off and withdrawal: a second employee, so neither person hits the leave rate
// limit (20 changes per 15 minutes) inside one run.
const anaya = await emp('anaya.patel');
const a = await login('anaya.patel');
check('learning time off accepted', (await leave(a, 'LEARNING', '2027-07-05')).status === 201);
check(
  'a second request that would pass 2 days in the quarter is refused',
  (await leave(a, 'LEARNING', '2027-08-02', '2027-08-03')).status === 400,
);
check(
  'the next quarter has its own allowance',
  (await leave(a, 'LEARNING', '2027-10-04')).status === 201,
);

const mine = await json(await leave(a, 'CASUAL', '2027-03-15'));
check(
  "cannot withdraw someone else's request",
  (await call(other, 'DELETE', `/leave/${mine.body.id}`)).status === 409,
);
check(
  'withdraw my pending request',
  (await call(a, 'DELETE', `/leave/${mine.body.id}`)).status === 200,
);
check(
  'stored as CANCELLED',
  (await db.collection('leave_requests').doc(mine.body.id).get()).data()?.status === 'CANCELLED',
);
check(
  'withdrawing twice is refused',
  (await call(a, 'DELETE', `/leave/${mine.body.id}`)).status === 409,
);
check(
  'the day can be requested again after withdrawing',
  (await leave(a, 'CASUAL', '2027-03-15')).status === 201,
);

// --- encashment
const elig = await json(await call(aarav, 'GET', '/leave/encashment/eligibility'));
const max = elig.body.maxEncashableDays;
check(
  'eligibility reports an encashable balance',
  elig.status === 200 && elig.body.isEligible === true && max >= 1,
  `max ${max}`,
);
check(
  'encashing more than the balance is refused',
  (await call(aarav, 'POST', '/leave/encashment', { days: max + 1 })).status === 400,
);
const encBurst = await Promise.all(
  [0, 1, 2].map(() =>
    call(aarav, 'POST', '/leave/encashment', { days: max, reason: 'Year end' }).then(
      (r) => r.status,
    ),
  ),
);
check(
  'three simultaneous full-balance encashments: exactly one accepted',
  encBurst.filter((s) => s === 201).length === 1,
  encBurst.join(','),
);
const after = await json(await call(aarav, 'GET', '/leave/encashment/eligibility'));
check(
  'nothing left to encash afterwards',
  after.body.maxEncashableDays === 0,
  `max now ${after.body.maxEncashableDays}`,
);
const joined = (await kabir.ref.get()).data().joined_on;
await kabir.ref.update({ joined_on: '2026-06-01' }); // under 12 months as of today
const young = await json(await call(k, 'POST', '/leave/encashment', { days: 1 }));
check(
  'under 12 months of service cannot encash',
  young.status === 400 && /12 months/.test(young.body.error || ''),
  young.body.error,
);
await kabir.ref.update({ joined_on: joined });

// --- review: two admins acting at once on one request
const pending = (
  await json(await call(admin, 'GET', '/leave/admin/encashments'))
).body.encashments.find((e) => e.status === 'PENDING');
check('admin list shows pending encashments with names', Boolean(pending?.full_name));
check(
  'a second request while one is waiting is refused (409)',
  (await call(aarav, 'POST', '/leave/encashment', { days: 1 })).status === 409,
);
check(
  'employees cannot review',
  (
    await call(aarav, 'POST', `/leave/admin/encashments/${pending.id}/review`, {
      status: 'APPROVED',
    })
  ).status === 403,
);
const owner = pending.employee_id;
const notesBefore = (await db.collection('notifications').where('employee_id', '==', owner).get())
  .size;
const reviews = await Promise.all([
  call(admin, 'POST', `/leave/admin/encashments/${pending.id}/review`, { status: 'APPROVED' }).then(
    (r) => r.status,
  ),
  call(admin, 'POST', `/leave/admin/encashments/${pending.id}/review`, {
    status: 'REJECTED',
    rejection_reason: 'Duplicate',
  }).then((r) => r.status),
]);
const decided = (await db.collection('leave_encashments').doc(pending.id).get()).data();
const notesAfter = (await db.collection('notifications').where('employee_id', '==', owner).get())
  .size;
check(
  'two simultaneous reviews: exactly one succeeds',
  reviews.filter((s) => s === 200).length === 1 && reviews.includes(409),
  reviews.join(','),
);
check(
  'the employee gets exactly one decision notification',
  notesAfter - notesBefore === 1,
  `${notesAfter - notesBefore} new`,
);
check(
  'the decision is recorded with reviewer and time',
  ['APPROVED', 'REJECTED'].includes(decided.status) &&
    Boolean(decided.reviewed_by) &&
    Boolean(decided.reviewed_at),
);

await db.collection('wfh_requests').doc('chk-wfh').delete();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
