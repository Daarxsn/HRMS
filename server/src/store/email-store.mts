// Storage behind email-outbox.mts and email-routing.mts: the durable email queue and the contact
// details used to address a message. Delivery rules (backoff, attempt limit, what happens when SMTP
// accepts a message but recording it fails) stay in email-outbox.mts.
//
// Unlike most tables, email_outbox uses DATETIME(3), so its Firestore timestamps carry milliseconds.
import crypto from 'node:crypto';
import { query, transaction } from '../db.mts';
import { dataBackend, firestore, parseUtc, uniqueGuard } from './firestore.mts';

const fs = () => dataBackend === 'firestore';
const utcMs = (at: number | Date = Date.now()) =>
  new Date(at).toISOString().slice(0, 23).replace('T', ' ');
const outbox = () => firestore().collection('email_outbox');
const isUuid = (id: string) => /^[0-9a-f-]{36}$/i.test(id);
const missingCcColumn = (err: any) =>
  err?.code === 'ER_BAD_FIELD_ERROR' || String(err?.message || '').includes('cc_json');

export type OutboxEntry = {
  dedupeKey: string;
  recipients: string[];
  ccRecipients: string[];
  subject: string;
  text: string;
  html: string;
  replyTo: string | null;
  fromName: string | null;
  maxAttempts: number;
};

export type ClaimedMessage = {
  id: string;
  dedupe_key: string;
  recipients_json: string | string[];
  cc_json: string | string[] | null;
  subject: string;
  text_body: string;
  html_body: string;
  reply_to: string | null;
  from_name: string | null;
  attempts: number;
  lock_token: string;
};

// ---------------------------------------------------------------- enqueue

/**
 * Adds a message unless its dedupe key is already queued, and returns whichever entry holds the key.
 * Enqueueing the same key twice, even at the same moment, leaves one message.
 */
export async function insertOutboxEntry(
  e: OutboxEntry,
): Promise<{ id: string; status: string; attempts: number } | null> {
  const id = crypto.randomUUID();
  if (fs()) {
    const add = () =>
      firestore().runTransaction(async (tx) => {
        const guard = uniqueGuard('uq_email_outbox_dedupe_key', { dedupe_key: e.dedupeKey })!;
        const held = await tx.get(guard);
        if (held.exists) {
          const existing = await tx.get(outbox().doc(String((held.data() as any).id)));
          const row: any = existing.data();
          return row
            ? { id: existing.id, status: String(row.status), attempts: Number(row.attempts || 0) }
            : null;
        }
        const now = utcMs();
        tx.create(guard, { table: 'email_outbox', id });
        tx.set(outbox().doc(id), {
          id,
          dedupe_key: e.dedupeKey,
          recipients_json: e.recipients,
          cc_json: e.ccRecipients.length ? e.ccRecipients : null,
          subject: e.subject,
          text_body: e.text,
          html_body: e.html,
          reply_to: e.replyTo,
          from_name: e.fromName,
          status: 'PENDING',
          attempts: 0,
          max_attempts: e.maxAttempts,
          available_at: now,
          locked_at: null,
          lease_until: null,
          lock_token: null,
          last_error: null,
          sent_at: null,
          created_at: now,
          updated_at: now,
        });
        return { id, status: 'PENDING', attempts: 0 };
      });
    try {
      return await add();
    } catch (err: any) {
      // Another request created the guard first: read the entry it made.
      if (err?.code === 6) return add();
      throw err;
    }
  }
  const values = {
    id,
    dedupeKey: e.dedupeKey,
    subject: e.subject,
    text: e.text,
    html: e.html,
    replyTo: e.replyTo,
    fromName: e.fromName,
    maxAttempts: e.maxAttempts,
  };
  try {
    await query(
      `INSERT INTO email_outbox
      (id,dedupe_key,recipients_json,cc_json,subject,text_body,html_body,reply_to,from_name,status,attempts,max_attempts,available_at)
      VALUES (:id,:dedupeKey,:recipients,:ccRecipients,:subject,:text,:html,:replyTo,:fromName,'PENDING',0,:maxAttempts,UTC_TIMESTAMP(3))
      ON DUPLICATE KEY UPDATE dedupe_key=VALUES(dedupe_key)`,
      {
        ...values,
        recipients: JSON.stringify(e.recipients),
        ccRecipients: e.ccRecipients.length ? JSON.stringify(e.ccRecipients) : null,
      },
    );
  } catch (err: any) {
    if (!missingCcColumn(err)) throw err;
    // A database without migration 014 has no cc_json: address everyone directly.
    await query(
      `INSERT INTO email_outbox
      (id,dedupe_key,recipients_json,subject,text_body,html_body,reply_to,from_name,status,attempts,max_attempts,available_at)
      VALUES (:id,:dedupeKey,:recipients,:subject,:text,:html,:replyTo,:fromName,'PENDING',0,:maxAttempts,UTC_TIMESTAMP(3))
      ON DUPLICATE KEY UPDATE dedupe_key=VALUES(dedupe_key)`,
      { ...values, recipients: JSON.stringify([...e.recipients, ...e.ccRecipients]) },
    );
  }
  const rows = await query(
    'SELECT id,status,attempts FROM email_outbox WHERE dedupe_key=:dedupeKey LIMIT 1',
    { dedupeKey: e.dedupeKey },
  );
  return rows[0]
    ? {
        id: String(rows[0].id),
        status: String(rows[0].status),
        attempts: Number(rows[0].attempts || 0),
      }
    : null;
}

