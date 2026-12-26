// Attendance writes on the Firestore backend: check-in and check-out (office-network gate, geofence,
// WFH permission, leave conflicts, open earlier shifts, birthday passes), corrections, flex-start
// requests and temporary exits, including under concurrency. Needs the emulator, the copied test data
// (a reseed, then seed-leave-history.sql and seed-attendance-history.sql) and two APIs
// started with DATA_BACKEND=firestore: port 3201 trusting this machine as the office
// network (the development default), and port 3202 with OFFICE_NETWORK_IPS=203.0.113.9, so this
// machine is off the office network.
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 node scripts/firestore-checks/attendance.mjs
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { plantSummary } from './plant.mjs';
initializeApp({ projectId: 'demo-hrms' });
const db = getFirestore();
const OFFICE = 'http://127.0.0.1:3201/api';
const AWAY = 'http://127.0.0.1:3202/api';
let pass = 0,
  fail = 0;
const check = (name, ok, extra = '') => {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  (' + extra + ')' : ''}`);
};
const login = async (u) => {
  const r = await fetch(`${OFFICE}/auth/demo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: `${u}@example.test` }),
  });
  return (r.headers.get('set-cookie') || '').split(';')[0];
};
const call = (c, method, path, body, base = OFFICE) =>
  fetch(`${base}${path}`, {
    method,
    headers: { cookie: c, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
const json = async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) });
const emp = async (u) =>
  (await db.collection('employees').where('email_lower', '==', `${u}@example.test`).get()).docs[0];
const recordsOf = async (id) =>
  (await db.collection('attendance_records').where('employee_id', '==', id).get()).docs.map((d) =>
    d.data(),
  );
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const UTC = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/;
const settings = Object.fromEntries(
  (await db.collection('system_settings').get()).docs.map((d) => [d.id, d.data().setting_value]),
);
const office = {
  latitude: Number(settings.office_latitude),
  longitude: Number(settings.office_longitude),
};
const started = new Date().toISOString().slice(0, 19).replace('T', ' ');

const users = [
  'kabir.joshi',
  'rohan.nair',
  'tara.rao',
  'sana.khan',
  'priya.shah',
  'aarav.mehta',
  'anaya.patel',
  'dev.malhotra',
  'mira.desai',
];
const E = {},
  C = {};
for (const u of users) {
  E[u] = await emp(u);
  C[u] = await login(u);
}

// --- check-in on the office network
const k1 = await json(
  await call(C['kabir.joshi'], 'POST', '/attendance/check-in', { method: 'WIFI' }),
);
check(
  'Wi-Fi check-in on the office network is accepted',
  k1.status === 201 && k1.body.method === 'WIFI',
  JSON.stringify(k1.body).slice(0, 120),
);
const kRec = (await db.collection('attendance_records').doc(k1.body.attendanceId).get()).data();
check(
  'stored like MySQL: date, UTC check-in time, no check-out, flag 0, no coordinates',
  kRec?.attendance_date === today &&
    UTC.test(kRec?.check_in_at) &&
    kRec?.check_out_at === null &&
    kRec?.correction_pending === 0 &&
    kRec?.check_in_latitude === null &&
    kRec?.check_in_method === 'WIFI',
);
check(
  'status follows the lateness rule',
  ['ON_TIME', 'LATE_ENTRY'].includes(kRec?.status) && kRec.status === k1.body.status,
);
check(
  'the one-record-per-day guard is created',
  (await db.collection('_unique').get()).docs.some(
    (d) => d.data().table === 'attendance_records' && d.data().id === k1.body.attendanceId,
  ),
);
const kAudit = (
  await db.collection('audit_logs').where('entity_id', '==', k1.body.attendanceId).get()
).docs.map((d) => d.data());
check(
  'the check-in audit entry is written with it',
  kAudit.length === 1 &&
    kAudit[0].action === 'ATTENDANCE_CHECK_IN' &&
    JSON.parse(kAudit[0].details_json).prior_open_shift_count === 0,
);
const k2 = await json(
  await call(C['kabir.joshi'], 'POST', '/attendance/check-in', { method: 'WIFI' }),
);
check('a second check-in the same day is refused (409)', k2.status === 409, k2.body.error);

// --- concurrency: five simultaneous check-ins make exactly one record
const burst = await Promise.all(
  Array.from({ length: 5 }, () =>
    call(C['rohan.nair'], 'POST', '/attendance/check-in', { method: 'WIFI' }).then((r) => r.status),
  ),
);
const rohanToday = (await recordsOf(E['rohan.nair'].id)).filter((r) => r.attendance_date === today);
check(
  'five simultaneous check-ins: one accepted, one record',
  burst.filter((s) => s === 201).length === 1 &&
    rohanToday.length === 1 &&
    burst.every((s) => s === 201 || s === 409),
  burst.join(','),
);

// --- GPS inside the geofence
const t1 = await json(
  await call(C['tara.rao'], 'POST', '/attendance/check-in', {
    method: 'GPS',
    ...office,
    accuracy: 12.345,
  }),
);
const tRec = (
  await db.collection('attendance_records').doc(String(t1.body.attendanceId)).get()
).data();
check(
  'GPS check-in inside the geofence is recorded as GPS',
  t1.status === 201 && t1.body.method === 'GPS',
);
check(
  "coordinates stored in MySQL's DECIMAL formats",
  tRec?.check_in_latitude === office.latitude.toFixed(7) &&
    tRec?.check_in_accuracy_m === '12.35' &&
    tRec?.check_in_distance_m === '0.00',
  `${tRec?.check_in_latitude} ${tRec?.check_in_accuracy_m} ${tRec?.check_in_distance_m}`,
);

// --- off the office network (port 3202)
const s1 = await json(
  await call(C['sana.khan'], 'POST', '/attendance/check-in', { method: 'WIFI' }, AWAY),
);
check('Wi-Fi check-in off the office network is refused (403)', s1.status === 403, s1.body.error);
const s2 = await json(
  await call(
    C['sana.khan'],
    'POST',
    '/attendance/check-in',
    { method: 'GPS', latitude: office.latitude + 0.05, longitude: office.longitude, accuracy: 10 },
    AWAY,
  ),
);
check(
  'GPS outside the geofence off the network is refused (422)',
  s2.status === 422 && /outside the/.test(s2.body.error),
  s2.body.error,
);
const s3 = await json(
  await call(
    C['sana.khan'],
    'POST',
    '/attendance/check-in',
    { method: 'GPS', ...office, accuracy: 10 },
    AWAY,
  ),
);
check(
  'GPS inside the geofence still needs the office network (403)',
  s3.status === 403,
  s3.body.error,
);
check(
  'no record was written for the refused check-ins',
  (await recordsOf(E['sana.khan'].id)).length === 0,
);

// --- WFH permission
const p1 = await json(
  await call(C['priya.shah'], 'POST', '/attendance/check-in', { method: 'WFH' }),
);
check(
  'WFH check-in without permission or approval is refused (403)',
  p1.status === 403,
  p1.body.error,
);
const a1 = await json(
  await call(C['aarav.mehta'], 'POST', '/attendance/check-in', { method: 'GPS' }, AWAY),
);
check(
  'a standing-WFH employee sending GPS is checked in as WFH, even off the network',
  a1.status === 201 && a1.body.method === 'WFH',
  JSON.stringify(a1.body).slice(0, 100),
);

// --- leave covering today
const leaveId = 'att-check-leave-' + Date.now();
await db.collection('leave_requests').doc(leaveId).set({
  id: leaveId,
  employee_id: E['anaya.patel'].id,
  leave_type: 'CASUAL',
  start_date: today,
  end_date: today,
  days: '1.00',
  half_day: null,
  status: 'APPROVED',
  reason: 'check',
  created_at: started,
});
const i1 = await json(
  await call(C['anaya.patel'], 'POST', '/attendance/check-in', { method: 'WIFI' }),
);
check(
  'check-in on a day of approved full-day leave is refused (409)',
  i1.status === 409,
  i1.body.error,
);

// --- an earlier shift left open
const oldId = 'att-check-open-' + Date.now();
const oldShift = {
  id: oldId,
  employee_id: E['dev.malhotra'].id,
  attendance_date: '2026-12-10',
  check_in_at: '2026-12-10 04:00:00',
  check_out_at: null,
  check_in_method: 'WIFI',
  check_out_method: null,
  status: 'ON_TIME',
  correction_pending: 0,
  created_at: '2026-12-10 04:00:00',
  updated_at: '2026-12-10 04:00:00',
};
await db.collection('attendance_records').doc(oldId).set(oldShift);
await plantSummary(db, oldShift);
const d1 = await json(
  await call(C['dev.malhotra'], 'POST', '/attendance/check-in', { method: 'WIFI' }),
);
check(
  'an earlier open shift does not block today; it is reported for review',
  d1.status === 201 &&
    d1.body.warning?.code === 'PRIOR_OPEN_SHIFT_REQUIRES_REVIEW' &&
    d1.body.warning.count === 1,
  JSON.stringify(d1.body.warning || d1.body).slice(0, 120),
);
check(
  'the earlier open shift is left untouched',
  JSON.stringify((await db.collection('attendance_records').doc(oldId).get()).data()) ===
    JSON.stringify(oldShift),
);

// --- temporary exits
const x1 = await json(
  await call(C['kabir.joshi'], 'POST', '/attendance/exits', { reason: 'Bank' }),
);
check('a temporary exit starts from an open shift', x1.status === 201);
check(
  'a second open exit is refused (409)',
  (await call(C['kabir.joshi'], 'POST', '/attendance/exits', {})).status === 409,
);
const cur = await json(await call(C['kabir.joshi'], 'GET', '/attendance/exits/current'));
check(
  'the current exit is returned',
  cur.body.exit?.id === x1.body.id &&
    cur.body.exit?.reason === 'Bank' &&
    UTC.test(cur.body.exit?.left_at),
);
check(
  'someone else cannot close it (404)',
  (await call(C['rohan.nair'], 'PATCH', `/attendance/exits/${x1.body.id}/return`)).status === 404,
);
check(
  'the owner closes it',
  (await call(C['kabir.joshi'], 'PATCH', `/attendance/exits/${x1.body.id}/return`)).status === 200,
);
check(
  'closing it twice is refused (404)',
  (await call(C['kabir.joshi'], 'PATCH', `/attendance/exits/${x1.body.id}/return`)).status === 404,
);
check(
  'no current exit after returning',
  (await json(await call(C['kabir.joshi'], 'GET', '/attendance/exits/current'))).body.exit === null,
);
check(
  'an exit needs a shift started today (409)',
  (await call(C['sana.khan'], 'POST', '/attendance/exits', {})).status === 409,
);
const xb = await Promise.all(
  Array.from({ length: 4 }, () =>
    call(C['rohan.nair'], 'POST', '/attendance/exits', {}).then((r) => r.status),
  ),
);
const rohanExits = (
  await db.collection('temporary_exits').where('employee_id', '==', E['rohan.nair'].id).get()
).size;
check(
  'four simultaneous exits: exactly one opened',
  xb.filter((s) => s === 201).length === 1 && rohanExits === 1,
  xb.join(','),
);

// --- check-out
const passId = 'att-check-pass-' + Date.now();
await db.collection('birthday_passes').doc(passId).set({
  id: passId,
  employee_id: E['kabir.joshi'].id,
  pass_date: today,
  status: 'AVAILABLE',
  claimed_at: null,
  created_at: started,
});
const before = (await db.collection('attendance_records').doc(k1.body.attendanceId).get()).data();
await new Promise((r) => setTimeout(r, 1100));
const o1 = await json(
  await call(C['kabir.joshi'], 'POST', '/attendance/check-out', { method: 'WIFI' }),
);
const after = (await db.collection('attendance_records').doc(k1.body.attendanceId).get()).data();
check(
  'check-out closes the shift',
  o1.status === 200 &&
    o1.body.method === 'WIFI' &&
    UTC.test(after.check_out_at) &&
    after.check_out_method === 'WIFI',
);
check(
  'a shift shorter than lunch is flagged for review, net time 0',
  o1.body.shortShiftReviewRequired === true &&
    o1.body.workedMinutes === 0 &&
    o1.body.elapsedMinutes === 0,
);
check('updated_at moves on check-out', after.updated_at > before.updated_at);
const pass1 = (await db.collection('birthday_passes').doc(passId).get()).data();
check("today's birthday pass is claimed", pass1.status === 'CLAIMED' && UTC.test(pass1.claimed_at));
const outAudit = (
  await db.collection('audit_logs').where('entity_id', '==', k1.body.attendanceId).get()
).docs
  .map((d) => d.data())
  .find((a) => a.action === 'ATTENDANCE_CHECK_OUT');
check(
  'the check-out audit entry records the pass and the lunch rule',
  JSON.parse(outAudit?.details_json || '{}').birthday_pass_applied === true &&
    JSON.parse(outAudit.details_json).lunch_minutes >= 0,
);
check(
  'a second check-out is refused (409)',
  (await call(C['kabir.joshi'], 'POST', '/attendance/check-out', { method: 'WIFI' })).status ===
    409,
);
const o2 = await json(
  await call(C['rohan.nair'], 'POST', '/attendance/check-out', { method: 'GPS' }, AWAY),
);
check(
  'check-out off the network and without GPS is recorded as OFF_PREMISES',
  o2.status === 200 && o2.body.method === 'OFF_PREMISES',
  JSON.stringify(o2.body),
);
check(
  'a WFH check-out of an office shift is refused (403)',
  (await call(C['tara.rao'], 'POST', '/attendance/check-out', { method: 'WFH' })).status === 403,
);
const o3 = await json(
  await call(C['aarav.mehta'], 'POST', '/attendance/check-out', { method: 'GPS' }, AWAY),
);
check('a WFH shift checks out as WFH', o3.status === 200 && o3.body.method === 'WFH');
const ob = await Promise.all(
  Array.from({ length: 4 }, () =>
    call(C['tara.rao'], 'POST', '/attendance/check-out', { method: 'WIFI' }).then((r) => r.status),
  ),
);
check(
  'four simultaneous check-outs: exactly one succeeds',
  ob.filter((s) => s === 200).length === 1,
  ob.join(','),
);
const o4 = await json(
  await call(C['dev.malhotra'], 'POST', '/attendance/check-out', { method: 'WIFI' }),
);
const devDocs = await recordsOf(E['dev.malhotra'].id);
check(
  "check-out closes today's shift before an older open one",
  o4.status === 200 &&
    devDocs.find((r) => r.attendance_date === today)?.check_out_at &&
    devDocs.find((r) => r.id === oldId)?.check_out_at === null,
);

// --- corrections
const corr = (c, date, extra = {}) =>
  call(c, 'POST', '/attendance/corrections', {
    date,
    requestedCheckOut: `${date}T12:30:00.000Z`,
    reason: 'Forgot to check out',
    ...extra,
  });
const c1 = await json(await corr(C['mira.desai'], '2026-12-01'));
const cDoc = (
  await db.collection('attendance_correction_requests').doc(String(c1.body.id)).get()
).data();
check(
  'a correction for a recorded day is filed',
  c1.status === 201 &&
    cDoc?.status === 'PENDING' &&
    cDoc?.attendance_id === 'a7700000-0000-4000-8000-000000000005',
);
check(
  'requested times stored as MySQL UTC strings',
  cDoc?.requested_check_out_at === '2026-12-01 12:30:00' && cDoc?.requested_check_in_at === null,
);
check(
  'the day is flagged as having a correction pending',
  (
    await db.collection('attendance_records').doc('a7700000-0000-4000-8000-000000000005').get()
  ).data().correction_pending === 1,
);
check(
  'a second pending correction for the day is refused (409)',
  (await corr(C['mira.desai'], '2026-12-01')).status === 409,
);
const c2 = await json(
  await corr(C['mira.desai'], '2026-12-15', { requestedCheckIn: '2026-12-15T04:00:00.000Z' }),
);
check(
  'only a check-out for a day with no check-in is refused (400)',
  (await corr(C['mira.desai'], '2026-12-14')).status === 400,
);
check(
  'a time on another day is refused (400)',
  (await corr(C['mira.desai'], '2026-12-14', { requestedCheckIn: '2026-12-10T04:00:00.000Z' }))
    .status === 400,
);
check(
  'a correction for a day with no record is filed without one',
  c2.status === 201 &&
    (await db.collection('attendance_correction_requests').doc(c2.body.id).get()).data()
      .attendance_id === null,
);
check('a future date is refused (400)', (await corr(C['mira.desai'], '2027-01-05')).status === 400);
check(
  'a day covered by full-day leave is refused (409)',
  // A minute ago, because a time still to come is refused for another reason.
  (
    await corr(C['anaya.patel'], today, {
      requestedCheckOut: new Date(Date.now() - 60_000).toISOString(),
    })
  ).status === 409,
);
const cb = await Promise.all(
  Array.from({ length: 4 }, () =>
    corr(C['mira.desai'], '2026-12-16', { requestedCheckIn: '2026-12-16T04:00:00.000Z' }).then(
      (r) => r.status,
    ),
  ),
);
check(
  'four simultaneous corrections for one day: exactly one filed',
  cb.filter((s) => s === 201).length === 1,
  cb.join(','),
);

// --- flex starts
const nextMonday = (() => {
  const d = new Date(`${today}T12:00:00Z`);
  do d.setUTCDate(d.getUTCDate() + 1);
  while (d.getUTCDay() !== 1);
  return d.toISOString().slice(0, 10);
})();
const flex = (c, date, startTime = '09:30') =>
  call(c, 'POST', '/attendance/flex-requests', { date, startTime, reason: 'Doctor appointment' });
const f1 = await json(await flex(C['sana.khan'], nextMonday));
const fDoc = (await db.collection('flex_start_requests').doc(String(f1.body.id)).get()).data();
check('a flex start on a future workday is filed', f1.status === 201 && fDoc?.status === 'PENDING');
check(
  "the start time is stored in MySQL's TIME format",
  fDoc?.requested_start_time === '09:30:00',
  fDoc?.requested_start_time,
);
check(
  'a second flex start for the day is refused (409)',
  (await flex(C['sana.khan'], nextMonday)).status === 409,
);
check(
  'a start outside 9:00–10:30 is refused (400)',
  (await flex(C['sana.khan'], nextMonday, '11:00')).status === 400,
);
const sunday = (() => {
  const d = new Date(`${nextMonday}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
})();
check('a Sunday is refused (400)', (await flex(C['sana.khan'], sunday)).status === 400);
check(
  'a day with attendance recorded is refused (409)',
  (await flex(C['kabir.joshi'], today)).status === 409,
);
check(
  'a day of full-day leave is refused (409)',
  (await flex(C['anaya.patel'], today)).status === 409,
);
check(
  'setup: a correction for today is filed',
  (
    await corr(C['mira.desai'], today, {
      requestedCheckIn: new Date(Date.now() - 60_000).toISOString(),
      requestedCheckOut: undefined,
    })
  ).status === 201,
);
check(
  'a day with a pending correction is refused (409)',
  (await flex(C['mira.desai'], today)).status === 409,
);
const fb = await Promise.all(
  Array.from({ length: 4 }, () => flex(C['tara.rao'], nextMonday).then((r) => r.status)),
);
check(
  'four simultaneous flex requests for one day: exactly one filed',
  fb.filter((s) => s === 201).length === 1,
  fb.join(','),
);

await db.collection('leave_requests').doc(leaveId).delete();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
