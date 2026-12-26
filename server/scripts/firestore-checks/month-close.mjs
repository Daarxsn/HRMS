// Closing a month (its lock, confirmations and payroll sheet) and payslips (who can open them).
// Works on last month. Runs against either backend; how to run it is in harness.mjs.
import { db, sql, row, rows, patchRow, check, login, call, finish } from './harness.mjs';

const run = Date.now().toString(36);
const om = await login('om.admin@example.test'); // Super Admin
const priya = await login('priya.shah@example.test'); // Admin
const now = new Date(Date.now() + 330 * 60000);
const current = now.toISOString().slice(0, 7);
const monthAway = (n) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + n, 1)).toISOString().slice(0, 7);
const M = monthAway(-1);
const holidays = ['01-26', '08-15', '10-02'];
const days = Array.from({ length: 28 }, (_, i) => `${M}-${String(i + 1).padStart(2, '0')}`).filter(
  (d) => new Date(`${d}T12:00:00Z`).getUTCDay() !== 0 && !holidays.includes(d.slice(5)),
);
const at = (date, time) => new Date(`${date}T${time}:00+05:30`).toISOString();

const create = async (n) => {
  const email = `month.${n}.${run}@check.test`;
  const code = `MC-${run}-${n}`.toUpperCase();
  const r = await call(om, 'POST', '/admin/users', {
    employeeCode: code,
    fullName: `Month ${n}`,
    email,
    userType: 'EMPLOYEE',
    position: 'Tester',
    joinedOn: '2025-01-06',
  });
  if (r.status !== 201) throw new Error(`create ${n}: ${r.status} ${JSON.stringify(r.body)}`);
  return { id: r.body.id, code, cookie: await login(email) };
};
const asha = await create('asha');
const bob = await create('bob');
const state = async () => (await call(om, 'GET', `/months/${M}`)).body;
const personIn = (s, who) => s.people.find((p) => p.employeeId === who.id);
const correct = (who, date, from, to) =>
  call(who.cookie, 'POST', '/attendance/corrections', {
    date,
    ...(from ? { requestedCheckIn: at(date, from) } : {}),
    ...(to ? { requestedCheckOut: at(date, to) } : {}),
    reason: 'Forgot to use the app that day',
  });
const pendingId = async (table, who) =>
  (await rows(table, { employee_id: who.id, status: 'PENDING' }))[0]?.id;
const approve = async (type, table, who, decision = 'APPROVED') =>
  call(om, 'POST', `/admin/approvals/${type}/${await pendingId(table, who)}`, { decision });
const approveCorrection = (who) => approve('correction', 'attendance_correction_requests', who);
const close = (cookie, acceptMissing = true, month = M) =>
  call(cookie, 'POST', `/months/${month}/close`, { acceptMissing });
const reopen = (cookie, reason) => call(cookie, 'POST', `/months/${M}/reopen`, { reason });
const closedMessage = (r) => r.status === 409 && /is closed/.test(r.body.error || '');

// ---- start from a month with nothing waiting: the shared test data has requests of its own
for (const d of (await state()).decisions) {
  const table = { late: 'attendance_records', correction: 'attendance_correction_requests' }[
    d.kind
  ];
  for (const r of await rows(table || 'leave_requests', { employee_id: d.employeeId })) {
    if (d.kind === 'late') {
      if (r.late_review !== 'PENDING') continue;
      const body = { decision: 'LATE_ONLY', current: 'PENDING' };
      for (const c of [om, priya]) await call(c, 'POST', `/admin/late-arrivals/${r.id}`, body);
    } else if (r.status === 'PENDING')
      for (const c of [om, priya])
        await call(c, 'POST', `/admin/approvals/${d.kind}/${r.id}`, { decision: 'REJECTED' });
  }
}
check('nothing is waiting to begin with', (await state()).decisions.length === 0);

// ---- their own month
const mine = async (who) => (await call(who.cookie, 'GET', '/months/mine')).body.check;
let check1 = await mine(asha);
check(
  'a person sees last month, absent on every day',
  check1?.month === M && check1.totals.absent === check1.totals.workingDays,
  check1,
);
check('it is not confirmed yet', check1.confirmation === 'WAITING');
check(
  'employees cannot see everyone',
  (await call(asha.cookie, 'GET', `/months/${M}`)).status === 403,
);
check('or close it', (await close(asha.cookie)).status === 403);

