// A check-in after 10:30 goes to HR, who decide whether it is a half day off, a full day off or late
// only. Runs against either backend; how to run it is in harness.mjs.
import { db, sql, row, rows, patchRow, check, login, call, finish } from './harness.mjs';

const run = Date.now().toString(36);
const om = await login('om.admin@example.test');
const priya = await login('priya.shah@example.test');
const now = new Date(Date.now() + 330 * 60000);
const day = (offset) => new Date(now.getTime() + offset * 86400000).toISOString().slice(0, 10);
const today = day(0);
const past = [-1, -2, -3].map(day).find((d) => new Date(`${d}T12:00:00Z`).getUTCDay() !== 0);
const isLateNow = now.toISOString().slice(11, 16) > '10:30' && now.getUTCDay() !== 0;

const create = async (n, userType = 'EMPLOYEE', worksAs) => {
  const email = `late.${n}.${run}@check.test`;
  const r = await call(om, 'POST', '/admin/users', {
    employeeCode: `LA-${run}-${n}`,
    fullName: `Late ${n}`,
    email,
    userType,
    worksAs,
    position: 'Tester',
    joinedOn: '2026-01-05',
  });
  if (r.status !== 201) throw new Error(`create ${n}: ${r.status} ${JSON.stringify(r.body)}`);
  return { id: r.body.id, email, cookie: await login(email) };
};
const punch = (who) => call(who.cookie, 'POST', '/attendance/check-in', { method: 'WIFI' });
const record = async (who, date = today) =>
  (await rows('attendance_records', { employee_id: who.id })).find(
    (r) => String(r.attendance_date).slice(0, 10) === date,
  );
/** Checks in, and makes it a late arrival when these checks run in the morning or on a Sunday. */
const arriveLate = async (who) => {
  const r = await punch(who);
  if (r.status !== 201) throw new Error(`check-in: ${r.status} ${JSON.stringify(r.body)}`);
  if (!isLateNow) {
    const fields = { status: 'LATE_ENTRY', late_review: 'PENDING' };
    await patchRow('attendance_records', r.body.attendanceId, fields);
    if (db)
      await db
        .collection('attendance_months')
        .doc(`${who.id}__${today.slice(0, 7)}`)
        .set({ days: { [today]: fields } }, { merge: true });
  }
  return { ...r.body, id: r.body.attendanceId };
};
const queue = async () => (await call(om, 'GET', '/admin/approvals')).body.approvals;
const decide = (cookie, id, decision, current = 'PENDING', note) =>
  call(cookie, 'POST', `/admin/late-arrivals/${id}`, { decision, current, note });
const totals = async (who, from = today, to = today) => {
  const r = await call(
    om,
    'GET',
    `/admin/leave-attendance-summary/${who.id}?from=${from}&to=${to}`,
  );
  return (r.body.rows?.[0] || r.body.row || r.body).attendance;
};
const is = (t, present, absent, awaitingHr) =>
  t.present === present && t.absent === absent && t.awaitingHr === awaitingHr;

// ---- arriving late
const asha = await create('asha');
const late = await arriveLate(asha);
if (isLateNow)
  check('a check-in now is late and goes to HR', late.status === 'LATE_ENTRY' && late.lateReview);
const inQueue = async (id) => (await queue()).find((x) => x.type === 'late' && x.id === id);
const item = await inQueue(late.id);
check(
  'it is in the requests queue with the time and no reason yet',
  item?.full_name === 'Late asha' && item.current_check_in_at && item.reason === null,
  item,
);
const dash = (await call(om, 'GET', '/admin/dashboard')).body.stats.pending;
check('the dashboard counts it', dash === (await queue()).length, dash);
if (isLateNow)
  check(
    'administrators are told',
    (await rows('notifications', { title: 'Late arrival needs a decision' })).some((n) =>
      n.body.includes('Late asha'),
    ),
  );
if (now.getUTCDay() !== 0)
  check(
    'it counts as present until HR decides',
    is(await totals(asha), 1, 0, 1),
    await totals(asha),
  );

// ---- the reason
const explain = (who, reason, id = late.id) =>
  call(who.cookie, 'POST', `/attendance/${id}/late-reason`, { reason });
