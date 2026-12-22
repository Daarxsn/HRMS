// The administration screens: people, roles, settings, approvals, announcements, audit, photos.
// The same assertions run against either backend, so passing on both is evidence they behave alike.
//   MySQL:     BACKEND=mysql API=http://127.0.0.1:3301/api DB_NAME=falchion_admin_check DB_PORT=3400 … node scripts/firestore-checks/admin.mjs
//   Firestore: BACKEND=firestore API=http://127.0.0.1:3201/api FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 node …
// It creates people and requests, so MySQL must be a scratch copy: any other database is refused.
const BACKEND = process.env.BACKEND;
const API = process.env.API;
const host = process.env.DB_HOST || '127.0.0.1';
let db, sql;
if (BACKEND === 'firestore') {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Emulator only.');
  const { initializeApp } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  initializeApp({ projectId: 'demo-hrms' });
  db = getFirestore();
} else {
  if (!/admin_check/.test(process.env.DB_NAME || '') || !['127.0.0.1', 'localhost'].includes(host))
    throw new Error('Refusing: needs a local scratch database named *admin_check*.');
  const mysql = await import('mysql2/promise');
  sql = await mysql.createPool({
    host,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    dateStrings: true,
    timezone: 'Z',
  });
}
/** Rows of a table where every given column equals its value. */
async function rows(table, where) {
  if (db) {
    let q = db.collection(table);
    for (const [k, v] of Object.entries(where)) q = q.where(k, '==', v);
    return (await q.get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  }
  const keys = Object.keys(where);
  const [r] = await sql.query(
    `SELECT * FROM ${table} WHERE ${['1=1', ...keys.map((k) => `${k}=?`)].join(' AND ')}`,
    Object.values(where),
  );
  return r;
}
const row = async (table, where) => (await rows(table, where))[0];

let pass = 0,
  fail = 0;
const check = (name, ok, extra) => {
  ok ? pass++ : fail++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${name}${ok || extra === undefined ? '' : `  (${JSON.stringify(extra)?.slice(0, 260)})`}`,
  );
};
const login = async (email) => {
  const r = await fetch(`${API}/auth/demo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  return r.ok ? (r.headers.get('set-cookie') || '').split(';')[0] : null;
};
const call = async (cookie, method, path, body) => {
  const form = body instanceof FormData;
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { cookie, ...(form ? {} : { 'content-type': 'application/json' }) },
    body: form ? body : body ? JSON.stringify(body) : undefined,
  });
  const type = r.headers.get('content-type') || '';
  return {
    status: r.status,
    body: type.includes('json') ? await r.json().catch(() => ({})) : await r.arrayBuffer(),
  };
};
const statuses = (list) => list.map((r) => r.status).sort();
const run = Date.now().toString(36);

let om = await login('om.admin@example.test');
const priya = await login('priya.shah@example.test');
const mira = await login('mira.desai@example.test');
const omId = (await row('employees', { email: 'om.admin@example.test' })).id;
const priyaId = (await row('employees', { email: 'priya.shah@example.test' })).id;

const person = (n, extra = {}) => ({
  employeeCode: `CK-${run}-${n}`,
  fullName: `Check Person ${n}`,
  email: `Check.${n}.${run}@Check.test`,
  position: 'Analyst',
  joinedOn: '2024-01-15',
  ...extra,
});
const create = async (n, extra) => {
  const r = await call(om, 'POST', '/admin/users', person(n, extra));
  if (r.status !== 201) throw new Error(`create ${n}: ${r.status} ${JSON.stringify(r.body)}`);
  const email = person(n, extra).email.toLowerCase();
  return { id: r.body.id, email, cookie: await login(email) };
};

