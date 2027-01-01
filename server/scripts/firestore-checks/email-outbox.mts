// The email outbox on either backend: the same assertions must hold on both. Calls the module
// directly with a fake sender, so nothing is ever emailed. It EMPTIES email_outbox first, so it only
// runs against a local MySQL database whose name contains "outbox_check", or the Firestore emulator.
//   DB_NAME=falchion_outbox_check DB_...=<local> \
//     node --experimental-strip-types scripts/firestore-checks/email-outbox.mts
//   DATA_BACKEND=firestore FIREBASE_PROJECT_ID=demo-hrms FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 \
//     node --experimental-strip-types scripts/firestore-checks/email-outbox.mts
// MySQL setup: CREATE DATABASE falchion_outbox_check, then CREATE TABLE ... LIKE for email_outbox and
// employees from the migrated test database.
const onFirestore = process.env.DATA_BACKEND === 'firestore';
const local = (h?: string) => /^(127\.0\.0\.1|localhost)(:|$)/.test(String(h || ''));
if (
  onFirestore
    ? !local(process.env.FIRESTORE_EMULATOR_HOST)
    : !local(process.env.DB_HOST) || !String(process.env.DB_NAME).includes('outbox_check')
) {
  console.error('Refusing to run: this empties email_outbox. See the header.');
  process.exit(2);
}
process.env.HR_NOTIFICATION_EMAIL = 'hr@example.test, boss@example.test';

const { pool, query } = await import('../../src/db.mts');
const { firestore } = await import('../../src/store/firestore.mts');
const {
  enqueueEmail,
  processEmailOutboxBatch,
  recoverAbandonedOutboxJobs,
  renewLockLease,
  getEmailOutboxSummary,
  retryFailedEmail,
} = await import('../../src/email-outbox.mts');
const { resolveRequestRecipients } = await import('../../src/email-routing.mts');

let pass = 0,
  fail = 0;
const check = (name: string, ok: boolean, extra = '') => {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
};
const quiet = async <T,>(work: () => Promise<T>): Promise<T> => {
  const { warn, error } = console;
  console.warn = console.error = () => {};
  try {
    return await work();
  } finally {
    console.warn = warn;
    console.error = error;
  }
};

// Direct access to stored rows, to arrange situations and inspect results.
const get = async (id: string): Promise<any> =>
  onFirestore
    ? (await firestore().collection('email_outbox').doc(id).get()).data()
    : (await query('SELECT * FROM email_outbox WHERE id=:id', { id }))[0];
const set = async (id: string, change: Record<string, unknown>) => {
  if (onFirestore) await firestore().collection('email_outbox').doc(id).update(change);
  else
    await query(
      `UPDATE email_outbox SET ${Object.keys(change)
        .map((k) => `${k}=:${k}`)
        .join(',')} WHERE id=:id`,
      { ...change, id },
    );
};
const clear = async () => {
  if (!onFirestore) return void (await query('DELETE FROM email_outbox'));
  const db = firestore();
  await db.recursiveDelete(db.collection('email_outbox'));
  for (const d of (await db.collection('_unique').where('table', '==', 'email_outbox').get()).docs)
    await d.ref.delete();
};
const at = (offsetSeconds: number) =>
  new Date(Date.now() + offsetSeconds * 1000).toISOString().slice(0, 23).replace('T', ' ');
const ms = (value: string) => Date.parse(value.replace(' ', 'T') + 'Z');

type Sent = { to: string[]; cc?: string[]; subject: string; messageId?: string };
const sender = (log: Sent[], before?: (m: Sent) => Promise<void> | void) =>
  (async (m: Sent) => {
    await before?.(m);
    log.push(m);
    return { sent: true, skipped: false };
  }) as any;
const broken = (async () => {
  throw new Error('535 refused password=hunter2 \n try later');
}) as any;
const message = (subject: string) => ({
  to: [' Person@Example.test ', 'person@example.test'],
  cc: ['HR@example.test'],
  subject,
  text: 'Plain body',
  html: '<p>Body</p>',
});

await clear();

