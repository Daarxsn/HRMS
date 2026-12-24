// An administrator who also works as an intern or employee, and people entering their own joining date
// at first sign-in. Runs against either backend; how to run it is in harness.mjs.
import { row, rows, patchRow, check, login, call, finish } from './harness.mjs';

const run = Date.now().toString(36);
const om = await login('om.admin@example.test');
const day = (offset) =>
  new Date(Date.now() + 330 * 60000 + offset * 86400000).toISOString().slice(0, 10);
const today = day(0);
/** The next working weekday at least `from` days ahead, in the same year when possible. */
const weekday = (from) => {
  let n = from;
  while ([0, 6].includes(new Date(`${day(n)}T12:00:00Z`).getUTCDay())) n++;
  return day(n);
};
const create = async (n, userType, worksAs) => {
  const email = `works.${n}.${run}@check.test`;
  const r = await call(om, 'POST', '/admin/users', {
    employeeCode: `WA-${run}-${n}`,
    fullName: `Works ${n}`,
    email,
    userType,
    worksAs,
    position: 'Tester',
    joinedOn: '2026-01-05',
  });
  if (r.status !== 201) throw new Error(`create ${n}: ${r.status} ${JSON.stringify(r.body)}`);
  return { id: r.body.id, email, cookie: await login(email) };
};

// ---- an administrator who works as an intern
const boss = await create('boss', 'SUPER_ADMIN', null);
const me = async () => (await call(boss.cookie, 'GET', '/auth/me')).body.user;
check('a shared administrator account is not staff', (await me()).worksAs === null);
check('and cannot take leave', (await call(boss.cookie, 'GET', '/leave/balances')).status === 403);
const plain = await create('plain', 'ADMIN', null);
check(
  'an ordinary administrator cannot set who works as staff',
  (await call(plain.cookie, 'PATCH', `/admin/users/${plain.id}`, { worksAs: 'INTERN' })).status ===
    403,
);
check(
  'an unknown value is refused',
  (await call(om, 'PATCH', `/admin/users/${boss.id}`, { worksAs: 'ADMIN' })).status === 400,
);
check(
  'a super admin can',
  (await call(om, 'PATCH', `/admin/users/${boss.id}`, { worksAs: 'INTERN' })).status === 200,
);
const now = await me();
check(
  'they keep every super admin power and gain the staff ones',
  now.role === 'SUPER_ADMIN' &&
    now.isSuperAdmin &&
    now.platform === 'ADMIN' &&
    now.worksAs === 'INTERN' &&
    ['office_settings', 'audit_trail', 'leave', 'attendance'].every((c) =>
      now.capabilities.includes(c),
    ),
  now,
);
check('admin screens still open', (await call(boss.cookie, 'GET', '/admin/audit')).status === 200);
const balances = await call(boss.cookie, 'GET', '/leave/balances');
const pool = (type) => balances.body.balances?.find((b) => b.type === type);
check('the leave balance opens', balances.status === 200, balances);
check('they have no Earned Leave', Number(pool('EARNED')?.entitlement) === 0, pool('EARNED'));
const months = (Number(today.slice(0, 4)) - 2026) * 12 + Number(today.slice(5, 7)) - 1;
check(
  'casual leave follows the intern rule, a day for each month',
  Math.abs(Number(pool('CASUAL')?.entitlement) - Math.min(12, months + 1)) <= 1,
  pool('CASUAL'),
);
const ask = (cookie, type, from) =>
  call(cookie, 'POST', '/leave', {
    type,
    startDate: from,
    endDate: from,
    reason: 'Checking the works-as rules',
  });
check('Earned Leave is refused', (await ask(boss.cookie, 'EARNED', weekday(40))).status === 400);
const asked = await ask(boss.cookie, 'CASUAL', weekday(12));
check('casual leave can be requested', asked.status === 201, asked);
const mine = (await rows('leave_requests', { employee_id: boss.id }))[0];
const decide = (cookie, decision = 'APPROVED') =>
  call(cookie, 'POST', `/admin/approvals/leave/${mine.id}`, { decision });
const own = await decide(boss.cookie);
check(
  'they cannot approve their own request',
  own.status === 403 && /your own request/.test(own.body.error),
  own,
);
check('or decline it', (await decide(boss.cookie, 'REJECTED')).status === 403);
check('it is still pending', (await row('leave_requests', { id: mine.id })).status === 'PENDING');
check('another administrator can approve it', (await decide(om)).status === 200);

const report = async (from = today, to = today) =>
  (await call(om, 'GET', `/admin/attendance?from=${from}&to=${to}`)).body;