// ---- what stops a close
check('this month cannot be closed', (await close(om, true, current)).status === 400);
check(
  'a future month does not exist',
  (await call(om, 'GET', `/months/${monthAway(1)}`)).status === 400,
);
check('nonsense is refused', (await call(om, 'GET', '/months/2027-13')).status === 400);
check(
  'no sheet before closing',
  (await call(om, 'GET', `/months/${M}/payroll.csv`)).status === 409,
);

check(
  'a correction can be asked for',
  (await correct(asha, days[0], '09:15', '18:30')).status === 201,
);
check(
  'it is listed as waiting',
  (await state()).decisions.some((d) => d.kind === 'correction' && d.employeeId === asha.id),
);
let r = await close(om);
check('a waiting correction stops the close', r.status === 409 && /waiting/.test(r.body.error), r);
check('and leaves the month open', (await state()).status === 'OPEN');
check('approved', (await approveCorrection(asha)).status === 200);

await correct(asha, days[1], '12:10', '18:30');
await approveCorrection(asha);
const lateDay = (await rows('attendance_records', { employee_id: asha.id })).find(
  (x) => String(x.attendance_date).slice(0, 10) === days[1],
);
check('a late day waits for HR', lateDay.late_review === 'PENDING', lateDay);
check('and stops the close', (await close(om)).status === 409);
const decideLate = (decision, from) =>
  call(om, 'POST', `/admin/late-arrivals/${lateDay.id}`, { decision, current: from });
check('HR makes it a half day', (await decideLate('HALF_DAY', 'PENDING')).status === 200);

const leave = (who, startDate, endDate) =>
  call(who.cookie, 'POST', '/leave', {
    type: 'SICK',
    startDate,
    endDate,
    reason: 'Fever and rest at home',
  });
