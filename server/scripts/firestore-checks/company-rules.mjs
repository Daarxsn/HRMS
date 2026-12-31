// Checks saving company rules on either backend. See harness.mjs for how to run it. Sign-ins:
// BOSS (Super Admin), ADMIN and STAFF, defaulting to the seeded test people.
import { isDeepStrictEqual } from 'node:util';
import { call, check, db, finish, login, row, rows, sql } from './harness.mjs';
import { plantSummary } from './plant.mjs';

const [boss, admin, staff] = await Promise.all(
  [
    process.env.BOSS || 'om.admin@example.test',
    process.env.ADMIN || 'priya.shah@example.test',
    process.env.STAFF || 'kabir.joshi@example.test',
  ].map(login),
);
const day = (n) => new Date(Date.now() + 5.5 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const get = async (who = boss) => (await call(who, 'GET', '/rules')).body;
const save = (from, rules, who = boss) => call(who, 'PUT', '/rules', { from, rules });

// ---- a new company, before anyone has checked in
if (!(await rows('attendance_records', {})).length) {
  const first = { ...(await get()).today, workStart: '08:45' };
  check('its first rules can start in the past', (await save(day(-3), first)).status === 200);
  check('and apply at once', (await get()).today.workStart === '08:45');
  const record = {
    id: crypto.randomUUID(),
    employee_id: (await row('employees', { email: 'kabir.joshi@example.test' })).id,
    attendance_date: day(-1),
    check_in_at: `${day(-1)} 03:30:00`,
    check_out_at: `${day(-1)} 12:30:00`,
    check_in_method: 'GPS',
    status: 'ON_TIME',
  };
  if (db) {
    await db.collection('attendance_records').doc(record.id).set(record);
    await plantSummary(db, record);
  } else await sql.query('INSERT INTO attendance_records SET ?', [record]);
}
const started = (await rows('company_rules', {})).length;

// ---- a company at work
const before = await get();
check('everyone signed in can read the rules', (await call(staff, 'GET', '/rules')).status === 200);
check('nobody else can', (await call('', 'GET', '/rules')).status === 401);
check('today’s rules have a late time', /^\d\d:\d\d$/.test(before.today?.lateFrom), before);
check('nothing is waiting', before.next?.length === 0, before.next);

const later = { ...before.today, lateFrom: '09:45' };
check('an administrator cannot change them', (await save(day(20), later, admin)).status === 403);
check('staff cannot change them', (await save(day(20), later, staff)).status === 403);
for (const n of [0, -1]) {
  const r = await save(day(n), later);
  check(
    `a start ${n ? 'yesterday' : 'today'} is refused`,
    r.status === 400 && r.body.error === 'Choose a date after today.',
    r,
  );
}
const wrong = await save(day(20), { ...later, lateFrom: '08:00' });
check(
  'rules that make no sense are refused by name',
  wrong.status === 400 && /^Late from /.test(wrong.body.error),
  wrong,
);

check('a change is saved', (await save(day(20), later)).status === 200);
check(
  'a second save for the date replaces it',
  (await save(day(20), { ...later, lateFrom: '09:50' })).status === 200,
);
const waiting = await get();
check(
  'it is waiting, once',
  waiting.next.length === 1 &&
    waiting.next[0].from === day(20) &&
    waiting.next[0].rules.lateFrom === '09:50',
  waiting.next,
);
check('today is as it was', isDeepStrictEqual(waiting.today, before.today));
const early = await save(day(10), later);
check(
  'a change before a waiting one is refused',
  early.status === 409 && /Another change starts on/.test(early.body.error),
  early,
);
check('a later one is not', (await save(day(30), { ...later, wfhPerMonth: 5 })).status === 200);
check(
  'only the last can be removed',
  (await call(boss, 'DELETE', `/rules/${day(20)}`)).status === 409,
);
check(
  'an administrator cannot remove one',
  (await call(admin, 'DELETE', `/rules/${day(30)}`)).status === 403,
);
for (const n of [30, 20])
  check(`day ${n} is removed`, (await call(boss, 'DELETE', `/rules/${day(n)}`)).status === 200);
check(
  'one that is gone is not found',
  (await call(boss, 'DELETE', `/rules/${day(20)}`)).status === 404,
);
check(
  'nothing is left',
  (await get()).next.length === 0 && (await rows('company_rules', {})).length === started,
);

const trail = (await rows('audit_logs', { action: 'COMPANY_RULES_CHANGED' })).map((r) =>
  typeof r.details_json === 'string' ? JSON.parse(r.details_json) : r.details_json,
);
check(
  'the audit trail has the old and new values',
  trail.some(
    (d) =>
      d.from === day(20) &&
      JSON.stringify(d.changes?.lateFrom) === JSON.stringify([before.today.lateFrom, '09:50']),
  ),
  trail,
);
check(
  'and what was removed',
  (await rows('audit_logs', { action: 'COMPANY_RULES_REMOVED' })).length >= 2,
);

const settings = await call(boss, 'PUT', '/admin/settings', {
  late_threshold: '11:00',
  wfh_monthly_cap: 9,
});
check('rules can no longer be changed as settings', settings.status === 400, settings);
check('and stay the same', (await get()).today.lateFrom === before.today.lateFrom);
await finish();