// ---- people
check(
  'an employee cannot open the admin area',
  (await call(mira, 'GET', '/admin/users')).status === 403,
);
const a = await create('a');
const saved = await row('employees', { id: a.id });
check(
  'a new employee is stored with the right defaults',
  saved.email === a.email &&
    saved.role === 'EMPLOYEE' &&
    saved.user_type === 'EMPLOYEE' &&
    saved.status === 'ACTIVE' &&
    saved.joined_on === '2024-01-15' &&
    saved.probation_end_date === '2024-05-15' &&
    saved.wfh_enabled === 0 &&
    saved.el_opening_balance === '0.00' &&
    saved.session_version === 0 &&
    saved.title === 'Employee',
  saved,
);
check('they can sign in straight away', Boolean(a.cookie));
const history = await rows('employment_history', { employee_id: a.id });
const tasks = await rows('onboarding_tasks', { employee_id: a.id });
check(
  'with a joining record and three onboarding tasks due in a week',
  history.length === 1 &&
    history[0].event_type === 'JOINED' &&
    history[0].effective_date === '2024-01-15' &&
    tasks.length === 3 &&
    tasks.every((t) => t.due_date === '2024-01-22' && t.status === 'PENDING'),
  { history, tasks },
);
const dupEmail = await call(
  om,
  'POST',
  '/admin/users',
  person('dup', { email: a.email.toUpperCase() }),
);
check('a duplicate email in another case is refused with 409', dupEmail.status === 409, dupEmail);
const dupCode = await call(
  om,
  'POST',
  '/admin/users',
  person('dup2', { employeeCode: `ck-${run}-A` }),
);
check('a duplicate employee code is refused with 409', dupCode.status === 409, dupCode);
check(
  'a refused creation leaves nothing behind',
  !(await row('employees', { email: person('dup2').email.toLowerCase() })),
);
const race = await Promise.all(
  [1, 2, 3, 4].map((i) =>
    call(
      om,
      'POST',
      '/admin/users',
      person(`race${i}`, { email: `race.${run}@check.test`, employeeCode: `RC-${run}-${i}` }),
    ),
  ),
);
check(
  'four simultaneous creations with one email make one employee',
  statuses(race).join() === '201,409,409,409' &&
    (await rows('employees', { email: `race.${run}@check.test` })).length === 1,
  statuses(race),
);

const newEmail = `moved.${run}@check.test`;
const moved = await call(om, 'PATCH', `/admin/users/${a.id}`, {
  email: newEmail.toUpperCase(),
  phone: '+91 99999 00000',
  wfhEnabled: true,
  probationEndDate: null,
});
const afterMove = await row('employees', { id: a.id });
check(
  'editing stores the new values',
  moved.status === 200 &&
    afterMove.email === newEmail &&
    afterMove.phone === '+91 99999 00000' &&
    afterMove.wfh_enabled === 1 &&
    afterMove.probation_end_date === null &&
    afterMove.session_version === 0,
  afterMove,
);
check('the new email signs in', Boolean(await login(newEmail)));
check('the old email no longer does', !(await login(a.email)));
check(
  'the old email can be given to someone else',
  (await call(om, 'POST', '/admin/users', person('reuse', { email: a.email }))).status === 201,
);
const taken = await call(om, 'PATCH', `/admin/users/${a.id}`, { email: 'Mira.Desai@example.test' });
check(
  'an email in use is refused by name',
  taken.status === 409 && /already assigned/.test(taken.body.error),
  taken,
);
check(
  'saving an unchanged email is fine',
  (await call(om, 'PATCH', `/admin/users/${a.id}`, { email: newEmail, title: 'Lead' })).status ===
    200,
);
check(
  'editing nobody is a 404',
  (await call(om, 'PATCH', '/admin/users/00000000-0000-4000-8000-00000000dead', { title: 'X' }))
    .status === 404,
);
check(
  'you cannot deactivate yourself',
  (await call(om, 'PATCH', `/admin/users/${omId}`, { status: 'INACTIVE' })).status === 400,
);
const gone = await create('gone');
await call(om, 'PATCH', `/admin/users/${gone.id}`, { status: 'INACTIVE' });
check(
  'a deactivated employee is signed out and cannot return',
  (await call(gone.cookie, 'GET', '/auth/me')).status === 401 && !(await login(gone.email)),
);
const users = (await call(om, 'GET', '/admin/users')).body.users;
const order = ['SUPER_ADMIN', 'ADMIN', 'EMPLOYEE', 'INTERN'];
check(
  'the people list is ordered by role',
  users.length > 10 &&
    users.every((u, i) => !i || order.indexOf(users[i - 1].role) <= order.indexOf(u.role)) &&
    typeof users[0].late_count === 'number',
);

