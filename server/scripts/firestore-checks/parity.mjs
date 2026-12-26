// Parity check: the same read-only requests against a MySQL-backed API (3101) and a
// Firestore-backed API (3201) holding identical data must return identical responses.
// Load identical data first: reseed MySQL, apply seed-leave-history.sql, seed-attendance-history.sql
// seed-admin-today.sql and seed-hr.sql, run the copier. MYSQL_API overrides the MySQL-backed address.
//   node scripts/firestore-checks/parity.mjs
const BACKENDS = {
  mysql: process.env.MYSQL_API || 'http://127.0.0.1:3101/api',
  firestore: 'http://127.0.0.1:3201/api',
};

// [who signs in, request path] — read-only endpoints only, so order of checks cannot matter.
const CASES = [
  ...['aarav.mehta', 'mira.desai', 'anaya.patel', 'dev.malhotra', 'kabir.joshi'].flatMap((u) => [
    [u, '/leave/balances'],
    [u, '/leave'],
    [u, '/leave/cover-options'],
    [u, '/leave/planner'],
    [u, '/ask'],
    [u, '/account/alerts'],
    [u, '/leave/encashments'],
    [u, '/leave/encashment/eligibility'],
  ]),
  ['om.admin', '/leave/admin/encashments'],
  // Attendance history: stored shifts in every method and status, synthesised ABSENT / ON_LEAVE /
  // WFH days, approved late starts, worked minutes, and an empty range.
  ...['anaya.patel', 'mira.desai', 'aarav.mehta', 'kabir.joshi'].flatMap((u) => [
    [u, '/attendance?from=2026-11-20&to=2026-12-21'],
    [u, '/attendance?from=2025-12-22&to=2026-12-21'],
  ]),
  ['anaya.patel', '/attendance?from=2026-12-04&to=2026-12-04'],
  ['anaya.patel', '/attendance/exits/current'],
  // Administration: every list and report, over a day, a month and a year.
  ...[
    '/admin/dashboard',
    '/admin/dashboard?warnings=1',
    '/admin/users',
    '/months/2026-11',
    '/months/2026-12',
    '/months/2026-11/payslips',
    '/admin/approvals',
    '/admin/settings',
    '/admin/temporary-exits',
    '/admin/temporary-exits?date=2026-12-21',
    '/admin/email-outbox',
    '/admin/attendance',
    '/admin/attendance?from=2026-11-20&to=2026-12-22',
    '/admin/attendance?from=2025-12-23&to=2026-12-22',
    '/admin/reports.csv?from=2026-11-20&to=2026-12-22',
    '/admin/reports.csv?from=2025-12-23&to=2026-12-22',
    '/admin/leave-report',
    '/admin/leave-report?from=2025-01-01&to=2025-12-31',
    '/admin/leave-attendance-summary',
    '/admin/leave-attendance-summary?includeInactive=1',
    '/admin/leave-attendance-summary?from=2026-12-01&to=2026-12-22',
    '/admin/leave-attendance-summary?from=2025-12-23&to=2026-12-22',
    '/admin/leave-attendance-summary/none',
    '/admin/leave-attendance-summary/{anaya.patel}',
    '/admin/leave-attendance-summary/{aarav.mehta}?from=2025-12-23&to=2026-12-22',
    '/admin/leave-attendance-summary/{ishaan.kulkarni}',
    // Not the newest entries: this script's own sign-ins are the newest, at different moments.
    '/admin/audit?before=2026-12-22T00:00:00Z',
  ].map((path) => ['om.admin', path]),
  // HR modules: every list, one record with something in each section, and the empty cases.
  ...[
    '/enterprise/admin/overview',
    '/enterprise/admin/employees/{mira.desai}/lifecycle',
    '/enterprise/admin/employees/{kabir.joshi}/lifecycle',
    '/enterprise/admin/employees/none/lifecycle',
    '/enterprise/admin/assets',
    '/enterprise/admin/policies',
    '/enterprise/admin/policies/b7720000-0000-4000-8000-000000000001/acknowledgements',
    '/enterprise/admin/separations',
    '/enterprise/admin/learning/claims',
    '/enterprise/admin/learning/claims?status=PENDING',
    '/enterprise/admin/grievances',
    '/enterprise/admin/readiness',
  ].map((path) => ['om.admin', path]),
  ...['mira.desai', 'aarav.mehta', 'kabir.joshi'].flatMap((u) => [
    [u, '/enterprise/policies'],
    [u, '/enterprise/employee/documents'],
    [u, '/enterprise/learning/budget'],
    [u, '/enterprise/birthday-pass'],
  ]),
  ['mira.desai', '/enterprise/grievances/track/fx-griev-b77200-000001'],
  ['mira.desai', '/enterprise/grievances/track/FX-GRIEV-NONE'],
  ['mira.desai', '/enterprise/admin/overview'],
  ['priya.shah', '/admin/dashboard'],
  ['priya.shah', '/admin/audit'],
  ['mira.desai', '/admin/users'],
  ['aarav.mehta', '/wfh'],
  ['aarav.mehta', '/calendar?year=2026'],
  ...['anaya.patel', 'mira.desai', 'aarav.mehta', 'kabir.joshi'].flatMap((u) => [
    [u, '/months/mine'],
    [u, '/months/payslips/mine'],
  ]),
  ['aarav.mehta', '/account/profile'],
  ['aarav.mehta', '/account/notifications'],
  ['aarav.mehta', '/account/notifications/unread'],
];

