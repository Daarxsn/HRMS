// Prints how many Firestore reads each request costs, sign-in checks included. Run the test API
// with count-reads.mjs preloaded, on data from seed-scale.sql.
const API = process.env.API || 'http://127.0.0.1:3201/api';
const READS = `http://127.0.0.1:${process.env.READS_PORT || 3299}`;
const day = (offset = 0) =>
  new Date(Date.now() + 5.5 * 3600000 + offset * 86400000).toISOString().slice(0, 10);
const [today, monthAgo, yearAgo] = [day(), day(-30), day(-365)];
const january = `${today.slice(0, 4)}-01-01`;
const ADMIN = 'om.admin@example.test';
const PERSON = 'anaya.patel@example.test';
const CASES = [
  [PERSON, '/auth/me'],
  [PERSON, '/account/notifications'],
  [PERSON, '/account/notifications/unread'],
  [PERSON, `/attendance?from=${january}&to=${today}`],
  [PERSON, `/attendance?from=${today}&to=${today}`],
  [PERSON, `/calendar?year=${today.slice(0, 4)}`],
  [PERSON, '/wfh'],
  [PERSON, '/leave'],
  [PERSON, '/leave/balances'],
  [PERSON, '/enterprise/birthday-pass'],
  [ADMIN, '/admin/latest-change'],
  [ADMIN, '/admin/dashboard'],
  [ADMIN, '/admin/approvals'],
  [ADMIN, '/admin/recent-activity'],
  [ADMIN, '/admin/system-health'],
  [ADMIN, `/admin/attendance?from=${today}&to=${today}`],
  [ADMIN, `/admin/attendance?from=${monthAgo}&to=${today}`],
  [ADMIN, `/admin/attendance?from=${yearAgo}&to=${today}`],
  [ADMIN, `/admin/leave-attendance-summary?from=${monthAgo}&to=${today}`],
  [ADMIN, `/admin/leave-attendance-summary?from=${january}&to=${today}`],
  [ADMIN, `/admin/leave-report?from=${january}&to=${today}`],
  [ADMIN, '/enterprise/admin/overview'],
  [ADMIN, '/enterprise/admin/readiness'],
  [ADMIN, '/enterprise/admin/security'],
  [ADMIN, '/enterprise/admin/assets'],
  [ADMIN, '/enterprise/admin/policies'],
  [ADMIN, '/enterprise/admin/separations'],
  [ADMIN, '/admin/users'],
];
const cookies = {};
for (const email of [ADMIN, PERSON]) {
  const r = await fetch(`${API}/auth/demo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  cookies[email] = (r.headers.get('set-cookie') || '').split(';')[0];
}
await fetch(READS);
for (const [who, path] of CASES) {
  const r = await fetch(API + path, { headers: { cookie: cookies[who] } });
  await r.arrayBuffer();
  const { reads } = await (await fetch(READS)).json();
  console.log(`${String(r.ok ? reads : `HTTP ${r.status}`).padStart(8)}  ${path}`);
}