// ---- roles
const role = (cookie, id, value) =>
  call(cookie, 'PUT', `/admin/employees/${id}/role`, { role: value });
const b = await create('b');
check(
  'an admin cannot promote to super admin',
  (await role(priya, b.id, 'SUPER_ADMIN')).status === 403,
);
check('an admin cannot change a super admin', (await role(priya, omId, 'EMPLOYEE')).status === 403);
check(
  'an admin cannot change their own role',
  (await role(priya, priyaId, 'INTERN')).status === 403,
);
check(
  'the last super admin cannot demote themselves (either route)',
  (await role(om, omId, 'ADMIN')).status === 400 &&
    (await call(om, 'PATCH', `/admin/users/${omId}`, { userType: 'ADMIN' })).status === 400,
);
check('an inactive account keeps its role', (await role(om, gone.id, 'INTERN')).status === 400);
const second = await login(b.email);
check('changing a role works', (await role(om, b.id, 'SUPER_ADMIN')).status === 200);
const promoted = await row('employees', { id: b.id });
check(
  'it bumps session_version and revokes every open session',
  promoted.role === 'SUPER_ADMIN' &&
    promoted.user_type === 'SUPER_ADMIN' &&
    promoted.session_version === 1 &&
    (await rows('employee_sessions', { employee_id: b.id })).every((s) => s.revoked_at) &&
    (await call(b.cookie, 'GET', '/auth/me')).status === 401 &&
    (await call(second, 'GET', '/auth/me')).status === 401,
  promoted,
);
check(
  'and tells them',
  (await rows('notifications', { employee_id: b.id })).some((n) =>
    /Super Administrator/.test(n.body),
  ),
);
// Two super admins stepping down at the same moment must not leave the company with none.
const c = await create('c', { userType: 'SUPER_ADMIN' });
await call(om, 'PATCH', `/admin/users/${b.id}`, { status: 'INACTIVE' });
const [x1, x2] = [await login(c.email), om];
const down = await Promise.all([role(x1, c.id, 'EMPLOYEE'), role(x2, omId, 'EMPLOYEE')]);
const supers = (await rows('employees', { role: 'SUPER_ADMIN' })).filter(
  (e) => e.status === 'ACTIVE',
);
check(
  'two super admins demoting themselves at once leave one',
  statuses(down).join() === '200,400' && supers.length === 1,
  { statuses: statuses(down), supers: supers.length },
);
const boss = await login(supers[0]?.email || 'none');
if (supers[0] && supers[0].id !== omId) await role(boss, omId, 'SUPER_ADMIN');
const root = supers[0]?.id === omId ? om : await login('om.admin@example.test');

om = root;

// ---- opening balance and settings
check(
  'an opening balance is stored to two decimals',
  (await call(root, 'PUT', `/admin/employees/${a.id}/el-opening-balance`, { days: 4.5 })).status ===
    200 && (await row('employees', { id: a.id })).el_opening_balance === '4.50',
);
await call(root, 'PUT', `/admin/employees/${a.id}/el-opening-balance`, { days: 6 });
const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
check(
  'and its audit entry records the previous value',
  (await rows('audit_logs', { action: 'EL_OPENING_BALANCE_UPDATED', entity_id: a.id })).some(
    (l) => parse(l.details_json).previous === 4.5 && parse(l.details_json).days === 6,
  ),
);
check(
  'quarter days are refused',
  (await call(root, 'PUT', `/admin/employees/${a.id}/el-opening-balance`, { days: 4.25 }))
    .status === 400,
);
const summary = (await call(root, 'GET', `/admin/leave-attendance-summary/${a.id}`)).body.row;
check('the leave summary uses it', summary?.earned?.opening === 6, summary?.earned);
check(
  'only a super admin can change settings',
  (await call(priya, 'PUT', '/admin/settings', { geofence_meters: 150 })).status === 403,
);
await call(root, 'PUT', '/admin/settings', { geofence_meters: 151, late_threshold: '09:45' });
const settings = (await call(root, 'GET', '/admin/settings')).body;
check(
  'settings are saved and read back with their types',
  settings.settings.geofence_meters === 151 &&
    settings.settings.late_threshold === '09:45' &&
    Boolean(settings.updatedAt),
  settings,
);

