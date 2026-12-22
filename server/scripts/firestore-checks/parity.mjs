// Parity check: the same read-only requests against a MySQL-backed API (3101) and a
// Firestore-backed API (3201) holding identical data must return identical responses.
// Load identical data first: reseed MySQL, apply seed-leave-history.sql and
// seed-attendance-history.sql, run the copier.
//   node scripts/firestore-checks/parity.mjs
const BACKENDS = { mysql: 'http://127.0.0.1:3101/api', firestore: 'http://127.0.0.1:3201/api' };

// [who signs in, request path] — read-only endpoints only, so order of checks cannot matter.
const CASES = [
  ...['aarav.mehta', 'mira.desai', 'anaya.patel', 'dev.malhotra', 'kabir.joshi'].flatMap((u) => [
    [u, '/leave/balances'],
    [u, '/leave'],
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
  ['aarav.mehta', '/wfh'],
  ['aarav.mehta', '/calendar?year=2026'],
  ['aarav.mehta', '/account/profile'],
  ['aarav.mehta', '/account/notifications'],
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
const VOLATILE = new Set(['today']);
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
for (const [user, path] of CASES) {
  const results = {};
  for (const [name, base] of Object.entries(BACKENDS)) {
    const r = await fetch(`${base}${path}`, { headers: { cookie: await signIn(base, user) } });
    results[name] = { status: r.status, body: normalize(await r.json().catch(() => null)) };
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