// --- enqueue
const a = await enqueueEmail(message('First'), 'check:a');
const rowA = await get(a.id!);
check('a message is queued', a.queued && a.status === 'PENDING' && a.recipientCount === 2);
check(
  'recipients are normalised, deduplicated and stored as lists',
  JSON.stringify([rowA.recipients_json, rowA.cc_json]) ===
    '[["person@example.test"],["hr@example.test"]]',
);
check(
  'timestamps carry milliseconds, as DATETIME(3) does',
  [rowA.available_at, rowA.created_at, rowA.updated_at].every((v) =>
    /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}$/.test(v),
  ),
  rowA.available_at,
);
const again = await enqueueEmail(message('Changed'), 'CHECK:A');
check(
  'the same key (in any case) returns the first message, unchanged',
  again.id === a.id && (await get(a.id!)).subject === 'First',
);
const race = await Promise.all(
  Array.from({ length: 6 }, () => enqueueEmail(message('Race'), 'check:race')),
);
check(
  'six simultaneous enqueues of one key leave one message',
  new Set(race.map((r) => r.id)).size === 1 && (await getEmailOutboxSummary()).PENDING === 2,
);
check(
  'a message with nobody to send to is skipped',
  (await enqueueEmail({ ...message('x'), to: [], cc: [] }, 'check:none')).skipped === true,
);

// --- delivery
const log: Sent[] = [];
const first = await processEmailOutboxBatch({ outboxId: a.id!, send: sender(log) });
const sentA = await get(a.id!);
check('one named message is delivered, and only that one', first.sent === 1 && log.length === 1);
check(
  'the sender gets its recipients, copies and a stable message id',
  log[0].to[0] === 'person@example.test' &&
    log[0].cc?.[0] === 'hr@example.test' &&
    log[0].messageId === `<${a.id}@hrms.fxcoworks.com>`,
);
check(
  'it is marked SENT and its lease released',
  sentA.status === 'SENT' &&
    Boolean(sentA.sent_at) &&
    sentA.lock_token === null &&
    sentA.lease_until === null &&
    Number(sentA.attempts) === 1,
);
check(
  'a sent message is not sent again',
  (await processEmailOutboxBatch({ outboxId: a.id!, send: sender(log) })).claimed === 0,
);
check(
  'an unknown or malformed id claims nothing',
  (await processEmailOutboxBatch({ outboxId: 'no/such/id', send: sender(log) })).claimed === 0,
);

// --- failure, backoff and the attempt limit
const r = race[0].id!;
const f1 = await quiet(() => processEmailOutboxBatch({ outboxId: r, send: broken }));
const afterF1 = await get(r);
const wait = (ms(afterF1.available_at) - Date.now()) / 1000;
check(
  'a failed send goes back to the queue about 30 seconds out',
  f1.retried === 1 && afterF1.status === 'PENDING' && wait > 24 && wait <= 30,
  `${wait.toFixed(1)}s`,
);
check(
  'the error is kept without secrets or line breaks',
  afterF1.last_error.includes('535') && !/hunter2|\n/.test(afterF1.last_error),
  afterF1.last_error,
);
check(
  'it is not picked up before then',
  (await processEmailOutboxBatch({ send: sender(log) })).claimed === 0,
);
await set(r, { available_at: at(-1), attempts: 7 });
const f8 = await quiet(() => processEmailOutboxBatch({ outboxId: r, send: broken }));
check(
  'the eighth failure is final',
  f8.failed === 1 && (await get(r)).status === 'FAILED' && Number((await get(r)).attempts) === 8,
);
check('a FAILED message can be retried by an administrator', await retryFailedEmail(r));
const reset = await get(r);
check(
  'with a fresh set of attempts and no old error',
  reset.status === 'PENDING' && Number(reset.attempts) === 0 && reset.last_error === null,
);
check(
  'only FAILED messages can be retried',
  !(await retryFailedEmail(r)) && !(await retryFailedEmail('no/such/id')),
);

// --- order and batch size
await clear();
const ids: string[] = [];
for (let i = 0; i < 25; i++) {
  const e = await enqueueEmail(message(`m${i}`), `check:order:${i}`);
  ids.push(e.id!);
  await set(e.id!, { available_at: at(-1000 + i) });
}
const ordered: Sent[] = [];
const b1 = await processEmailOutboxBatch({ batchSize: 4, send: sender(ordered) });
check(
  'a batch takes the oldest first, up to its size',
  b1.sent === 4 && ordered.map((m) => m.subject).join() === 'm0,m1,m2,m3',
);
const b2 = await processEmailOutboxBatch({ batchSize: 500, send: sender(ordered) });
check('a batch never exceeds ten', b2.claimed === 10);

// --- several workers at once
const shared: Sent[] = [];
const workers = await Promise.all(
  Array.from({ length: 4 }, () => processEmailOutboxBatch({ send: sender(shared) })),
);
for (let i = 0; i < 3; i++) await processEmailOutboxBatch({ send: sender(shared) });
check(
  'four simultaneous workers send each remaining message exactly once',
  shared.length === 11 && new Set(shared.map((m) => m.subject)).size === 11,
  workers.map((w) => w.claimed).join(),
);
const totals = await getEmailOutboxSummary();
check('the summary counts by status', totals.SENT === 25 && totals.PENDING === 0);