// ---- approvals
const queue = async () => (await call(root, 'GET', '/admin/approvals')).body.approvals;
const decide = (type, id, body, cookie = root) =>
  call(cookie, 'POST', `/admin/approvals/${type}/${id}`, body);
const APPROVE = { decision: 'APPROVED' };
const must = async (promise, what) => {
  const r = await promise;
  if (r.status !== 201) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.id;
};
const p = await create('p', { wfhEnabled: true });
const pending = async (type, date) =>
  (await queue()).find((q) => q.type === type && q.employee_id === p.id && q.date === date);
const wfh = (date) =>
  call(p.cookie, 'POST', '/wfh', { date, kind: 'PLANNED', reason: 'Plumber visit at home' });
const leave = (start, end, extra = {}) =>
  call(p.cookie, 'POST', '/leave', {
    type: 'CASUAL',
    startDate: start,
    endDate: end,
    reason: 'Family function out of town',
    ...extra,
  });
const flex = (date, startTime, reason = 'Doctor appointment in the morning') =>
  call(p.cookie, 'POST', '/attendance/flex-requests', { date, startTime, reason });
const correction = (body) =>
  call(p.cookie, 'POST', '/attendance/corrections', {
    reason: 'Forgot to check in that day',
    date: body.date,
    requestedCheckIn: body.checkIn,
    requestedCheckOut: body.checkOut,
  });
const made = async (promise, type, date, what) => {
  await must(promise, what);
  const q = await pending(type, date);
  if (!q) throw new Error(`${what}: not in the queue`);
  return q;
};

const w1 = await made(wfh('2027-02-02'), 'wfh', '2027-02-02', 'wfh 1');
check(
  'the queue shows who asked, for what and when',
  w1.full_name === 'Check Person p' && w1.category === 'PLANNED' && w1.days === 1,
  w1,
);
check(
  'employees cannot decide requests',
  (await decide('wfh', w1.id, APPROVE, p.cookie)).status === 403,
);
check(
  'declining WFH works',
  (await decide('wfh', w1.id, { decision: 'REJECTED', note: 'On-site day' })).status === 200,
);
const declined = await row('wfh_requests', { id: w1.id });
check(
  'the decision, reviewer and note are recorded, and the day is released',
  declined.status === 'REJECTED' &&
    declined.reviewer_note === 'On-site day' &&
    declined.reviewed_by === omId &&
    Boolean(declined.reviewed_at) &&
    declined.active_request_date === null,
  declined,
);
check(
  'the employee is told, with the note',
  (await rows('notifications', { employee_id: p.id })).some((n) => /On-site day/.test(n.body)),
);
check(
  'and an email is queued for them',
  (await rows('email_outbox', {})).some((m) =>
    JSON.stringify(m.recipients_json ?? m.to_json ?? m).includes(p.email),
  ),
);
const w2 = await made(wfh('2027-02-02'), 'wfh', '2027-02-02', 'wfh again after a decline');
check('after a decline the same day can be requested again', Boolean(w2));
const twice = await Promise.all([1, 2, 3, 4].map(() => decide('wfh', w2.id, APPROVE)));
check(
  'four simultaneous decisions: exactly one counts',
  statuses(twice).join() === '200,409,409,409' &&
    (await rows('audit_logs', { action: 'WFH_APPROVED', entity_id: w2.id })).length === 1,
  statuses(twice),
);
check('an approved day still cannot be requested twice', (await wfh('2027-02-02')).status === 409);
check(
  'an unknown request is a 404 and an unknown type a 400',
  (await decide('wfh', '00000000-0000-4000-8000-00000000dead', APPROVE)).status === 404 &&
    (await decide('nonsense', w2.id, APPROVE)).status === 400,
);

const l1 = await made(leave('2027-02-08', '2027-02-09'), 'leave', '2027-02-08', 'leave 1');
check('leave carries its dates and days', l1.end_date === '2027-02-09' && l1.days === '2.00', l1);
check('approving leave works', (await decide('leave', l1.id, APPROVE)).status === 200);
const half = await made(
  leave('2027-02-10', '2027-02-10', { halfDay: 'FIRST' }),
  'leave',
  '2027-02-10',
  'half-day leave',
);
const w3 = await made(wfh('2027-02-10'), 'wfh', '2027-02-10', 'wfh beside half-day leave');
check(
  'half-day leave and WFH on one day can both be approved',
  (await decide('leave', half.id, APPROVE)).status === 200 &&
    (await decide('wfh', w3.id, APPROVE)).status === 200,
);