// ---------------------------------------------------------------- leases

/**
 * Firestore side of releasing messages whose worker died. Re-checks each one inside its own
 * transaction, so a message that was finished or re-leased meanwhile is left alone.
 */
async function releaseExpired(
  isExpired: (row: any) => boolean,
  finalError: string,
  retryError?: string,
): Promise<number> {
  const processing = await outbox().where('status', '==', 'PROCESSING').get();
  let released = 0;
  for (const candidate of processing.docs) {
    if (!isExpired(candidate.data())) continue;
    released += await firestore().runTransaction(async (tx) => {
      const row: any = (await tx.get(candidate.ref)).data();
      if (row?.status !== 'PROCESSING' || !isExpired(row)) return 0;
      const exhausted = Number(row.attempts) >= Number(row.max_attempts);
      const now = utcMs();
      tx.update(candidate.ref, {
        status: exhausted ? 'FAILED' : 'PENDING',
        lock_token: null,
        locked_at: null,
        lease_until: null,
        available_at: exhausted ? row.available_at : now,
        last_error: exhausted
          ? (row.last_error ?? finalError)
          : (retryError ?? row.last_error ?? null),
        updated_at: now,
      });
      return 1;
    });
  }
  return released;
}

const olderThan = (value: unknown, seconds: number) =>
  parseUtc(value) < Date.now() - seconds * 1000;
const leaseExpired = (row: any) =>
  row.lease_until
    ? parseUtc(row.lease_until) < Date.now()
    : !row.locked_at || olderThan(row.locked_at, 300);

/** Returns messages stuck with a dead worker to the queue; reports how many. */
export async function recoverStaleOutboxEntries(staleSeconds: number): Promise<number> {
  if (fs())
    return releaseExpired(
      (row) =>
        (row.lease_until ? parseUtc(row.lease_until) < Date.now() : !row.locked_at) ||
        (Boolean(row.locked_at) && olderThan(row.locked_at, staleSeconds)),
      'Delivery lease expired after final attempt',
      'Recovered from abandoned worker process',
    );
  const result = await query(
    `UPDATE email_outbox
    SET status=IF(attempts>=max_attempts,'FAILED','PENDING'),
        lock_token=NULL,
        locked_at=NULL,
        lease_until=NULL,
        available_at=IF(attempts>=max_attempts,available_at,UTC_TIMESTAMP(3)),
        last_error=IF(attempts>=max_attempts,COALESCE(last_error,'Delivery lease expired after final attempt'),'Recovered from abandoned worker process')
    WHERE status='PROCESSING' AND (
      lease_until < UTC_TIMESTAMP(3)
      OR (lease_until IS NULL AND (locked_at IS NULL OR locked_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL :stale SECOND)))
      OR (locked_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL :stale SECOND))
    )`,
    { stale: staleSeconds },
  );
  return Number(result?.affectedRows || 0);
}

