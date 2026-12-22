// WFH requests, the holiday calendar and private attachments on the Firestore backend. Needs the
// emulator, a copy of the test data and an API started with DATA_BACKEND=firestore on port 3201.
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 node scripts/firestore-checks/workplace.mjs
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
const login = async (email) => {
  const r = await fetch(`${API}/auth/demo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  return (r.headers.get('set-cookie') || '').split(';')[0];
};
const call = (c, method, path, body, raw) =>
  fetch(`${API}${path}`, {
    method,
    headers: { cookie: c, ...(raw ? {} : { 'content-type': 'application/json' }) },
    body: raw || (body ? JSON.stringify(body) : undefined),
  });
const json = async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) });
const emp = async (email) =>
  (await db.collection('employees').where('email_lower', '==', email).get()).docs[0];
const guardId = (employeeId, date) =>
  `uq_wfh_active_employee_day__${encodeURIComponent(employeeId)}__${date}`;

const kabir = await emp('kabir.joshi@example.test');
const mira = await emp('mira.desai@example.test');
await kabir.ref.update({ wfh_enabled: 1 });
// Start clean: remove this employee's WFH requests, their guards and anything on the test dates.
for (const d of (await db.collection('wfh_requests').where('employee_id', '==', kabir.id).get())
  .docs)
  await d.ref.delete();
for (const d of (await db.collection('_unique').where('table', '==', 'wfh_requests').get()).docs)
  if (d.id.includes(encodeURIComponent(kabir.id))) await d.ref.delete();
for (const c of ['leave_requests', 'attendance_records'])
  for (const d of (await db.collection(c).where('employee_id', '==', kabir.id).get()).docs)
    await d.ref.delete();
await db
  .collection('system_settings')
  .doc('wfh_monthly_cap')
  .set({ setting_key: 'wfh_monthly_cap', setting_value: '4' }, { merge: true });

const k = await login('kabir.joshi@example.test');
const m = await login('mira.desai@example.test');
const admin = await login('om.admin@example.test');
const wfh = (date, kind = 'PLANNED') =>
  call(k, 'POST', '/wfh', { date, kind, reason: 'Plumber visit at home' });

// --- calendar
const cal = await json(await call(k, 'GET', '/calendar?year=2027'));
const dates = (cal.body.holidays || []).map((h) => h.date);
check(
  'calendar includes the national holidays',
  ['2027-01-26', '2027-08-15', '2027-10-02'].every((d) => dates.includes(d)),
);
check('calendar is sorted by date', dates.join() === [...dates].sort().join());
check(
  'calendar rejects a silly year',
  (await call(k, 'GET', '/calendar?year=1999')).status === 400,
);
check(
  'employees cannot add holidays',
  (await call(k, 'POST', '/calendar', { date: '2027-03-17', name: 'Test day', kind: 'FIXED' }))
    .status === 403,
);
check(
  'admin adds a holiday',
  (await call(admin, 'POST', '/calendar', { date: '2027-03-17', name: 'Test day', kind: 'FIXED' }))
    .status === 201,
);
const created = (await db.collection('company_holidays').doc('2027-03-17').get()).data();
await new Promise((r) => setTimeout(r, 1100));
check(
  'admin renames it on the same date',
  (
    await call(admin, 'POST', '/calendar', {
      date: '2027-03-17',
      name: 'Renamed day',
      kind: 'FIXED',
    })
  ).status === 201,
);
const renamed = (await db.collection('company_holidays').doc('2027-03-17').get()).data();
check(
  'renaming keeps the original created_at',
  renamed.name === 'Renamed day' && renamed.created_at === created.created_at,
);
check('WFH on a fixed holiday is refused', (await wfh('2027-03-17')).status === 400);
check(
  'national holidays cannot be deleted',
  (await call(admin, 'DELETE', '/calendar/2027-01-26')).status === 400,
);
check(
  'admin deletes the holiday',
  (await call(admin, 'DELETE', '/calendar/2027-03-17')).status === 200,
);
check(
  'deleting it again is a 404',
  (await call(admin, 'DELETE', '/calendar/2027-03-17')).status === 404,
);

// --- WFH: validation unchanged
check(
  'WFH not enabled is refused',
  (
    await call(m, 'POST', '/wfh', {
      date: '2027-03-15',
      kind: 'PLANNED',
      reason: 'Plumber visit at home',
    })
  ).status === 403,
);
check('a Sunday is refused', (await wfh('2027-03-14')).status === 400);
check(
  'emergency WFH for a future date is refused',
  (await wfh('2027-03-15', 'EMERGENCY')).status === 400,
);
check(
  'admins cannot request WFH',
  (
    await call(admin, 'POST', '/wfh', {
      date: '2027-03-15',
      kind: 'PLANNED',
      reason: 'Plumber visit at home',
    })
  ).status === 403,
);

// --- WFH: create, duplicate, guard
const r1 = await json(await wfh('2027-03-15'));
check('planned WFH request created', r1.status === 201 && Boolean(r1.body.id));
const doc1 = (await db.collection('wfh_requests').doc(r1.body.id).get()).data();
check(
  'stored as PENDING with active_request_date set',
  doc1?.status === 'PENDING' && doc1?.active_request_date === '2027-03-15',
);
check(
  'the active-day guard exists',
  (await db.collection('_unique').doc(guardId(kabir.id, '2027-03-15')).get()).exists,
);
check(
  'a second request for the same day is refused (409)',
  (await wfh('2027-03-15')).status === 409,
);

// --- conflicts with other request types
await db
  .collection('leave_requests')
  .doc('chk-leave-full')
  .set({
    id: 'chk-leave-full',
    employee_id: kabir.id,
    leave_type: 'CASUAL',
    start_date: '2027-03-16',
    end_date: '2027-03-18',
    days: 3,
    status: 'APPROVED',
    half_day: null,
  });
check('a day inside approved leave is refused', (await wfh('2027-03-16')).status === 409);
await db
  .collection('leave_requests')
  .doc('chk-leave-half')
  .set({
    id: 'chk-leave-half',
    employee_id: kabir.id,
    leave_type: 'CASUAL',
    start_date: '2027-03-19',
    end_date: '2027-03-19',
    days: 0.5,
    status: 'APPROVED',
    half_day: 'FIRST',
  });
const halfOk = await json(await wfh('2027-03-19'));
check(
  'a half-day leave does not block WFH (as in MySQL)',
  halfOk.status === 201,
  `status ${halfOk.status}`,
);
await db
  .collection('attendance_records')
  .doc('chk-att')
  .set({ id: 'chk-att', employee_id: kabir.id, attendance_date: '2027-03-20' });
check(
  'a day with attendance already recorded is refused',
  (await wfh('2027-03-20')).status === 409,
);

// --- monthly cap, under concurrency. Two used so far (15th, 19th); cap 4 leaves two slots.
const dates5 = ['2027-03-22', '2027-03-23', '2027-03-24', '2027-03-25', '2027-03-26'];
const burst = await Promise.all(dates5.map((d) => wfh(d).then((r) => r.status)));
const active = (
  await db
    .collection('wfh_requests')
    .where('employee_id', '==', kabir.id)
    .where('status', 'in', ['PENDING', 'APPROVED'])
    .get()
).size;
check(
  'five simultaneous requests cannot exceed the monthly cap',
  burst.filter((s) => s === 201).length === 2 && active === 4,
  `results ${burst.join(',')}; active ${active}`,
);

// --- same day, under concurrency
await db.collection('system_settings').doc('wfh_monthly_cap').update({ setting_value: '20' });
const same = await Promise.all([0, 1, 2, 3, 4].map(() => wfh('2027-03-29').then((r) => r.status)));
const onDay = (
  await db
    .collection('wfh_requests')
    .where('employee_id', '==', kabir.id)
    .where('request_date', '==', '2027-03-29')
    .get()
).size;
check(
  'five simultaneous requests for one day create exactly one',
  same.filter((s) => s === 201).length === 1 && onDay === 1,
  `results ${same.join(',')}; stored ${onDay}`,
);

// --- listing
const list = await json(await call(k, 'GET', '/wfh'));
const listed = (list.body.requests || []).map((x) => x.request_date);
check(
  'lists my requests newest first',
  listed.length >= 5 && listed.join() === [...listed].sort().reverse().join(),
  listed.slice(0, 3).join(','),
);
check('reports the monthly cap', list.body.monthlyCap === 20);

// --- cancellation
check(
  "cannot cancel someone else's request",
  (await call(m, 'DELETE', `/wfh/${r1.body.id}`)).status === 409,
);
check('cancel my request', (await call(k, 'DELETE', `/wfh/${r1.body.id}`)).status === 200);
const after = (await db.collection('wfh_requests').doc(r1.body.id).get()).data();
check(
  'stored as CANCELLED with the active day cleared',
  after.status === 'CANCELLED' && after.active_request_date === null,
);
check(
  'the active-day guard is released',
  !(await db.collection('_unique').doc(guardId(kabir.id, '2027-03-15')).get()).exists,
);
check(
  'cancelling twice is refused',
  (await call(k, 'DELETE', `/wfh/${r1.body.id}`)).status === 409,
);
check(
  'the same day can be requested again after cancelling',
  (await wfh('2027-03-15')).status === 201,
);

// --- attachments
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const fileForm = (bytes, name, type) => {
  const f = new FormData();
  f.append('file', new Blob([bytes], { type }), name);
  return f;
};
const up = await json(
  await call(m, 'POST', '/files', null, fileForm(pdf, 'note.pdf', 'application/pdf')),
);
check('upload a private attachment', up.status === 201 && Boolean(up.body.id));
check(
  'attachment recorded in Firestore',
  (await db.collection('attachments').doc(up.body.id).get()).data()?.uploaded_by === mira.id,
);
const own = await call(m, 'GET', `/files/${up.body.id}`);
check(
  'the owner downloads the same bytes',
  own.status === 200 && Buffer.from(await own.arrayBuffer()).equals(pdf),
);
check(
  'another employee cannot see it',
  (await call(k, 'GET', `/files/${up.body.id}`)).status === 404,
);
check('an admin can see it', (await call(admin, 'GET', `/files/${up.body.id}`)).status === 200);
await db
  .collection('leave_requests')
  .doc('chk-leave-att')
  .set({
    id: 'chk-leave-att',
    employee_id: kabir.id,
    attachment_id: up.body.id,
    status: 'PENDING',
  });
check(
  'an employee whose leave uses it can see it',
  (await call(k, 'GET', `/files/${up.body.id}`)).status === 200,
);
check(
  'a PDF named .png is refused',
  (await call(m, 'POST', '/files', null, fileForm(pdf, 'note.png', 'image/png'))).status === 400,
);
check('an unknown file id is a 404', (await call(m, 'GET', '/files/not-a-real-id')).status === 404);

// tidy up test documents
for (const id of ['chk-leave-full', 'chk-leave-half', 'chk-leave-att'])
  await db.collection('leave_requests').doc(id).delete();
await db.collection('attendance_records').doc('chk-att').delete();
await db.collection('system_settings').doc('wfh_monthly_cap').update({ setting_value: '4' });
await kabir.ref.update({ wfh_enabled: 0 });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
