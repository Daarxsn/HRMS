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
const create = async (n, userType) => {
  const email = `works.${n}.${run}@check.test`;
  const r = await call(om, 'POST', '/admin/users', {
    employeeCode: `WA-${run}-${n}`,
    fullName: `Works ${n}`,
    email,
    userType,
    position: 'Tester',
    joinedOn: '2026-01-05',
  });
  if (r.status !== 201) throw new Error(`create ${n}: ${r.status} ${JSON.stringify(r.body)}`);
  return { id: r.body.id, email, cookie: await login(email) };
};

// ---- an administrator who works as an intern
const boss = await create('boss', 'SUPER_ADMIN');
const me = async () => (await call(boss.cookie, 'GET', '/auth/me')).body.user;
check('by default an administrator is not staff', (await me()).worksAs === null);
check('and cannot take leave', (await call(boss.cookie, 'GET', '/leave/balances')).status === 403);
const plain = await create('plain', 'ADMIN');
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