/**
 * Applies a change to a message only while the caller still holds its lease. Returns false if the
 * lease was lost, so a slow worker can never overwrite the outcome recorded by the next one.
 */
async function updateWhileHeld(id: string, token: string, change: Record<string, unknown>) {
  return firestore().runTransaction(async (tx) => {
    const ref = outbox().doc(id);
    const row: any = (await tx.get(ref)).data();
    if (row?.status !== 'PROCESSING' || row.lock_token !== token) return false;
    tx.update(ref, { ...change, updated_at: utcMs() });
    return true;
  });
}
const RELEASED = { lock_token: null, locked_at: null, lease_until: null };

export async function extendOutboxLease(id: string, token: string, seconds: number) {
  if (fs()) return updateWhileHeld(id, token, { lease_until: utcMs(Date.now() + seconds * 1000) });
  const result = await query(
    `UPDATE email_outbox
    SET lease_until=DATE_ADD(UTC_TIMESTAMP(3), INTERVAL :extension SECOND),
        updated_at=UTC_TIMESTAMP(3)
    WHERE id=:id AND status='PROCESSING' AND lock_token=:token`,
    { id, token, extension: seconds },
  );
  return Number(result?.affectedRows) === 1;
}

// ---------------------------------------------------------------- claim and settle

/** Leases up to `size` due messages, oldest first. No message is ever leased to two workers. */
export async function claimOutboxEntries(
  size: number,
  leaseSeconds: number,
  onlyId?: string,
): Promise<ClaimedMessage[]> {
  if (fs()) {
    await releaseExpired(leaseExpired, 'Delivery lease expired after the final attempt');
    const claimable = (row: any) =>
      row?.status === 'PENDING' &&
      String(row.available_at) <= utcMs() &&
      Number(row.attempts) < Number(row.max_attempts);
    // Standing in for FOR UPDATE SKIP LOCKED: each message is claimed in its own transaction, which
    // re-checks that it is still pending. A worker that loses one moves on to the next.
    const claim = (ref: FirebaseFirestore.DocumentReference) =>
      firestore().runTransaction(async (tx): Promise<ClaimedMessage | null> => {
        const row: any = (await tx.get(ref)).data();
        if (!claimable(row)) return null;
        const token = crypto.randomUUID();
        const now = Date.now();
        const attempts = Number(row.attempts) + 1;
        tx.update(ref, {
          status: 'PROCESSING',
          attempts,
          lock_token: token,
          locked_at: utcMs(now),
          lease_until: utcMs(now + leaseSeconds * 1000),
          updated_at: utcMs(now),
        });
        return {
          id: ref.id,
          dedupe_key: row.dedupe_key,
          recipients_json: row.recipients_json,
          cc_json: row.cc_json ?? null,
          subject: row.subject,
          text_body: row.text_body,
          html_body: row.html_body,
          reply_to: row.reply_to ?? null,
          from_name: row.from_name ?? null,
          attempts,
          lock_token: token,
        };
      });
    if (onlyId) {
      const one = isUuid(onlyId) ? await claim(outbox().doc(onlyId)) : null;
      return one ? [one] : [];
    }
    const claimed: ClaimedMessage[] = [];
    const due = outbox()
      .where('status', '==', 'PENDING')
      .where('available_at', '<=', utcMs())
      .orderBy('available_at')
      .orderBy('created_at')
      .limit(size);
    let page = await due.get();
    while (!page.empty) {
      for (const doc of page.docs) {
        if (!claimable(doc.data())) continue;
        const message = await claim(doc.ref);
        if (message) claimed.push(message);
        if (claimed.length === size) return claimed;
      }
      if (page.size < size) break;
      page = await due.startAfter(page.docs[page.docs.length - 1]).get();
    }
    return claimed;
  }
  return transaction(async (connection) => {
    await connection.execute(`UPDATE email_outbox
      SET status=IF(attempts>=max_attempts,'FAILED','PENDING'),lock_token=NULL,locked_at=NULL,lease_until=NULL,
          available_at=IF(attempts>=max_attempts,available_at,UTC_TIMESTAMP(3)),
          last_error=IF(attempts>=max_attempts,COALESCE(last_error,'Delivery lease expired after the final attempt'),last_error)
      WHERE status='PROCESSING' AND (
        lease_until < UTC_TIMESTAMP(3)
        OR (lease_until IS NULL AND (locked_at IS NULL OR locked_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 300 SECOND)))
      )`);
    let rows: any;
    try {
      const [r] = await connection.execute(
        `SELECT id,dedupe_key,recipients_json,cc_json,subject,text_body,html_body,reply_to,from_name,attempts
        FROM email_outbox
        WHERE status='PENDING' AND available_at<=UTC_TIMESTAMP(3) AND attempts<max_attempts
          AND (:onlyId IS NULL OR id=:onlyId)
        ORDER BY available_at,created_at
        LIMIT :limit FOR UPDATE SKIP LOCKED`,
        { limit: size, onlyId: onlyId || null },
      );
      rows = r;
    } catch (err: any) {
      if (!missingCcColumn(err)) throw err;
      const [r] = await connection.execute(
        `SELECT id,dedupe_key,recipients_json,NULL AS cc_json,subject,text_body,html_body,reply_to,from_name,attempts
        FROM email_outbox
        WHERE status='PENDING' AND available_at<=UTC_TIMESTAMP(3) AND attempts<max_attempts
          AND (:onlyId IS NULL OR id=:onlyId)
        ORDER BY available_at,created_at
        LIMIT :limit FOR UPDATE SKIP LOCKED`,
        { limit: size, onlyId: onlyId || null },
      );
      rows = r;
    }
    const claimed: ClaimedMessage[] = [];
    for (const row of rows as any[]) {
      const token = crypto.randomUUID();
      const [update] = await connection.execute(
        `UPDATE email_outbox
        SET status='PROCESSING',attempts=attempts+1,lock_token=:token,locked_at=UTC_TIMESTAMP(3),
            lease_until=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL :lease SECOND),updated_at=UTC_TIMESTAMP(3)
        WHERE id=:id AND status='PENDING'`,
        { token, lease: leaseSeconds, id: row.id },
      );
      if (Number(update.affectedRows) !== 1) continue;
      claimed.push({
        ...row,
        attempts: Number(row.attempts) + 1,
        lock_token: token,
      } as ClaimedMessage);
    }
    return claimed;
  });
}