// Leave cannot be asked for after the fact, so this is a request for next month, moved back.
const nextMonday = (() => {
  const d = new Date(`${monthAway(1)}-08T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7));
  return d.toISOString().slice(0, 10);
})();
const oldLeave = async (who, start, end) => {
  const asked = await leave(who, nextMonday, nextMonday);
  if (asked.status !== 201) return asked;
  const id = await pendingId('leave_requests', who);
  await patchRow('leave_requests', id, { start_date: start, end_date: end });
  return asked;
};
r = await oldLeave(asha, days[3], days[3]);
check('leave from last month is still waiting', r.status === 201, r);
check('and stops the close', (await close(om)).status === 409);
check('until approved', (await approve('leave', 'leave_requests', asha)).status === 200);

await correct(asha, days[2], '09:20');
await approveCorrection(asha);
check1 = await mine(asha);
check(
  'the totals add up',
  check1.totals.present === 2.5 &&
    check1.totals.leaveDays === 1 &&
    check1.totals.absent === check1.totals.workingDays - 3.5 &&
    check1.totals.missingCheckOuts === 1 &&
    check1.missing[0] === days[2],
  check1,
);
const report = (
  await call(
    om,
    'GET',
    `/admin/leave-attendance-summary/${asha.id}?from=${M}-01&to=${new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)).toISOString().slice(0, 10)}`,
  )
).body.row.attendance;
check(
  'and match the Reports page',
  ['workingDays', 'present', 'leaveDays', 'absent', 'late', 'wfh', 'halfDays'].every(
    (k) => report[k] === check1.totals[k],
  ),
  { report, own: check1.totals },
);
r = await close(om, false);
check(
  'a day without check-out has to be accepted',
  r.status === 409 && /no check-out/.test(r.body.error),
  r,
);

// ---- confirming
const confirm = (who, seen, month = M) =>
  call(who.cookie, 'POST', '/months/mine/confirm', { month, seen });
check('old figures cannot be confirmed', (await confirm(asha, '1|2|3')).status === 409);
check('nor another month', (await confirm(asha, check1.seen, current)).status === 409);
check('their figures can', (await confirm(asha, check1.seen)).status === 200);
check('administrators see it', personIn(await state(), asha).confirmation === 'CONFIRMED');
r = await call(om, 'POST', `/months/${M}/ask`);
check('everyone else is asked', r.status === 200 && r.body.asked > 0, r);
const asked = (who) => rows('notifications', { employee_id: who.id, kind: 'REQUEST' });
check(
  'bob was asked and asha was not',
  (await asked(bob)).length === 1 && (await asked(asha)).length === 0,
);
check('when they were asked is kept', Boolean((await state()).askedAt));
await correct(asha, days[2], null, '18:00');
await approveCorrection(asha);
check('a later change undoes it', personIn(await state(), asha).confirmation === 'CHANGED');
check('and they can confirm again', (await confirm(asha, (await mine(asha)).seen)).status === 200);

// ---- closing
const together = await Promise.all([close(om), close(priya), close(om)]);
check(
  'only one of three simultaneous closes succeeds',
  together.filter((x) => x.status === 200).length === 1 &&
    together.filter((x) => x.status === 409).length === 2,
  together,
);
let s = await state();
check(
  'the month is closed, by a named person',
  s.status === 'CLOSED' && s.closedBy && s.closedAt,
  s,
);
check(
  'the sheet keeps who confirmed',
  personIn(s, asha).confirmation === 'CONFIRMED' && personIn(s, bob).confirmation === 'WAITING',
);
const csv = await call(priya, 'GET', `/months/${M}/payroll.csv`);
const text = Buffer.from(csv.body).toString('utf8');
check('an administrator can download the sheet', csv.status === 200 && text.includes(asha.code));
check(
  'an employee cannot',
  (await call(asha.cookie, 'GET', `/months/${M}/payroll.csv`)).status === 403,
);

// ---- the lock
check('no corrections', closedMessage(await correct(bob, days[5], '09:00', '18:00')));
check('no late decisions', closedMessage(await decideLate('FULL_DAY', 'HALF_DAY')));
const holiday = (date) =>
  call(om, 'POST', '/calendar', { date, name: 'Late holiday', kind: 'FIXED' });
check('no holidays', closedMessage(await holiday(days[6])));
check('no confirming', (await confirm(asha, check1.seen)).status === 409);
check('nobody is asked to check it', (await mine(asha)) === null);
check('nobody can be reminded', (await call(om, 'POST', `/months/${M}/ask`)).status === 409);
check('the sheet has not moved', JSON.stringify(await state()) === JSON.stringify(s));
check(
  'other months still work',
  !closedMessage(await correct(bob, `${monthAway(-2)}-12`, '09:00', '18:00')),
);
await approveCorrection(bob);

// ---- reopening
check('an administrator cannot reopen', (await reopen(priya, 'Bob was missed out')).status === 403);
check('a reason is needed', (await reopen(om, '')).status === 400);
check('a Super Admin can, with a reason', (await reopen(om, 'Bob was missed out')).status === 200);
s = await state();
check(
  'who and why is kept',
  s.status === 'OPEN' && s.reopened?.reason === 'Bob was missed out' && s.reopened.by,
  s.reopened,
);
check('it cannot be reopened twice', (await reopen(om, 'Bob was missed out')).status === 409);
check('the old sheet is gone', (await call(om, 'GET', `/months/${M}/payroll.csv`)).status === 409);
check('holidays can be set again', (await holiday(days[6])).status === 201);
check('and removed', (await call(om, 'DELETE', `/calendar/${days[6]}`)).status === 200);

// ---- a request already waiting when the month is closed some other way
await correct(bob, days[5], '09:00', '18:00');
const setClosing = (fields) => patchRow('month_closings', M, fields);
const stamp = (ms) => new Date(Date.now() - ms).toISOString().slice(0, 19).replace('T', ' ');
await setClosing({ status: 'CLOSED' });
check('it cannot be approved', closedMessage(await approveCorrection(bob)));
await oldLeave(asha, `${M}-28`, `${current}-02`);
check(
  'nor leave that only starts in that month',
  closedMessage(await approve('leave', 'leave_requests', asha)),
);
check(
  'though it can be declined',
  (await approve('leave', 'leave_requests', asha, 'REJECTED')).status === 200,
);
check(
  'but it can be declined',
  (await approve('correction', 'attendance_correction_requests', bob, 'REJECTED')).status === 200,
);
await setClosing({ status: 'CLOSING', closing_at: stamp(5000), closing_token: 'x' });
check(
  'a close in progress locks too',
  closedMessage(await correct(bob, days[5], '09:00', '18:00')),
);
await setClosing({ status: 'CLOSING', closing_at: stamp(150000), closing_token: 'x' });
check(
  'one that was cut off does not',
  (await correct(bob, days[5], '09:00', '18:00')).status === 201,
);
await approveCorrection(bob);

// ---- requests arriving while the month closes: each is either in time, and stops it, or refused
let races = 0;
let wrong = 0;
for (let i = 7; i < 13; i++) {
  const [asked1, asked2, closed] = await Promise.all([
    correct(asha, days[i], '09:00', '18:00'),
    correct(bob, days[i], '09:00', '18:00'),
    close(om),
  ]);
  const got = [asked1, asked2].filter((x) => x.status === 201).length;
  races++;
  if ([asked1, asked2, closed].some((x) => x.status >= 500)) wrong++;
  if (closed.status === 200) {
    const late = (await rows('attendance_correction_requests', { status: 'PENDING' })).filter((x) =>
      String(x.attendance_date).startsWith(M),
    );
    if (got || late.length) wrong++;
    await reopen(om, 'Reopened by the race check');
  }
  if (asked1.status === 201) await approveCorrection(asha);
  if (asked2.status === 201) await approveCorrection(bob);
}
check(`no request slipped into a closed month (${races} races)`, wrong === 0, wrong);

// ---- payslips
const pdf = (word) => new Blob([`%PDF-1.4\n% ${word}\n%%EOF`], { type: 'application/pdf' });
const send = (cookie, name, { employeeId, replace, blob = pdf(name) } = {}) => {
  const form = new FormData();
  if (employeeId) form.set('employeeId', employeeId);
  if (replace) form.set('replace', 'true');
  form.set('payslip', blob, name);
  return call(cookie, 'POST', `/months/${M}/payslips`, form);
};
const list = async (cookie = om) =>
  (await call(cookie, 'GET', `/months/${M}/payslips`)).body.payslips;
const open = (who, id) => call(who.cookie || who, 'GET', `/months/payslips/${id}/file`);
const own = async (who) => (await call(who.cookie, 'GET', '/months/payslips/mine')).body.payslips;
const publish = (cookie, payslips) =>
  call(cookie, 'POST', `/months/${M}/payslips/publish`, {
    payslips: payslips.map(({ id, version }) => ({ id, version })),
  });

check('an administrator cannot upload', (await send(priya, `${asha.code}.pdf`)).status === 403);
check('or list them', (await call(priya, 'GET', `/months/${M}/payslips`)).status === 403);
r = await send(om, `Payslip ${asha.code} ${M}.pdf`);
check('a file goes to the person in its name', r.status === 201 && r.body.name === 'Month asha', r);
check('a file with no code asks whose it is', (await send(om, 'scan-004.pdf')).status === 422);
check(
  'and can be given to someone',
  (await send(om, 'scan-004.pdf', { employeeId: bob.id })).status === 201,
);
check('a second file is refused', (await send(om, `${asha.code}.pdf`)).status === 409);
const first = (await list()).find((p) => p.employeeId === asha.id);
check(
  'unless it is to replace the first',
  (await send(om, `${asha.code}.pdf`, { replace: true, blob: pdf('second') })).status === 201,
);
check(
  'only a real PDF is accepted',
  (await send(om, `${bob.code}.pdf`, { blob: new Blob(['hello']), replace: true })).status === 400,
);
check('a draft is not shown to them', (await own(asha)).length === 0);
check('or opened by them', (await open(asha, first.id)).status === 404);
check('a file nobody checked is not published', (await publish(om, [first])).status === 409);
check('an administrator cannot publish', (await publish(priya, await list())).status === 403);
r = await publish(om, await list());
check('both are published', r.body.published === 2, r);
const slip = (await own(asha))[0];
check('she sees hers', slip?.month === M && (await own(asha)).length === 1, slip);
r = await open(asha, slip.id);
check(
  'and opens the right file',
  r.status === 200 && Buffer.from(r.body).toString().includes('second'),
  r.status,
);
check('someone else cannot', (await open(bob, slip.id)).status === 404);
check('an administrator cannot', (await open(priya, slip.id)).status === 404);
check('a Super Admin can', (await open(om, slip.id)).status === 200);
check(
  'which is recorded',
  (await rows('audit_logs', { action: 'PAYSLIP_OPENED', entity_id: asha.id })).length === 1,
);
check('signed-out visitors cannot', (await open('', slip.id)).status === 401);
check('an odd address finds nothing', (await open(om, '..%2F..%2Fx')).status === 404);
check(
  'they are told once',
  (await rows('notifications', { employee_id: asha.id })).filter((n) => /payslip/.test(n.title))
    .length === 1,
);
check(
  'HR documents do not list payslips',
  !JSON.stringify((await call(priya, 'GET', '/enterprise/admin/overview')).body).includes(slip.id),
);
await send(om, `${asha.code}.pdf`, { replace: true });
check('replacing a published one hides it until published again', (await own(asha)).length === 0);
check(
  'an administrator cannot remove one',
  (await call(priya, 'DELETE', `/months/payslips/${slip.id}`)).status === 403,
);
for (const p of await list()) await call(om, 'DELETE', `/months/payslips/${p.id}`);
check('a Super Admin can', (await list()).length === 0 && (await open(om, slip.id)).status === 404);
check('no row is left', !(await row('payslips', { employee_id: asha.id })));

if (sql || db) await finish();