const ben = await create('ben');
check('nobody else can add a reason', (await explain(ben, 'Not my day')).status === 409);
check('an empty reason is refused', (await explain(asha, '  ')).status === 400);
check('the person can add one', (await explain(asha, 'Client visit in Baner')).status === 200);
check('and send the same one again', (await explain(asha, 'Client visit in Baner')).status === 200);
check('HR sees it', (await inQueue(late.id))?.reason === 'Client visit in Baner');

// ---- the decision
check(
  'an employee cannot decide',
  (await decide(asha.cookie, late.id, 'LATE_ONLY')).status === 403,
);
check('an unknown decision is refused', (await decide(om, late.id, 'APPROVED')).status === 400);
check(
  'a day that was never late is not found',
  (await decide(om, crypto.randomUUID(), 'HALF_DAY')).status === 404,
);
const boss = await create('boss', 'ADMIN');
const bossLate = await arriveLate(boss);
check(
  'an administrator cannot decide their own',
  (await decide(boss.cookie, bossLate.id, 'LATE_ONLY')).status === 403,
);
check('another one can', (await decide(om, bossLate.id, 'LATE_ONLY')).status === 200);
const both = await Promise.all([
  decide(om, late.id, 'HALF_DAY', 'PENDING', 'Please call ahead'),
  decide(priya, late.id, 'HALF_DAY', 'PENDING', 'Please call ahead'),
]);
check(
  'when two decide at once, only one counts',
  both
    .map((r) => r.status)
    .sort()
    .join() === '200,409',
  both,
);
check('it leaves the queue', !(await inQueue(late.id)));
const weekdayTotals = now.getUTCDay() !== 0;
if (weekdayTotals)
  check('a half day off is 0.5 absent', is(await totals(asha), 0.5, 0.5, 0), await totals(asha));
const mine = (await call(asha.cookie, 'GET', `/attendance?from=${today}&to=${today}`)).body.records;
check(
  'the person sees the decision and the note',
  mine[0].late_review === 'HALF_DAY' && mine[0].late_review_note === 'Please call ahead',
  mine[0],
);
const told = await rows('notifications', { employee_id: asha.id });
check('and is notified once', told.filter((n) => /half day off/.test(n.body)).length === 1, told);
check('the reason is closed after that', (await explain(asha, 'One more thing')).status === 409);
check('HR can change it', (await decide(om, late.id, 'FULL_DAY', 'HALF_DAY')).status === 200);
if (weekdayTotals)
  check('a full day off is 1 absent', is(await totals(asha), 0, 1, 0), await totals(asha));
const logs = (await rows('audit_logs', { entity_id: late.id })).filter(
  (l) => l.action === 'LATE_ARRIVAL_DECIDED',
);
check('both decisions are in the audit log', logs.length === 2, logs);
check(
  'late only is a full working day',
  (await decide(om, late.id, 'LATE_ONLY', 'FULL_DAY')).status === 200,
);
if (weekdayTotals) check('with nothing taken off', is(await totals(asha), 1, 0, 0));
const listed = async (from) =>
  (await call(om, 'GET', `/admin/attendance?from=${from}&to=${today}`)).body.records.find(
    (r) => r.id === late.id,
  );
check(
  'one day and longer reports agree',
  (await listed(today)).late_review === 'LATE_ONLY' &&
    (await listed(past)).late_review === 'LATE_ONLY',
);

// ---- leave for the morning
const morningLeave = async (who) => {
  const r = await call(who.cookie, 'POST', '/leave', {
    type: 'SICK',
    startDate: today,
    endDate: today,
    halfDay: 'FIRST',
    reason: 'Unwell in the morning',
  });
  if (r.status !== 201) return r;
  const [leave] = await rows('leave_requests', { employee_id: who.id });
  return call(om, 'POST', `/admin/approvals/leave/${leave.id}`, { decision: 'APPROVED' });
};
const cara = await create('cara');
const early = await morningLeave(cara);
if (weekdayTotals) {
  check('leave for this morning is approved', early.status === 200, early);
  const r = await punch(cara);
  check('arriving after it does not go to HR', r.status === 201 && r.body.lateReview === false, r);
  const dev = await create('dev');
  await arriveLate(dev);
  check('leave approved afterwards', (await morningLeave(dev)).status === 200);
  check('settles a late arrival too', ((await record(dev)).late_review ?? null) === null);
  check('and it is half present, half leave', is(await totals(dev), 0.5, 0, 0), await totals(dev));
}