/** Records a delivery. False means the lease was lost. */
export async function markOutboxSent(id: string, token: string): Promise<boolean> {
  if (fs())
    return updateWhileHeld(id, token, {
      ...RELEASED,
      status: 'SENT',
      sent_at: utcMs(),
      last_error: null,
    });
  const result = await query(
    `UPDATE email_outbox SET status='SENT',sent_at=UTC_TIMESTAMP(3),last_error=NULL,
    lock_token=NULL,locked_at=NULL,lease_until=NULL,updated_at=UTC_TIMESTAMP(3)
    WHERE id=:id AND status='PROCESSING' AND lock_token=:token`,
    { id, token },
  );
  return Number(result.affectedRows) === 1;
}

/** Records a failed attempt: back to the queue at `availableAt`, or FAILED for good. */
export async function markOutboxAttemptFailed(
  id: string,
  token: string,
  f: { terminal: boolean; availableAt: Date; lastError: string },
): Promise<boolean> {
  const status = f.terminal ? 'FAILED' : 'PENDING';
  if (fs())
    return updateWhileHeld(id, token, {
      ...RELEASED,
      status,
      available_at: utcMs(f.availableAt),
      last_error: f.lastError,
    });
  const result = await query(
    `UPDATE email_outbox SET
    status=:status,available_at=:availableAt,last_error=:lastError,lock_token=NULL,locked_at=NULL,lease_until=NULL,
    updated_at=UTC_TIMESTAMP(3)
    WHERE id=:id AND status='PROCESSING' AND lock_token=:token`,
    { status, availableAt: f.availableAt, lastError: f.lastError, id, token },
  );
  return Number(result.affectedRows) === 1;
}