/** Plants a row directly, for conflicts the submission checks would normally prevent. */
async function plant(table, data) {
  if (db) await db.collection(table).doc(data.id).set(data);
  else await sql.query(`INSERT INTO ${table} SET ?`, data);
}
const unplant = async (table, id) =>
  db ? db.collection(table).doc(id).delete() : sql.query(`DELETE FROM ${table} WHERE id=?`, [id]);
const uuid = () => crypto.randomUUID();
const now = '2026-12-22 06:00:00';
const plantAttendance = (id, date) =>
  plant('attendance_records', {
    id,
    employee_id: p.id,
    attendance_date: date,
    check_in_at: `${date} 04:00:00`,
    check_out_at: `${date} 12:30:00`,
    check_in_method: 'GPS',
    check_out_method: 'GPS',
    status: 'ON_TIME',
    correction_pending: 0,
    created_at: now,
    updated_at: now,
  });
const plantRequest = (table, id, column, date, extra) =>
  plant(table, {
    id,
    employee_id: p.id,
    [column]: date,
    reason: 'Planted by the check script',
    status: 'PENDING',
    created_at: now,
    ...extra,
  });
const blocked = async (type, req, table, plantRow, pattern, name) => {
  const id = uuid();
  await plantRow(id);
  const r = await decide(type, req.id, APPROVE);
  await unplant(table, id);
  check(name, r.status === 409 && pattern.test(r.body.error), r);
};
const l2 = await made(leave('2027-02-15', '2027-02-16'), 'leave', '2027-02-15', 'leave 2');
const D = '2027-02-16';
await blocked(
  'leave',
  l2,
  'attendance_records',
  (i) => plantAttendance(i, D),
  /Attendance already exists/,
  'leave is blocked by attendance',
);
await blocked(
  'leave',
  l2,
  'wfh_requests',
  (i) => plantRequest('wfh_requests', i, 'request_date', D, { request_kind: 'PLANNED' }),
  /WFH request/,
  'leave is blocked by WFH',
);
await blocked(
  'leave',
  l2,
  'flex_start_requests',
  (i) =>
    plantRequest('flex_start_requests', i, 'request_date', D, { requested_start_time: '10:30:00' }),
  /flex-start/,
  'leave is blocked by a flex start',
);
await blocked(
  'leave',
  l2,
  'attendance_correction_requests',
  (i) => plantRequest('attendance_correction_requests', i, 'attendance_date', D),
  /correction overlaps/,
  'leave is blocked by a pending correction',
);
check(
  'once nothing conflicts it is approved',
  (await decide('leave', l2.id, APPROVE)).status === 200,
);

const plantLeave = (date) => (i) =>
  plantRequest('leave_requests', i, 'start_date', date, {
    end_date: date,
    leave_type: 'CASUAL',
    days: '1.00',
    half_day: null,
  });
const w4 = await made(wfh('2027-03-02'), 'wfh', '2027-03-02', 'wfh 4');
await blocked(
  'wfh',
  w4,
  'leave_requests',
  plantLeave('2027-03-02'),
  /leave request/,
  'WFH is blocked by full-day leave',
);
await blocked(
  'wfh',
  w4,
  'attendance_records',
  (i) => plantAttendance(i, '2027-03-02'),
  /Attendance already exists/,
  'WFH is blocked by attendance',
);

// Flex starts. The second approval for one date must update the exception, not add another.
const f1 = await made(flex('2027-03-09', '10:30', 'R'.repeat(900)), 'flex', '2027-03-09', 'flex 1');
check(
  'a flex start is labelled with its time',
  f1.category === 'Flex start · 10:30 AM',
  f1.category,
);
await blocked(
  'flex',
  f1,
  'leave_requests',
  plantLeave('2027-03-09'),
  /leave/,
  'a flex start is blocked by leave',
);
check('and stays pending', (await row('flex_start_requests', { id: f1.id })).status === 'PENDING');
const f1r = await decide('flex', f1.id, APPROVE);
check('approving a flex start works, even with a long reason', f1r.status === 200, f1r);
const f2id = uuid();
await plantRequest('flex_start_requests', f2id, 'request_date', '2027-03-09', {
  requested_start_time: '11:00:00',
});
check(
  'approving a second time for the date works',
  (await decide('flex', f2id, APPROVE)).status === 200,
);
const exceptions = await rows('employee_schedule_exceptions', { employee_id: p.id });
check(
  'and moves the one exception to the new time',
  exceptions.length === 1 &&
    exceptions[0].approved_start_time === '11:00:00' &&
    exceptions[0].approved_by === omId,
  exceptions,
);