const summary = async (id) => {
  const r = await call(om, 'GET', `/admin/leave-attendance-summary/${id}`);
  return r.body.rows?.[0] || r.body.row || r.body;
};
const everyone = (await call(om, 'GET', '/admin/leave-attendance-summary')).body.rows;
check(
  'they appear in the leave and attendance summary',
  everyone.some((r) => r.employeeId === boss.id),
);
check('other administrators do not', !everyone.some((r) => r.employeeId === plain.id));
check('their summary has no Earned Leave', (await summary(boss.id)).earned?.accrued === 0);
const absent = JSON.stringify(await report(day(-7), day(-1)));
check('they are in the attendance report', absent.includes(`WA-${run}-boss`));
check('an administrator who is not tracked is not', !absent.includes(`WA-${run}-plain`));

// ---- an intern's leave carries on over 1 January; an employee's starts again
const thisYear = Number(today.slice(0, 4));
const lastYear = {};
for (const kind of ['INTERN', 'EMPLOYEE']) {
  const person = await create(`old-${kind.toLowerCase()}`, kind);
  await call(om, 'PATCH', `/admin/users/${person.id}`, { joinedOn: `${thisYear - 1}-11-03` });
  // Three days taken in December, and two before joining, which never count.
  for (const [ahead, date, days] of [
    [20, `${thisYear - 1}-12-10`, '3.00'],
    [30, `${thisYear - 1}-10-08`, '2.00'],
  ]) {
    const r = await ask(person.cookie, 'CASUAL', weekday(ahead));
    if (r.status !== 201) throw new Error(`leave for ${kind}: ${JSON.stringify(r)}`);
    await patchRow('leave_requests', r.body.id, {
      start_date: date,
      end_date: date,
      days,
      status: 'APPROVED',
    });
  }
  const own = (await call(person.cookie, 'GET', '/leave/balances')).body.balances.find(
    (b) => b.type === 'CASUAL',
  );
  const list = (await call(om, 'GET', '/admin/leave-attendance-summary')).body.rows;
  lastYear[kind] = {
    own,
    inList: list.find((r) => r.employeeId === person.id)?.casualSick,
    alone: (await summary(person.id)).casualSick,
  };
}
const worked =
  Number(today.slice(5, 7)) + 1 + (Number(today.slice(8)) >= 3 ? 1 : 0); /* one more on joining */
check(
  "an intern's leave taken last year is still subtracted",
  lastYear.INTERN.own.used === 3 &&
    lastYear.INTERN.own.remaining === Math.max(0, Math.min(worked, 15) - 3),
  { worked, ...lastYear.INTERN },
);
check(
  "an employee's is not",
  lastYear.EMPLOYEE.own.used === 0 && lastYear.EMPLOYEE.own.remaining === 8,
  lastYear.EMPLOYEE,
);
check(
  'administrators see the same numbers, in the list and for one person',
  Object.values(lastYear).every((p) =>
    [p.inList, p.alone].every(
      (s) => s?.remaining === p.own.remaining && s.used === p.own.used && s.pending === 0,
    ),
  ),
  lastYear,
);

// ---- claims are guarded too
const madeClaim = await call(boss.cookie, 'POST', '/enterprise/learning/claims', {
  title: 'Course',
  provider: 'Provider',
  amount_inr: 500,
});
const claim = (await rows('learning_allowances', { employee_id: boss.id }))[0];
check('an L&D claim can be made', Boolean(claim), madeClaim);
check(
  'they cannot review their own claim',
  claim &&
    (
      await call(boss.cookie, 'POST', `/enterprise/admin/learning/claims/${claim.id}/review`, {
        status: 'APPROVED',
      })
    ).status === 403,
);
check(
  'the claim is still pending',
  claim && (await row('learning_allowances', { id: claim.id })).status === 'PENDING',
);

await call(om, 'PATCH', `/admin/users/${boss.id}`, { worksAs: null });
check(
  'turning it off removes staff access',
  (await call(boss.cookie, 'GET', '/leave/balances')).status === 403,
);

// ---- administrators are tracked unless told otherwise
const usual = await create('usual', 'ADMIN');
check(
  'a new administrator is tracked as an employee',
  (await call(usual.cookie, 'GET', '/auth/me')).body.user.worksAs === 'EMPLOYEE',
);
for (const [n, path, body] of [
  ['upa', (id) => ['PATCH', `/admin/users/${id}`], { userType: 'ADMIN' }],
  ['upb', (id) => ['PUT', `/admin/employees/${id}/role`], { role: 'ADMIN' }],
]) {
  const intern = await create(n, 'INTERN');
  const changed = await call(om, ...path(intern.id), body);
  const after = await row('employees', { id: intern.id });
  check(
    'an intern made administrator stays tracked under intern rules',
    changed.status === 200 && after.role === 'ADMIN' && after.works_as === 'INTERN',
    [changed.status, after.works_as],
  );
}