/** Puts a FAILED message back in the queue with a fresh set of attempts. */
export async function resetFailedOutboxEntry(id: string): Promise<boolean> {
  if (fs()) {
    if (!isUuid(id)) return false;
    return firestore().runTransaction(async (tx) => {
      const ref = outbox().doc(id);
      const row: any = (await tx.get(ref)).data();
      if (row?.status !== 'FAILED') return false;
      const now = utcMs();
      tx.update(ref, {
        ...RELEASED,
        status: 'PENDING',
        attempts: 0,
        available_at: now,
        last_error: null,
        updated_at: now,
      });
      return true;
    });
  }
  const result = await query(
    `UPDATE email_outbox SET status='PENDING',attempts=0,available_at=UTC_TIMESTAMP(3),
    last_error=NULL,lock_token=NULL,locked_at=NULL,lease_until=NULL,updated_at=UTC_TIMESTAMP(3)
    WHERE id=:id AND status='FAILED'`,
    { id },
  );
  return Number(result.affectedRows) === 1;
}

export async function countOutboxByStatus() {
  const counts = { PENDING: 0, PROCESSING: 0, SENT: 0, FAILED: 0 };
  if (fs()) {
    // count() is billed per 1,000 entries rather than per document.
    await Promise.all(
      (Object.keys(counts) as Array<keyof typeof counts>).map(async (status) => {
        counts[status] = (await outbox().where('status', '==', status).count().get()).data().count;
      }),
    );
    return counts;
  }
  const rows = await query('SELECT status,COUNT(*) AS total FROM email_outbox GROUP BY status');
  for (const row of rows)
    if (Object.prototype.hasOwnProperty.call(counts, String(row.status)))
      counts[row.status as keyof typeof counts] = Number(row.total || 0);
  return counts;
}

/** The 50 most recently failed messages, for the administrator. Needs (status, updated_at desc). */
export async function listFailedOutbox() {
  if (fs()) {
    const snap = await outbox()
      .where('status', '==', 'FAILED')
      .orderBy('updated_at', 'desc')
      .limit(50)
      .get();
    return snap.docs.map((d) => {
      const m: any = d.data();
      return {
        id: d.id,
        dedupe_key: m.dedupe_key,
        subject: m.subject,
        attempts: m.attempts,
        max_attempts: m.max_attempts,
        last_error: m.last_error ?? null,
        created_at: m.created_at,
        updated_at: m.updated_at,
      };
    });
  }
  return query(`SELECT id,dedupe_key,subject,attempts,max_attempts,last_error,created_at,updated_at
    FROM email_outbox WHERE status='FAILED' ORDER BY updated_at DESC, id DESC LIMIT 50`);
}

export async function countPendingOutbox(): Promise<number> {
  if (fs()) return (await outbox().where('status', '==', 'PENDING').count().get()).data().count;
  const rows = await query("SELECT COUNT(*) AS pending FROM email_outbox WHERE status = 'PENDING'");
  return Number(rows[0]?.pending || 0);
}

// ---------------------------------------------------------------- addressing

/** An employee's contact details with their reporting manager's, or null if there is no such person. */
export async function getEmailContact(employeeId: string): Promise<{
  full_name: string;
  email: string;
  employee_code: string;
  manager_name: string | null;
  manager_email: string | null;
} | null> {
  if (fs()) {
    const people = firestore().collection('employees');
    const e: any = (await people.doc(employeeId).get()).data();
    if (!e) return null;
    const m: any = e.reporting_manager_id
      ? (await people.doc(String(e.reporting_manager_id)).get()).data()
      : null;
    return {
      full_name: e.full_name,
      email: e.email,
      employee_code: e.employee_code,
      manager_name: m?.full_name ?? null,
      manager_email: m?.email ?? null,
    };
  }
  const rows = await query(
    `SELECT e.full_name, e.email, e.employee_code,
            m.full_name AS manager_name, m.email AS manager_email
     FROM employees e
     LEFT JOIN employees m ON m.id = e.reporting_manager_id
     WHERE e.id = :id LIMIT 1`,
    { id: employeeId },
  );
  return rows[0] || null;
}