// ---- corrections
const correct = async (who, date, from, to) => {
  const iso = (t) => (t ? new Date(`${date}T${t}:00+05:30`).toISOString() : undefined);
  const r = await call(who.cookie, 'POST', '/attendance/corrections', {
    date,
    requestedCheckIn: iso(from),
    requestedCheckOut: iso(to),
    reason: 'Checking late corrections',
  });
  if (r.status !== 201) return r;
  const request = (await rows('attendance_correction_requests', { employee_id: who.id })).find(
    (x) => x.status === 'PENDING',
  );
  return call(om, 'POST', `/admin/approvals/correction/${request.id}`, { decision: 'APPROVED' });
};
const eli = await create('eli');
const added = await correct(eli, past, '11:15', '19:00');
check('a day added with an 11:15 arrival', added.status === 200, added);
const corrected = await record(eli, past);
check('goes to HR', corrected?.late_review === 'PENDING', corrected);
await decide(om, corrected.id, 'HALF_DAY');
check('fixing only its check-out', (await correct(eli, past, undefined, '18:30')).status === 200);
const kept = await record(eli, past);
check('keeps the decision', kept.late_review === 'HALF_DAY' && kept.late_reviewed_by, kept);
await correct(eli, past, '12:40', undefined);
const moved = await record(eli, past);
check(
  'a later arrival time asks again',
  moved.late_review === 'PENDING' && (moved.late_reviewed_by ?? null) === null,
  moved,
);
await correct(eli, past, '10:05', undefined);
const fixed = await record(eli, past);
check(
  'a 10:05 arrival is only late',
  fixed.status === 'LATE_ENTRY' && (fixed.late_review ?? null) === null,
  fixed,
);

// ---- approved work from home without a check-in
const gia = await create('gia');
const wfhRow = {
  id: crypto.randomUUID(),
  employee_id: gia.id,
  request_date: past,
  request_kind: 'PLANNED',
  reason: 'Checking an unused WFH day',
  status: 'APPROVED',
};
if (db) await db.collection('wfh_requests').doc(wfhRow.id).set(wfhRow);
else await sql.query('INSERT INTO wfh_requests SET ?', [wfhRow]);
const seen = async (cookie, path) =>
  (await call(cookie, 'GET', `${path}?from=${past}&to=${past}`)).body.records.filter(
    (r) => !r.employee_id || r.employee_id === gia.id,
  );
const theirs = await seen(gia.cookie, '/attendance');
const reported = await seen(om, '/admin/attendance');
check('is absent on their own page', theirs[0]?.status === 'ABSENT', theirs);
check('and in the attendance report', reported[0]?.status === 'ABSENT', reported);
check(
  'and in the summary',
  is(await totals(gia, past, past), 0, 1, 0),
  await totals(gia, past, past),
);
await correct(gia, past, '09:10', '18:00');
check(
  'checking in makes it a present day everywhere',
  (await seen(gia.cookie, '/attendance'))[0].status === 'ON_TIME' &&
    (await seen(om, '/admin/attendance'))[0].status === 'ON_TIME' &&
    is(await totals(gia, past, past), 1, 0, 0),
);

// ---- who and when it does not apply to
const shared = await create('shared', 'ADMIN', null);
const s = await punch(shared);
check('a shared account is not sent to HR', s.status === 201 && s.body.lateReview === false, s);
const setting = await row('system_settings', { setting_key: 'attendance_starts_on' });
await call(om, 'PUT', '/admin/settings', { attendance_starts_on: day(1) });
const fay = await create('fay');
const before = await punch(fay);
check('nor is anyone before attendance starts', before.body.lateReview === false, before);
await call(om, 'PUT', '/admin/settings', {
  attendance_starts_on: setting?.setting_value || '2026-01-01',
});
await finish();