// ---- nothing counts before the day the HRMS went live
const old = await create('old', 'EMPLOYEE'); // joined in January 2026
const absences = async () => ({
  list: (await report(day(-60), today)).records.filter(
    (r) => r.employee_id === old.id && r.status === 'ABSENT' && String(r.attendance_date) < today,
  ),
  own: (
    await call(old.cookie, 'GET', `/attendance?from=${day(-60)}&to=${today}`)
  ).body.records.filter((r) => r.status === 'ABSENT' && String(r.attendance_date) < today),
  total: (
    await call(om, 'GET', `/admin/leave-attendance-summary?from=${day(-60)}&to=${today}`)
  ).body.rows.find((r) => r.employeeId === old.id).attendance,
});
const without = await absences();
check(
  'the three attendance views agree on absences',
  without.list.length > 0 &&
    without.list.length === without.own.length &&
    without.list.length === without.total.absent,
  [without.list.length, without.own.length, without.total.absent],
);
const startOn = (cookie, date) =>
  call(cookie, 'PUT', '/admin/settings', { attendance_starts_on: date });
check(
  'an administrator cannot set the first day',
  (await startOn(usual.cookie, today)).status === 403,
);
check('a wrong date is refused', (await startOn(om, '2026-02-30')).status === 400);
check('a super admin sets it to today', (await startOn(om, today)).status === 200);
const live = await absences();
check(
  'someone who joined months earlier has no absences before it',
  live.list.length === 0 && live.own.length === 0 && live.total.absent === 0,
  [live.list.length, live.own.length, live.total],
);
check('and today is the only working day counted', live.total.workingDays <= 1, live.total);
await startOn(om, day(-7));
const week = await absences();
check(
  'days after it do count, in all three views',
  week.list.length > 0 &&
    week.list.length < without.list.length &&
    week.list.every((r) => String(r.attendance_date).slice(0, 10) >= day(-7)) &&
    week.own.length === week.list.length &&
    week.total.absent === week.list.length,
  [week.list.length, week.own.length, week.total],
);
await startOn(om, '2020-01-01');

// ---- entering a joining date once
const newcomer = await create('new', 'EMPLOYEE');
await patchRow('employees', newcomer.id, {
  joined_on: null,
  probation_end_date: null,
  phone: null,
});
const save = (body) => call(newcomer.cookie, 'PATCH', '/account/profile', body);
const profile = async () => (await call(newcomer.cookie, 'GET', '/account/profile')).body.profile;
check('an empty joining date is allowed', (await profile()).joined_on === null);
check(
  'they still appear in the report',
  JSON.stringify(await report()).includes(`WA-${run}-new`) ||
    (await call(om, 'GET', '/admin/leave-attendance-summary')).body.rows.some(
      (r) => r.employeeId === newcomer.id,
    ),
);
const early = JSON.stringify(await report(day(-7), day(-1)));
check('but are not marked absent before their account existed', !early.includes(`WA-${run}-new`));
check(
  'the leave page opens without a joining date',
  (await call(newcomer.cookie, 'GET', '/leave/balances')).status === 200,
);
check('a future date is refused', (await save({ joinedOn: day(1) })).status === 400);
check(
  'a date that does not exist is refused',
  (await save({ joinedOn: '2026-02-30' })).status === 400,
);
check('nothing was saved', (await profile()).joined_on === null);
const both = await Promise.all([
  save({ phone: '+91 98765 43210', joinedOn: '2025-02-10' }),
  save({ phone: '+91 98765 43210', joinedOn: '2025-02-10' }),
]);
check(
  'saving twice at once records it once',
  both
    .map((r) => r.status)
    .sort()
    .join() === '200,409',
  both.map((r) => [r.status, r.body]),
);
const done = await row('employees', { id: newcomer.id });
check(
  'phone, joining date and probation are saved',
  done.phone === '+91 98765 43210' &&
    String(done.joined_on).slice(0, 10) === '2025-02-10' &&
    String(done.probation_end_date).slice(0, 10) === '2025-06-10',
  done,
);
const year = Number(
  (await row('system_settings', { setting_key: 'leave_el_carry_from_year' }))?.setting_value,
);
const expected = year === 2026 ? 6 : year === 2027 ? 12 : null; // Jul-Dec 2025, or all of 2026
check(
  'the Earned Leave brought forward follows from the date',
  expected !== null && Number(done.el_opening_balance) === expected,
  { year, opening: done.el_opening_balance },
);
check(
  'a joining record is written',
  (await rows('employment_history', { employee_id: newcomer.id, created_by: newcomer.id }))
    .length === 1,
);
check('it cannot be changed again', (await save({ joinedOn: '2024-01-01' })).status === 409);
check('the phone number still can', (await save({ phone: '+91 90000 11111' })).status === 200);
check(
  'an administrator can correct the date',
  (await call(om, 'PATCH', `/admin/users/${newcomer.id}`, { joinedOn: '2025-03-10' })).status ===
    200 && String((await profile()).joined_on).slice(0, 10) === '2025-03-10',
);
check(
  'an employee cannot reach the admin route',
  (await call(newcomer.cookie, 'GET', '/admin/users')).status === 403,
);
await finish();
