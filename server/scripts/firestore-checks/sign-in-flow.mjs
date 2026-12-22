// End-to-end sign-in check against the Firestore backend. Needs the emulator, a copy of the test data
// and an API started with DATA_BACKEND=firestore on port 3201. See docs/FIREBASE-MIGRATION.md.
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 node scripts/firestore-checks/sign-in-flow.mjs
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
initializeApp({ projectId: 'demo-hrms' });
const db = getFirestore();
const API = 'http://127.0.0.1:3201/api';
let pass = 0,
  fail = 0;
const check = (name, ok, extra = '') => {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  (' + extra + ')' : ''}`);
};
async function login(email, ua = 'TestAgent/1') {
  const r = await fetch(`${API}/auth/demo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': ua },
    body: JSON.stringify({ email }),
  });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  return { status: r.status, cookie, body: await r.json().catch(() => ({})) };
}
const me = (c) => fetch(`${API}/auth/me`, { headers: { cookie: c } }).then((r) => r.status);
const call = (c, method, path, body) =>
  fetch(`${API}${path}`, {
    method,
    headers: { cookie: c, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

const email = 'aarav.mehta@example.test';
const startedAt = new Date(Date.now() - 2000).toISOString().slice(0, 19).replace('T', ' ');
const a = await login(email, 'Device-A');
check(
  'demo sign-in succeeds',
  a.status === 200 && a.cookie.startsWith('fx_session='),
  `status ${a.status}`,
);
check('/auth/me accepts the new session', (await me(a.cookie)) === 200);
const emp = (await db.collection('employees').where('email_lower', '==', email).get()).docs[0];
check(
  'signed-in user is the right employee',
  a.body.user?.id === emp.id || a.body.user?.email === email,
);
const liveA = await db
  .collection('employee_sessions')
  .where('employee_id', '==', emp.id)
  .where('device_name', '!=', 'x')
  .get();
check(
  'session record written to Firestore',
  liveA.size > 0,
  `${liveA.size} session docs for this employee`,
);

const b = await login(email, 'Device-B');
const list = await call(a.cookie, 'GET', '/auth/sessions');
const current = (list.body.sessions || []).filter((s) => s.isCurrent);
check(
  '/auth/sessions lists sessions with exactly one current',
  list.status === 200 && current.length === 1,
  `${(list.body.sessions || []).length} listed`,
);
const other = (list.body.sessions || []).find((s) => !s.isCurrent);
const rev = await call(a.cookie, 'DELETE', `/auth/sessions/${other.id}`);
check('revoke another device from this one', rev.status === 200 && rev.body.signedOut === false);
const revokedCookie = (await db.collection('employee_sessions').doc(other.id).get()).data()
  ?.revoked_at;
check('revoked session is marked in Firestore', Boolean(revokedCookie));
const again = await call(a.cookie, 'DELETE', `/auth/sessions/${other.id}`);
check('revoking it twice is refused (404)', again.status === 404);

const c1 = await login(email, 'Device-C1');
const c2 = await login(email, 'Device-C2');
const revokeOthers = await call(c1.cookie, 'DELETE', '/auth/sessions');
check(
  'revoke all other sessions',
  revokeOthers.status === 200 && revokeOthers.body.revokedCount >= 1,
  `revoked ${revokeOthers.body.revokedCount}`,
);
check('a revoked device is signed out', (await me(c2.cookie)) === 401);
check('the device that revoked them stays signed in', (await me(c1.cookie)) === 200);

check('a session revoked by "revoke others" is rejected', (await me(a.cookie)) === 401);
const out = await call(c1.cookie, 'POST', '/auth/logout', {});
check('logout succeeds', out.status === 200);
check('logged-out session is rejected', (await me(c1.cookie)) === 401);

const d1 = await login(email, 'Device-D1');
const d2 = await login(email, 'Device-D2');
const before = (await db.collection('employees').doc(emp.id).get()).data().session_version;
await call(d2.cookie, 'POST', '/auth/logout', { allDevices: true });
const after = (await db.collection('employees').doc(emp.id).get()).data().session_version;
check(
  'sign out everywhere bumps session_version',
  Number(after) === Number(before) + 1,
  `${before} -> ${after}`,
);
check('sign out everywhere kills other devices too', (await me(d1.cookie)) === 401);

const e = await login(email, 'Device-E');
await db.collection('employees').doc(emp.id).update({ status: 'INACTIVE' });
check('a deactivated account loses access immediately', (await me(e.cookie)) === 401);
check('a deactivated account cannot sign in', (await login(email)).status === 401);
await db.collection('employees').doc(emp.id).update({ status: 'ACTIVE' });

check('an unknown email cannot sign in', (await login('nobody@example.test')).status === 401);
check('no cookie is rejected', (await me('')) === 401);
check('a forged cookie is rejected', (await me('fx_session=not.a.real.token')) === 401);

const audits = await db
  .collection('audit_logs')
  .where('actor_id', '==', emp.id)
  .where('action', 'in', [
    'AUTH_DEMO_SIGN_IN',
    'AUTH_LOGOUT',
    'AUTH_LOGOUT_ALL_DEVICES',
    'SESSION_REVOKED_REMOTE',
    'ALL_OTHER_SESSIONS_REVOKED',
  ])
  .get();
const actions = new Set(
  audits.docs.filter((d) => String(d.data().created_at) >= startedAt).map((d) => d.data().action),
);
check(
  'audit entries written during THIS run, for every action',
  [
    'AUTH_DEMO_SIGN_IN',
    'AUTH_LOGOUT',
    'AUTH_LOGOUT_ALL_DEVICES',
    'SESSION_REVOKED_REMOTE',
    'ALL_OTHER_SESSIONS_REVOKED',
  ].every((x) => actions.has(x)),
  [...actions].join(','),
);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
