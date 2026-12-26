// Phone alerts, the check-out reminder, the timer and Ask HR. Runs against either backend; how to run
// it is in harness.mjs. The API must be started with PUSH_PUBLIC_KEY, PUSH_PRIVATE_KEY, CRON_SECRET,
// PUSH_LOG and NODE_OPTIONS=--import=<file URL of push-stub.mjs>, so nothing leaves this computer.
import crypto from 'node:crypto';
import fs from 'node:fs';
import ece from 'http_ece';
import { API, db, sql, row, rows, patchRow, check, login, call, finish } from './harness.mjs';

const log = `${process.env.PUSH_LOG}.${new URL(API).port}`;
fs.writeFileSync(log, '');
const run = Date.now().toString(36);
const now = new Date(Date.now() + 330 * 60000);
const dayAt = (n) => new Date(now.getTime() + n * 86400000).toISOString().slice(0, 10);
const today = dayAt(0);
const om = await login('om.admin@example.test');

const create = async (n, userType = 'EMPLOYEE') => {
  const email = `push.${n}.${run}@check.test`;
  const r = await call(om, 'POST', '/admin/users', {
    employeeCode: `PA-${run}-${n}`.toUpperCase(),
    fullName: `Secretname ${n}`,
    email,
    userType,
    position: 'Tester',
    joinedOn: '2025-01-06',
  });
  if (r.status !== 201) throw new Error(`create ${n}: ${r.status} ${JSON.stringify(r.body)}`);
  return { id: r.body.id, email, cookie: await login(email) };
};
/** A pretend browser: its address, its keys, and a way to read what was sent to it. */
const device = (name, host = 'https://fcm.googleapis.com/fcm/send/') => {
  const pair = crypto.createECDH('prime256v1');
  const p256dh = pair.generateKeys('base64url');
  const auth = crypto.randomBytes(16).toString('base64url');
  const endpoint = `${host}${name}-${run}`;
  return {
    endpoint,
    body: { endpoint, keys: { p256dh, auth } },
    id: crypto.createHash('sha256').update(endpoint).digest('hex'),
    got: () =>
      fs
        .readFileSync(log, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line))
        .filter((sent) => endpoint.endsWith(sent.path))
        .map((sent) => ({
          ...sent,
          ...JSON.parse(
            ece.decrypt(Buffer.from(sent.body, 'base64url'), {
              version: 'aes128gcm',
              privateKey: pair,
              authSecret: auth,
            }),
          ),
        })),
  };
};
const turnOn = (who, d) => call(who.cookie, 'POST', '/account/alerts', d.body);
const mine = async (who) => (await call(who.cookie, 'GET', '/account/alerts')).body;
const timer = (secret = process.env.CRON_SECRET) =>
  fetch(`${API}/internal/timer`, {
    method: 'POST',
    headers: secret ? { authorization: `Bearer ${secret}` } : {},
  }).then(async (r) => ({ status: r.status, body: await r.json() }));

const asha = await create('asha');
const bob = await create('bob');
const boss = await create('boss', 'ADMIN');

// ---- turning alerts on and off
const phone = device('asha-phone');
check('alerts are offered, none on yet', (await mine(asha)).devices.length === 0);
check(
  'the browser gets the public key only',
  (await mine(asha)).publicKey === process.env.PUSH_PUBLIC_KEY,
);
check('a phone can be added', (await turnOn(asha, phone)).status === 201);
check('and is listed by its fingerprint', (await mine(asha)).devices.join() === phone.id);
check('nobody else sees it', (await mine(bob)).devices.length === 0);
const evil = device('x', 'https://127.0.0.1/');
check(
  'an address that is not a push service is refused',
  (await turnOn(asha, evil)).status === 400,
);
check('it needs a sign-in', (await call('', 'POST', '/account/alerts', phone.body)).status === 401);
await call(bob.cookie, 'DELETE', `/account/alerts/${phone.id}`);
check('someone else cannot remove it', (await mine(asha)).devices.length === 1);