// --- leases
await clear();
const l = (await enqueueEmail(message('lease'), 'check:lease')).id!;
let renewed: boolean[] = [];
const stolen = await quiet(() =>
  processEmailOutboxBatch({
    outboxId: l,
    send: sender([], async () => {
      const held = await get(l);
      const lease = (ms(held.lease_until) - Date.now()) / 1000;
      check(
        'a claimed message is leased for two minutes',
        held.status === 'PROCESSING' && lease > 110 && lease < 125, // the database's clock may differ slightly
        `${lease.toFixed(2)}s`,
      );
      renewed = [await renewLockLease(l, held.lock_token, 600), await renewLockLease(l, 'other')];
      check('renewing moves the lease', ms((await get(l)).lease_until) - Date.now() > 590_000);
      await set(l, { lock_token: '00000000-0000-4000-8000-000000000000' });
    }),
  }),
);
check('only the holder can renew a lease', renewed[0] === true && renewed[1] === false);
check(
  'a worker that lost its lease cannot record the outcome',
  stolen.lostLease === 1 && stolen.sent === 0 && (await get(l)).status === 'PROCESSING',
);
check('a live lease is not recovered', (await recoverAbandonedOutboxJobs(300)) === 0);
await set(l, { lease_until: at(-5) });
check('an expired lease is recovered', (await quiet(() => recoverAbandonedOutboxJobs(300))) === 1);
const rec = await get(l);
check(
  'back to the queue with the reason recorded',
  rec.status === 'PENDING' && rec.last_error === 'Recovered from abandoned worker process',
);
await set(l, { status: 'PROCESSING', locked_at: at(-400), lease_until: at(60) });
check(
  'a message held longer than the stale limit is recovered too',
  (await quiet(() => recoverAbandonedOutboxJobs(300))) === 1,
);
await set(l, {
  status: 'PROCESSING',
  attempts: 8,
  last_error: null,
  locked_at: at(-200),
  lease_until: at(-5),
});
await processEmailOutboxBatch({ send: sender([]) });
const spent = await get(l);
check(
  'an expired lease after the last attempt becomes FAILED, not another send',
  spent.status === 'FAILED' && /final attempt/.test(spent.last_error),
);

// --- who a request is addressed to
const person = async (row: Record<string, unknown>) => {
  if (onFirestore) await firestore().collection('employees').doc(String(row.id)).set(row);
  else
    await query(
      `INSERT INTO employees (id,employee_code,full_name,email,role,joined_on,reporting_manager_id)
       VALUES (:id,:employee_code,:full_name,:email,'EMPLOYEE','2025-01-06',:reporting_manager_id)`,
      row,
    );
};
const [boss, staff] = [crypto.randomUUID(), crypto.randomUUID()];
await person({
  id: boss,
  employee_code: `B-${boss.slice(0, 8)}`,
  full_name: 'Check Manager',
  email: `Boss.${boss.slice(0, 8)}@Example.test`,
  reporting_manager_id: null,
});
await person({
  id: staff,
  employee_code: `S-${staff.slice(0, 8)}`,
  full_name: 'Check Person',
  email: `staff.${staff.slice(0, 8)}@example.test`,
  reporting_manager_id: boss,
});
const toManager = await resolveRequestRecipients(staff);
check(
  'a request goes to the reporting manager, copying HR',
  toManager.primaryRecipients[0] === `boss.${boss.slice(0, 8)}@example.test` &&
    toManager.ccRecipients.join() === 'hr@example.test,boss@example.test' &&
    toManager.managerName === 'Check Manager',
);
const toHr = await resolveRequestRecipients(boss);
check(
  'without a manager it goes to HR',
  toHr.primaryRecipients.join() === 'hr@example.test,boss@example.test' &&
    toHr.managerName === null,
);
check(
  'an unknown employee still reaches HR',
  (await resolveRequestRecipients(crypto.randomUUID())).employeeName === 'Team member',
);
if (onFirestore)
  for (const id of [boss, staff]) await firestore().collection('employees').doc(id).delete();
else await query('DELETE FROM employees WHERE id IN (:staff,:boss)', { staff, boss });
await clear();

console.log(`\n${onFirestore ? 'firestore' : 'mysql'}: ${pass} passed, ${fail} failed`);
await pool.end();
process.exit(fail ? 1 : 0);