// Corrections: a missing day is created, an existing one keeps what was not corrected.
const day1 = '2026-12-15';
const c1 = await made(
  correction({ date: day1, checkIn: `${day1}T04:30:00.700Z`, checkOut: `${day1}T12:30:00Z` }),
  'correction',
  day1,
  'correction 1',
);
check('approving a correction works', (await decide('correction', c1.id, APPROVE)).status === 200);
const rec1 = await rows('attendance_records', { employee_id: p.id, attendance_date: day1 });
check(
  'it creates the missing day, marked late and as entered by an admin',
  rec1.length === 1 &&
    rec1[0].check_in_at === '2026-12-15 04:30:01' &&
    rec1[0].check_out_at === '2026-12-15 12:30:00' &&
    rec1[0].status === 'LATE_ENTRY' &&
    rec1[0].check_in_method === 'ADMIN' &&
    rec1[0].check_out_method === 'ADMIN' &&
    rec1[0].correction_pending === 0,
  rec1,
);
const day2 = '2026-12-16';
const rec2id = uuid();
await plantAttendance(rec2id, day2);
const c2 = await made(
  correction({ date: day2, checkIn: `${day2}T03:45:00Z` }),
  'correction',
  day2,
  'correction 2',
);
check(
  'the queue shows current and requested times side by side',
  c2.current_check_in_at === `${day2} 04:00:00` &&
    c2.requested_check_in_at === `${day2} 03:45:00` &&
    (await row('attendance_records', { id: rec2id })).correction_pending === 1,
  c2,
);
const backwards = await decide('correction', c2.id, { ...APPROVE, checkOut: `${day2}T01:00:00Z` });
check('a check-out before check-in is refused', backwards.status === 400, backwards);
await decide('correction', c2.id, APPROVE);
const rec2 = await row('attendance_records', { id: rec2id });
check(
  'only the check-in changes and the flag clears',
  rec2.check_in_at === `${day2} 03:45:00` &&
    rec2.check_out_at === `${day2} 12:30:00` &&
    rec2.check_in_method === 'GPS' &&
    rec2.status === 'ON_TIME' &&
    rec2.correction_pending === 0,
  rec2,
);
const c3 = await made(
  correction({ date: day2, checkIn: `${day2}T05:00:00Z` }),
  'correction',
  day2,
  'correction 3',
);
await decide('correction', c3.id, { decision: 'REJECTED' });
const rec3 = await row('attendance_records', { id: rec2id });
check(
  'declining a correction changes nothing but the flag',
  rec3.check_in_at === `${day2} 03:45:00` && rec3.correction_pending === 0,
  rec3,
);

// Leave for someone who has left.
const l3 = await made(leave('2027-04-05', '2027-04-06'), 'leave', '2027-04-05', 'leave 3');
await call(root, 'PATCH', `/admin/users/${p.id}`, { status: 'INACTIVE' });
const noDate = await decide('leave', l3.id, APPROVE);
check(
  'leave for a leaver without a last day is refused',
  noDate.status === 409 && /last working date/.test(noDate.body.error),
  noDate,
);
await plant('separation_cases', {
  id: uuid(),
  employee_id: p.id,
  separation_type: 'RESIGNATION',
  last_working_date: '2027-04-05',
  status: 'OPEN',
  created_by: omId,
  created_at: now,
  updated_at: now,
});
const beyond = await decide('leave', l3.id, APPROVE);
check(
  'and so is leave past their last day',
  beyond.status === 409 && /extends beyond/.test(beyond.body.error),
  beyond,
);
check(
  'declining it still works',
  (await decide('leave', l3.id, { decision: 'REJECTED' })).status === 200,
);