// ---- an alert when a request is answered, without the details
const bossPhone = device('boss-phone', 'https://web.push.apple.com/');
await turnOn(boss, bossPhone);
const monday = [...Array(14)]
  .map((_, i) => dayAt(i + 7))
  .find((d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 1);
const asked = await call(asha.cookie, 'POST', '/leave', {
  type: 'SICK',
  startDate: monday,
  endDate: monday,
  reason: 'Private operation',
});
check('leave can be asked for', asked.status === 201, asked.body);
const leave = await row('leave_requests', { employee_id: asha.id });
const toBoss = bossPhone.got();
check('the administrator gets one alert', toBoss.length === 1, toBoss);
check(
  'it opens the request',
  toBoss[0]?.url === `/admin/approvals?type=leave&id=${leave.id}`,
  toBoss[0],
);
check('it is signed and expires after 12 hours', toBoss[0]?.signed && toBoss[0]?.ttl === 43200);
const decided = await call(om, 'POST', `/admin/approvals/leave/${leave.id}`, {
  decision: 'APPROVED',
  note: 'Get well soon',
});
check('the request is approved', decided.status === 200, decided.body);
const toAsha = phone.got();
check(
  'the person hears it was approved',
  toAsha.length === 1 && toAsha[0].title === 'Your leave request was approved',
  toAsha,
);
check(
  'no name, leave type, reason or note is in any alert',
  !/secretname|sick|operation|well soon/i.test(
    JSON.stringify([...toBoss, ...toAsha].map(({ title, body, url }) => [title, body, url])),
  ),
);
check('the other person’s phone stays quiet', bossPhone.got().length === 1);

// ---- a browser that is gone, one that fails, and one that changes hands
const gone = device('gone');
const broken = device('broken');
await turnOn(bob, gone);
await turnOn(bob, broken);
const publish = (title) =>
  call(om, 'POST', '/admin/announcements', { title, body: 'Body of the news' });
const news = await publish('Alert check');
check('an announcement goes out though a phone fails', news.status === 201, news.body);
check('both were tried', gone.got().length === 1 && broken.got().length === 1);
check(
  'the browser that is gone is forgotten, the failing one is kept',
  (await mine(bob)).devices.join() === broken.id,
  (await mine(bob)).devices,
);
await turnOn(bob, { ...phone });
check(
  'a browser used by someone else becomes theirs',
  (await mine(asha)).devices.length === 0 && (await mine(bob)).devices.includes(phone.id),
);
await turnOn(asha, phone);

// ---- signing out ends the alerts
const other = { ...asha, cookie: await login(asha.email) };
const laptop = device('asha-laptop');
await turnOn(other, laptop);
await call(other.cookie, 'POST', '/auth/logout');
asha.cookie = await login(asha.email);
await publish('After signing out');
check('nothing is sent to a browser that was signed out', laptop.got().length === 0);
check('and it is forgotten', !(await mine(asha)).devices.includes(laptop.id));
await turnOn(asha, phone);

// ---- a person keeps 8 devices at most (someone new: changes are limited to 20 in 15 minutes)
const cleo = await create('cleo');
const first = device('many-first');
await turnOn(cleo, first);
for (let i = 0; i < 9; i++) {
  await patchDevices(cleo.id);
  await turnOn(cleo, device(`many-${i}`));
}
/** Makes the saved devices a minute older, so the order they were added in is clear. */
async function patchDevices(employeeId) {
  for (const d of await rows('push_devices', { employee_id: employeeId })) {
    const at = new Date(
      new Date(
        `${String(d.created_at)
          .replace(' ', 'T')
          .replace(/\..*|Z$/g, '')}Z`,
      ) - 60000,
    );
    await patchRow('push_devices', d.id, {
      created_at: at.toISOString().slice(0, 19).replace('T', ' '),
    });
  }
}
const kept = (await mine(cleo)).devices;
check('the oldest devices make room', kept.length === 8 && !kept.includes(first.id), kept.length);
for (const id of kept) await call(cleo.cookie, 'DELETE', `/account/alerts/${id}`);
check('turning off removes them', (await mine(cleo)).devices.length === 0);

// ---- the timer and the check-out reminder
check('the timer refuses a call without the secret', (await timer('')).status === 401);
check('and one with a wrong secret', (await timer('x'.repeat(64))).status === 401);
const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
const setting = async (key, value) => {
  if (db)
    await db
      .collection('system_settings')
      .doc(key)
      .set({ setting_key: key, setting_value: value }, { merge: true });
  else
    await sql.query('REPLACE INTO system_settings (setting_key,setting_value) VALUES (?,?)', [
      key,
      value,
    ]);
};
const at = (m) =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const canCheckIn = now.getUTCDay() !== 0 && minutes > 60 && minutes < 23 * 60;
if (!canCheckIn) console.log('SKIP  the reminder needs a workday between 1 am and 11 pm');
else {
  await turnOn(asha, phone);
  await turnOn(bob, broken);
  const before = phone.got().length;
  for (const who of [asha, bob, boss])
    if (who !== boss) {
      const r = await call(who.cookie, 'POST', '/attendance/check-in', { method: 'WIFI' });
      check('checked in', r.status === 201, r.body);
    }
  // Bob starts an hour later that day, so his day also ends an hour later.
  const x = {
    id: crypto.randomUUID(),
    employee_id: bob.id,
    exception_date: today,
    approved_start_time: '01:00:00',
    approved_by: (await row('employees', { email: 'om.admin@example.test' })).id,
  };
  if (db) await db.collection('employee_schedule_exceptions').doc(x.id).set(x);
  else
    await sql.query(
      'INSERT INTO employee_schedule_exceptions (id,employee_id,exception_date,approved_start_time,approved_by) VALUES (?,?,?,?,?)',
      Object.values(x),
    );
  await setting('standard_start', '00:00');
  await setting('standard_end', at(minutes - 10));
  const early = await timer();
  check(
    'nobody is reminded within 15 minutes of the end',
    early.body.checkoutReminders === 0,
    early.body,
  );
  await setting('standard_end', at(minutes - 20));
  const both = await Promise.all([timer(), timer()]);
  const told = async (who) =>
    (await rows('notifications', { employee_id: who.id })).filter((n) =>
      /checked out/.test(n.title),
    );
  check(
    'the timer runs',
    both.every((r) => r.status === 200 && r.body.ok),
    both,
  );
  check('two runs at once remind a person once', (await told(asha)).length === 1);
  check(
    'and alert the phone once',
    phone.got().length === before + 1 &&
      phone.got().at(-1).title === 'You have not checked out yet',
  );
  check('someone who started later is not reminded yet', (await told(bob)).length === 0);
  check('nobody who did not check in is reminded', (await told(boss)).length === 0);
  await setting('standard_start', '09:00');
  await setting('standard_end', '18:00');
}

// ---- Ask HR
const ask = async (who) => (await call(who.cookie, 'GET', '/ask')).body.answers;
const answers = await ask(asha);
const says = (list, id) => list?.find((a) => a.id === id)?.text.join(' ') || '';
const balances = (await call(asha.cookie, 'GET', '/leave/balances')).body.balances;
const casual = balances?.find((b) => b.type === 'CASUAL');
check(
  'the leave answer is the balance on the Leave page',
  casual && says(answers, 'leave-left').includes(`You have ${Number(casual.remaining)} day`),
  { said: says(answers, 'leave-left'), casual },
);
check(
  'the hours are the ones in the settings',
  says(answers, 'hours').startsWith('9:00 am to 6:00 pm'),
);
check('it needs a sign-in too', (await call('', 'GET', '/ask')).status === 401);
const intern = { cookie: await login('rohan.nair@example.test') };
check(
  'an intern hears the intern rules',
  /1 day for each month/.test(says(await ask(intern), 'casual')),
);
await finish();