const cookies = {};
async function signIn(base, user) {
  const key = `${base}|${user}`;
  if (!cookies[key]) {
    const r = await fetch(`${base}/auth/demo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: `${user}@example.test` }),
    });
    cookies[key] = (r.headers.get('set-cookie') || '').split(';')[0];
  }
  return cookies[key];
}

// The same sign-in happens on both sides but lands at different seconds, so it can surface in
// timestamped fields that are not about leave. Only volatile fields are ignored; everything else must
// match exactly, including number formats such as "2.00".
const VOLATILE = new Set(['today', 'requestId', 'checkedAt']);
function normalize(value) {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .filter((k) => !VOLATILE.has(k))
        .map((k) => [k, normalize(value[k])]),
    );
  return value;
}
// CSV is compared as text; JSON after sorting keys.
async function read(r) {
  const text = await r.text();
  try {
    return normalize(JSON.parse(text));
  } catch {
    return text;
  }
}
function firstDifference(a, b, path = '') {
  if (JSON.stringify(a) === JSON.stringify(b)) return null;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = firstDifference(a[k], b[k], `${path}.${k}`);
      if (d) return d;
    }
  }
  return `${path || '(root)'}: mysql=${JSON.stringify(a)?.slice(0, 120)} firestore=${JSON.stringify(b)?.slice(0, 120)}`;
}

let pass = 0,
  fail = 0;
// {name} in a path becomes that employee's id.
const { users } = await (
  await fetch(`${BACKENDS.mysql}/admin/users`, {
    headers: { cookie: await signIn(BACKENDS.mysql, 'om.admin') },
  })
).json();
const idOf = (name) => users.find((u) => u.email === `${name}@example.test`).id;
for (const [user, template] of CASES) {
  const path = template.replace(/\{(.+?)\}/g, (_, name) => idOf(name));
  const results = {};
  for (const [name, base] of Object.entries(BACKENDS)) {
    const r = await fetch(`${base}${path}`, { headers: { cookie: await signIn(base, user) } });
    results[name] = { status: r.status, body: await read(r) };
  }
  const diff =
    results.mysql.status !== results.firestore.status
      ? `status mysql=${results.mysql.status} firestore=${results.firestore.status}`
      : firstDifference(results.mysql.body, results.firestore.body);
  const size = JSON.stringify(results.mysql.body).length;
  if (diff) fail++;
  else pass++;
  console.log(
    `${diff ? 'DIFF' : 'SAME'}  ${user.padEnd(12)} ${path.padEnd(32)} ${diff || `${results.mysql.status}, ${size} bytes`}`,
  );
}
console.log(`\n${pass} identical, ${fail} different`);
process.exit(fail ? 1 : 0);