// ---- photos
const png = (extra) =>
  Buffer.concat([
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
    Buffer.from(extra),
  ]);
const upload = (id, bytes) => {
  const f = new FormData();
  f.append('photo', new Blob([bytes], { type: 'image/png' }), 'me.png');
  return call(root, 'POST', `/admin/users/${id}/photo`, f);
};
check(
  'a photo for nobody is a 404',
  (await upload('00000000-0000-4000-8000-00000000dead', png('a'))).status === 404,
);
await upload(a.id, png('one'));
const up = await upload(a.id, png('two'));
const photo = await call(root, 'GET', `/admin/users/${a.id}/photo`);
check(
  'a replaced photo returns the new bytes',
  up.status === 201 && photo.status === 200 && Buffer.from(photo.body).equals(png('two')),
);
check(
  'removing it works',
  (await call(root, 'DELETE', `/admin/users/${a.id}/photo`)).status === 200 &&
    (await call(root, 'GET', `/admin/users/${a.id}/photo`)).status === 404,
);

// ---- announcements, audit, outbox, health
const staff = (await rows('employees', { status: 'ACTIVE' })).filter((e) =>
  ['EMPLOYEE', 'INTERN'].includes(e.role),
);
const title = `Office closed ${run}`;
const ann = await call(root, 'POST', '/admin/announcements', {
  title,
  body: 'The office is closed on Friday.',
});
const told = await rows('notifications', { title });
check(
  'an announcement reaches every active employee and intern once',
  ann.body.recipientCount === staff.length &&
    told
      .map((n) => n.employee_id)
      .sort()
      .join() ===
      staff
        .map((e) => e.id)
        .sort()
        .join(),
  { count: ann.body.recipientCount, staff: staff.length, told: told.length },
);
check(
  'the audit log is for super admins only',
  (await call(priya, 'GET', '/admin/audit')).status === 403,
);
const logs = (await call(root, 'GET', '/admin/audit')).body.logs;
const latest = logs.find((l) => l.action === 'ANNOUNCEMENT_PUBLISHED');
check(
  'audit entries are newest first, named, with their details',
  logs.every((l, i) => !i || logs[i - 1].created_at >= l.created_at) &&
    latest?.actor_name &&
    latest.details.title === title,
  latest,
);
const older = (
  await call(root, 'GET', `/admin/audit?before=${encodeURIComponent(logs[5].created_at)}`)
).body.logs;
check(
  'paging returns only older entries',
  older.length > 0 && older.every((l) => l.created_at < logs[5].created_at),
);
const recent = (await call(priya, 'GET', '/admin/recent-activity')).body.logs;
check(
  'recent activity shows ten entries without addresses or details',
  recent.length === 10 && !('ip_address' in recent[0]) && !('details_json' in recent[0]),
  recent[0],
);
const failedId = uuid();
const sample = (await rows('email_outbox', {}))[0];
await plant('email_outbox', {
  ...sample,
  id: failedId,
  dedupe_key: `check-${run}`,
  status: 'FAILED',
  attempts: 8,
  last_error: 'SMTP said no',
  ...(db
    ? {}
    : Object.fromEntries(
        Object.entries(sample)
          .filter(([, v]) => v && typeof v === 'object')
          .map(([k, v]) => [k, JSON.stringify(v)]),
      )),
});
const box = (await call(root, 'GET', '/admin/email-outbox')).body;
check(
  'failed emails are listed with their error',
  box.summary.FAILED >= 1 &&
    box.failed.some((m) => m.id === failedId && m.last_error === 'SMTP said no'),
  box,
);
check(
  'and can be retried once',
  (await call(root, 'POST', `/admin/email-outbox/${failedId}/retry`)).status === 202 &&
    (await call(root, 'POST', `/admin/email-outbox/${failedId}/retry`)).status === 404,
);
const health = (await call(root, 'GET', '/admin/system-health')).body;
check(
  'system health reports the database and the mail queue',
  health.status === 'ok' && Boolean(health.mysqlVersion) && health.emailOutbox.pendingCount > 0,
  health,
);

console.log(`\n${BACKEND}: ${pass} passed, ${fail} failed`);
await sql?.end();
process.exit(fail ? 1 : 0);
