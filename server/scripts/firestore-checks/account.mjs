// Profile, profile photo and notifications on the Firestore backend. Needs the emulator, a copy of
// the test data and an API started with DATA_BACKEND=firestore on port 3201.
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 node scripts/firestore-checks/account.mjs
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
const login = async (email) => {
  const r = await fetch(`${API}/auth/demo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  return (r.headers.get('set-cookie') || '').split(';')[0];
};
const call = (c, method, path, body, raw) =>
  fetch(`${API}${path}`, {
    method,
    headers: { cookie: c, ...(raw ? {} : { 'content-type': 'application/json' }) },
    body: raw || (body ? JSON.stringify(body) : undefined),
  });
const json = async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) });
const byEmail = async (email) =>
  (await db.collection('employees').where('email_lower', '==', email).get()).docs[0];

const A = 'aarav.mehta@example.test',
  B = 'mira.desai@example.test';
const a = await login(A),
  b = await login(B);
const empA = await byEmail(A),
  empB = await byEmail(B);

// --- profile
const managerDoc = (
  await db.collection('employees').where('email_lower', '==', 'om.admin@example.test').get()
).docs[0];
await empA.ref.update({ reporting_manager_id: managerDoc.id });
const prof = await json(await call(a, 'GET', '/account/profile'));
check(
  'profile returns the reporting manager by name',
  prof.status === 200 && prof.body.profile?.manager === managerDoc.data().full_name,
  prof.body.profile?.manager,
);
await empA.ref.update({ reporting_manager_id: null });
check(
  'no manager is reported as null',
  (await json(await call(a, 'GET', '/account/profile'))).body.profile?.manager === null,
);

const beforeUpd = empA.data().updated_at;
await new Promise((r) => setTimeout(r, 1100));
const ph = await json(await call(a, 'PATCH', '/account/profile', { phone: '+91 98765 43210' }));
const afterA = (await empA.ref.get()).data();
check('phone update saved to Firestore', ph.status === 200 && afterA.phone === '+91 98765 43210');
check(
  'updated_at moves on an employee update',
  afterA.updated_at > (beforeUpd || ''),
  `${beforeUpd} -> ${afterA.updated_at}`,
);
const me = await json(await call(a, 'GET', '/auth/me'));
check('new phone visible to the signed-in session', me.body.user?.phone === '+91 98765 43210');
check('empty update is refused', (await call(a, 'PATCH', '/account/profile', {})).status === 400);
await call(a, 'PATCH', '/account/profile', { phone: null });
check('phone can be cleared', (await empA.ref.get()).data().phone === null);

// --- notifications
const stamp = (m) => new Date(Date.now() - m * 60000).toISOString().slice(0, 19).replace('T', ' ');
const old = await db
  .collection('notifications')
  .where('employee_id', 'in', [empA.id, empB.id])
  .get();
for (const d of old.docs) await d.ref.delete();
for (const [i, who] of [
  [1, empA],
  [2, empA],
  [3, empA],
  [1, empB],
]) {
  const id = `chk-${who.id.slice(0, 6)}-${i}`;
  await db
    .collection('notifications')
    .doc(id)
    .set({
      id,
      employee_id: who.id,
      title: `T${i}`,
      body: 'b',
      kind: 'UPDATE',
      entity_json: JSON.stringify({ n: i }),
      read_at: null,
      created_at: stamp(10 - i),
    });
}
const list = await json(await call(a, 'GET', '/account/notifications'));
const titles = (list.body.notifications || []).map((n) => n.title).join(',');
check('lists only my notifications, newest first', titles === 'T3,T2,T1', titles);
check('unread count is correct', list.body.unread === 3);
check('entity JSON is parsed for the client', list.body.notifications?.[0]?.entity?.n === 3);

const bId = `chk-${empB.id.slice(0, 6)}-1`;
await call(a, 'POST', `/account/notifications/${bId}/read`, {});
check(
  "cannot mark another employee's notification read",
  (await db.collection('notifications').doc(bId).get()).data().read_at === null,
);

const aId = `chk-${empA.id.slice(0, 6)}-2`;
await call(a, 'POST', `/account/notifications/${aId}/read`, {});
const firstRead = (await db.collection('notifications').doc(aId).get()).data().read_at;
await new Promise((r) => setTimeout(r, 1100));
await call(a, 'POST', `/account/notifications/${aId}/read`, {});
check(
  'marking read keeps the first read time',
  firstRead && (await db.collection('notifications').doc(aId).get()).data().read_at === firstRead,
);
check(
  'unknown notification id is harmless',
  (await call(a, 'POST', '/account/notifications/does-not-exist/read', {})).status === 200,
);

await call(a, 'POST', '/account/notifications/read-all', {});
check(
  'read-all clears my unread',
  (await json(await call(a, 'GET', '/account/notifications'))).body.unread === 0,
);
check(
  "read-all leaves other employees' unread alone",
  (await json(await call(b, 'GET', '/account/notifications'))).body.unread === 1,
);

// --- profile photo (a real 1x1 PNG, so the signature check passes)
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const form = () => {
  const f = new FormData();
  f.append('photo', new Blob([png], { type: 'image/png' }), 'me.png');
  return f;
};
check('no photo yet returns 404', (await call(a, 'GET', '/account/profile/photo')).status === 404);
check(
  'upload a photo',
  (await call(a, 'POST', '/account/profile/photo', null, form())).status === 201,
);
const key1 = (await empA.ref.get()).data().profile_photo_key;
check('photo key recorded in Firestore', Boolean(key1));
const got = await call(a, 'GET', '/account/profile/photo');
const bytes = Buffer.from(await got.arrayBuffer());
check(
  'the same image comes back',
  got.status === 200 && bytes.equals(png) && got.headers.get('content-type') === 'image/png',
);
check(
  'replace the photo',
  (await call(a, 'POST', '/account/profile/photo', null, form())).status === 201,
);
const key2 = (await empA.ref.get()).data().profile_photo_key;
check('replacing records a new key', key2 && key2 !== key1);
const fake = new FormData();
fake.append(
  'photo',
  new Blob([Buffer.from('not an image at all')], { type: 'image/png' }),
  'x.png',
);
check(
  'a file that is not really an image is refused',
  (await call(a, 'POST', '/account/profile/photo', null, fake)).status === 400,
);
check(
  'remove the photo',
  (await call(a, 'DELETE', '/account/profile/photo')).status === 200 &&
    (await empA.ref.get()).data().profile_photo_key === null,
);
check(
  'removing again is harmless',
  (await call(a, 'DELETE', '/account/profile/photo')).status === 200,
);

const results = await Promise.all(
  [0, 1, 2, 3].map(() =>
    call(a, 'POST', '/account/profile/photo', null, form()).then((r) => r.status),
  ),
);
const finalKey = (await empA.ref.get()).data().profile_photo_key;
check(
  'four simultaneous uploads leave one consistent photo',
  results.every((s) => s === 201) && Boolean(finalKey),
  results.join(','),
);
await call(a, 'DELETE', '/account/profile/photo');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
