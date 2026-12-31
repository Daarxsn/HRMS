// Checks saving company rules on either backend. See harness.mjs for how to run it. Sign-ins:
// BOSS (Super Admin), ADMIN and STAFF, defaulting to the seeded test people.
import { isDeepStrictEqual } from 'node:util';
import {
  call,
  check,
  db,
  finish,
  login,
  patchRow,
  removeRules,
  row,
  rows,
  saveRules,
  sql,
} from './harness.mjs';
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
const save = (from, rules) => saveRules(boss, from, rules);
const remove = (from) => removeRules(boss, from);
const OPENING = '2000-01-01';

// ---- a new company, before anyone has checked in
if (!(await rows('attendance_records', {})).length) {
  const start = await get();
  check('the page knows nobody has checked in', start.begun === false, start.begun);
  // One person whose joining date the app worked from, and one whose numbers HR gave.
  const [mine, given] = [`own.${Date.now()}@check.test`, `given.${Date.now()}@check.test`];
  for (const [i, email] of [mine, given].entries()) {
    const made = await call(boss, 'POST', '/admin/users', {
      employeeCode: `NC-${i}-${Date.now()}`.slice(0, 24),
      fullName: 'New Company',
      email,
      userType: 'EMPLOYEE',
      position: 'Tester',
      ...(i ? { joinedOn: '2020-03-10', probationEndDate: '2020-04-01' } : {}),
    });
    if (made.status !== 201) throw new Error(`create: ${JSON.stringify(made.body)}`);
  }
  // As in a staff list without dates, which the app itself does not write.
  await patchRow('employees', (await row('employees', { email: mine })).id, {
    joined_on: null,
    probation_end_date: null,
  });
  const entered = await call(await login(mine), 'PATCH', '/account/profile', {
    joinedOn: '2020-03-10',
  });
  check('someone enters when they joined', entered.status === 200, entered);
  const old = await row('employees', { email: mine });
  const kept = await row('employees', { email: given });
  const first = {
    ...start.today,
    workStart: '08:45',
    probationMonths: start.today.probationMonths + 2,
    earnedPerMonth: start.today.earnedPerMonth / 2,
  };
  const dated = await save(day(20), first);
  check(
    'its first rules have no date to choose',
    dated.status === 400 && /Nobody has checked in yet/.test(dated.body.error),
    dated,
  );
  check('they are saved from the start', (await save(OPENING, first)).status === 200);
  const now = await get();
  check('and apply at once', now.today.workStart === '08:45' && now.book.length === 1, now.book);
  check(
    'to days before the company began too',
    now.book[0].from === OPENING && now.book[0].rules.workStart === '08:45',
  );
  const changed = await row('employees', { email: mine });
  const text = (value) =>
    (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10);
  check(
    'a probation date from the old rules follows',
    text(old.probation_end_date) === '2020-07-10' &&
      text(changed.probation_end_date) === '2020-09-10',
    [old.probation_end_date, changed.probation_end_date],
  );
  check(
    'and so does the leave they came with',
    Number(old.el_opening_balance) === 12 && Number(changed.el_opening_balance) === 6,
    [old.el_opening_balance, changed.el_opening_balance],
  );
  const same = await row('employees', { email: given });
  check(
    'what HR gave stays',
    text(same.probation_end_date) === text(kept.probation_end_date) &&
      Number(same.el_opening_balance) === Number(kept.el_opening_balance),
    same,
  );
  check('they can be saved again', (await save(OPENING, first)).status === 200);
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
const as = (who, basis) => call(who, 'PUT', '/rules', { from: day(20), rules: later, basis });
check('an administrator cannot change them', (await as(admin, before.basis)).status === 403);
check('staff cannot change them', (await as(staff, before.basis)).status === 403);
check('only who can change them is told what an edit is based on', !(await get(admin)).basis);
check('an edit must say what it was made from', (await as(boss)).status === 400);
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
check('only the last can be removed', (await remove(day(20))).status === 409);
check(
  'an administrator cannot remove one',
  (await call(admin, 'DELETE', `/rules/${day(30)}`)).status === 403,
);
for (const n of [30, 20]) check(`day ${n} is removed`, (await remove(day(n))).status === 200);
check('one that is gone is not found', (await remove(day(20))).status === 404);

// ---- two people, or one person on two servers, changing the same date
const { basis } = await get();
const both = (rules) => call(boss, 'PUT', '/rules', { from: day(20), basis, rules });
check('the first of two edits is saved', (await both(later)).status === 200);
const second = await both({ ...before.today, lunchMinutes: before.today.lunchMinutes + 15 });
check(
  'the second does not undo it',
  second.status === 409 && /changed after you opened this page/.test(second.body.error),
  second,
);
check('it is still there', (await get()).next[0]?.rules.lateFrom === '09:45');
const blind = await call(boss, 'DELETE', `/rules/${day(20)}?basis=${basis}`);
check('nor can it be removed unseen', blind.status === 409, blind);
check('made again from what is there, it is saved', (await save(day(20), later)).status === 200);
check('and removed', (await remove(day(20))).status === 200);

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
