// Every database operation behind sign-in, sessions, audit and notifications, with a MySQL and a
// Firestore implementation of each. Routes call these functions and never see which is active.
//
// Firestore layout for this slice:
//   employees/{id}           one document per employee, same fields as the MySQL row, plus
//                            email_lower for case-insensitive lookup
//   employee_sessions/{id}   id is the session id carried in the JWT (sid), so the per-request
//                            check is one direct read rather than a query
//   audit_logs/{id}          append-only
//   notifications/{id}       one document per recipient
import crypto from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { query, transaction } from '../db.mts';
import { dataBackend, firestore, utcNow, parseUtc, stamped, uniqueGuard } from './firestore.mts';
import { company } from '../company.mts';

const EMPLOYEE_FIELDS = [
  'id',
  'employee_code',
  'full_name',
  'email',
  'role',
  'user_type',
  'status',
  'title',
  'phone',
  'branch',
  'department',
  'position',
  'profile_photo_key',
  'wfh_enabled',
  'joined_on',
  'probation_end_date',
  'session_version',
  'works_as',
] as const;
const userSelect = EMPLOYEE_FIELDS.join(', ');

const fs = () => dataBackend === 'firestore';
const pick = (doc: any) => {
  const out: any = {};
  for (const field of EMPLOYEE_FIELDS) out[field] = doc[field] ?? null;
  return out;
};
const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');

// ---------------------------------------------------------------- employees

export async function getEmployeeById(id: string) {
  if (fs()) {
    const snap = await firestore().collection('employees').doc(String(id)).get();
    return snap.exists ? pick({ id: snap.id, ...snap.data() }) : null;
  }
  const rows = await query(`SELECT ${userSelect} FROM employees WHERE id = :id LIMIT 1`, { id });
  return rows[0] || null;
}

export async function getActiveEmployeeByEmail(email: string) {
  const normalized = String(email || '')
    .trim()
    .toLowerCase();
  if (fs()) {
    const snap = await firestore()
      .collection('employees')
      .where('email_lower', '==', normalized)
      .where('status', '==', 'ACTIVE')
      .limit(1)
      .get();
    return snap.empty ? null : pick({ id: snap.docs[0].id, ...snap.docs[0].data() });
  }
  const rows = await query(
    `SELECT ${userSelect} FROM employees WHERE LOWER(email)=:email AND status='ACTIVE' LIMIT 1`,
    { email: normalized },
  );
  return rows[0] || null;
}

export async function listActiveEmployeesForDemo() {
  if (fs()) {
    const snap = await firestore().collection('employees').where('status', '==', 'ACTIVE').get();
    return snap.docs
      .map((d) => {
        const e: any = { id: d.id, ...d.data() };
        return {
          id: e.id,
          employee_code: e.employee_code,
          full_name: e.full_name,
          email: e.email,
          role: e.role,
          user_type: e.user_type,
          title: e.title ?? null,
        };
      })
      .sort(
        (a, b) =>
          String(b.role).localeCompare(String(a.role)) ||
          String(a.full_name).localeCompare(String(b.full_name)),
      );
  }
  return query(
    `SELECT id, employee_code, full_name, email, role, user_type, title FROM employees WHERE status='ACTIVE' ORDER BY role DESC, full_name`,
  );
}

export async function getActiveAdminIds(): Promise<string[]> {
  if (fs()) {
    const snap = await firestore()
      .collection('employees')
      .where('status', '==', 'ACTIVE')
      .where('role', 'in', ['SUPER_ADMIN', 'ADMIN'])
      .get();
    return snap.docs.map((d) => d.id);
  }
  const rows = await query(
    `SELECT id FROM employees WHERE role IN ('SUPER_ADMIN','ADMIN') AND status='ACTIVE'`,
  );
  return rows.map((r: any) => r.id);
}

/**
 * Finds the active employee for a verified Google identity and links the Google subject on first
 * sign-in. Runs atomically, so two simultaneous first sign-ins cannot link two different subjects.
 * Throws a 403 for an unknown address or a subject mismatch.
 */
export async function claimGoogleSignIn(email: string, subject: string) {
  const normalized = String(email || '')
    .trim()
    .toLowerCase();
  const notAuthorized = () =>
    Object.assign(
      new Error(
        `This Google account has not been authorized by ${company.name}. Ask an administrator to add it.`,
      ),
      { status: 403 },
    );
  const mismatch = () =>
    Object.assign(new Error('This account is linked to a different Google identity.'), {
      status: 403,
    });
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(
        db
          .collection('employees')
          .where('email_lower', '==', normalized)
          .where('status', '==', 'ACTIVE')
          .limit(1),
      );
      if (snap.empty) throw notAuthorized();
      const doc = snap.docs[0];
      const data: any = doc.data();
      if (data.google_subject && data.google_subject !== subject) throw mismatch();
      if (!data.google_subject) {
        tx.update(doc.ref, stamped('employees', { google_subject: subject }));
        // employees.google_subject is unique in MySQL: one Google identity, one employee.
        tx.create(uniqueGuard('employees_google_subject', { google_subject: subject })!, {
          employee_id: doc.id,
        });
      }
      return pick({ id: doc.id, ...data });
    });
  }
  return transaction(async (connection) => {
    const [users]: any = await connection.execute(
      `SELECT ${userSelect}, google_subject FROM employees WHERE LOWER(email)=:email AND status='ACTIVE' LIMIT 1 FOR UPDATE`,
      { email: normalized },
    );
    if (!users[0]) throw notAuthorized();
    const current = users[0];
    if (current.google_subject && current.google_subject !== subject) throw mismatch();
    if (!current.google_subject)
      await connection.execute(
        'UPDATE employees SET google_subject=:subject WHERE id=:id AND google_subject IS NULL',
        { subject, id: current.id },
      );
    delete current.google_subject;
    return current;
  });
}

// ---------------------------------------------------------------- sessions

export async function createSession(s: {
  id: string;
  employeeId: string;
  deviceName: string;
  userAgent: string;
  ipAddress: string;
  rememberMe: boolean;
  expiresAt: string;
}) {
  if (fs()) {
    const now = utcNow();
    await firestore()
      .collection('employee_sessions')
      .doc(s.id)
      .set({
        id: s.id,
        employee_id: s.employeeId,
        session_token_hash: sha256(s.id),
        device_name: s.deviceName,
        user_agent: s.userAgent,
        ip_address: s.ipAddress,
        is_remember_me: s.rememberMe ? 1 : 0,
        created_at: now,
        last_active_at: now,
        expires_at: s.expiresAt,
        revoked_at: null,
      });
    return;
  }
  await query(
    `INSERT INTO employee_sessions (id, employee_id, session_token_hash, device_name, user_agent, ip_address, is_remember_me, expires_at)
    VALUES (:id, :employeeId, :hash, :deviceName, :userAgent, :ip, :rememberMe, :expiresAt)`,
    {
      id: s.id,
      employeeId: s.employeeId,
      hash: sha256(s.id),
      deviceName: s.deviceName,
      userAgent: s.userAgent,
      ip: s.ipAddress,
      rememberMe: s.rememberMe ? 1 : 0,
      expiresAt: s.expiresAt,
    },
  );
}

/** The session behind a JWT, or null. idle_minutes is computed the same way on both backends. */
export async function getSessionBySid(sid: string) {
  if (fs()) {
    const snap = await firestore().collection('employee_sessions').doc(String(sid)).get();
    if (!snap.exists) return null;
    const s: any = snap.data();
    return {
      id: snap.id,
      revoked_at: s.revoked_at ?? null,
      expires_at: s.expires_at,
      idle_minutes: Math.floor((Date.now() - parseUtc(s.last_active_at)) / 60000),
    };
  }
  const rows = await query(
    `SELECT id, revoked_at, expires_at, TIMESTAMPDIFF(MINUTE, last_active_at, UTC_TIMESTAMP()) AS idle_minutes
    FROM employee_sessions WHERE session_token_hash = :hash LIMIT 1`,
    { hash: sha256(sid) },
  );
  return rows[0] || null;
}

/** Records activity; when extend is set, also pushes expiry out to eight hours from now. */
export async function touchSession(id: string, extend: boolean) {
  if (fs()) {
    const update: any = { last_active_at: utcNow() };
    if (extend) update.expires_at = utcNow(8 * 3600 * 1000);
    await firestore().collection('employee_sessions').doc(id).update(update);
    return;
  }
  await query(
    extend
      ? 'UPDATE employee_sessions SET last_active_at = UTC_TIMESTAMP(), expires_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 8 HOUR) WHERE id = :id'
      : 'UPDATE employee_sessions SET last_active_at = UTC_TIMESTAMP() WHERE id = :id',
    { id },
  );
}

export async function listActiveSessions(employeeId: string, currentSid: string | null) {
  const currentHash = currentSid ? sha256(currentSid) : '';
  let rows: any[];
  if (fs()) {
    const snap = await firestore()
      .collection('employee_sessions')
      .where('employee_id', '==', employeeId)
      .where('revoked_at', '==', null)
      .get();
    const now = utcNow();
    rows = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) }))
      .filter((s) => String(s.expires_at) > now)
      .map((s) => ({ ...s, is_current: s.session_token_hash === currentHash ? 1 : 0 }))
      .sort(
        (a, b) =>
          b.is_current - a.is_current ||
          String(b.last_active_at).localeCompare(String(a.last_active_at)) ||
          String(b.id).localeCompare(String(a.id)),
      );
  } else {
    rows = await query(
      `SELECT id, device_name, ip_address, is_remember_me, created_at, last_active_at, expires_at,
             (session_token_hash = :currentHash) AS is_current
      FROM employee_sessions
      WHERE employee_id = :employeeId AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP()
      ORDER BY (session_token_hash = :currentHash) DESC, last_active_at DESC, id DESC`,
      { employeeId, currentHash },
    );
  }
  return rows.map((r: any) => ({
    id: r.id,
    deviceName: r.device_name,
    ipAddress: r.ip_address,
    isRememberMe: Boolean(r.is_remember_me),
    createdAt: r.created_at,
    lastActiveAt: r.last_active_at,
    expiresAt: r.expires_at,
    isCurrent: Boolean(r.is_current),
  }));
}

export async function revokeSessionBySid(sid: string) {
  if (fs()) {
    const ref = firestore().collection('employee_sessions').doc(sid);
    if ((await ref.get()).exists) await ref.update({ revoked_at: utcNow() });
    return;
  }
  await query(
    'UPDATE employee_sessions SET revoked_at = UTC_TIMESTAMP() WHERE session_token_hash = :hash',
    { hash: sha256(sid) },
  );
}

/** Revokes one of this employee's own sessions. Returns false if it was not theirs or already revoked. */
export async function revokeOwnSession(id: string, employeeId: string): Promise<boolean> {
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const ref = db.collection('employee_sessions').doc(id);
      const snap = await tx.get(ref);
      const s: any = snap.data();
      if (!snap.exists || s.employee_id !== employeeId || s.revoked_at) return false;
      tx.update(ref, { revoked_at: utcNow() });
      return true;
    });
  }
  const result: any = await query(
    `UPDATE employee_sessions SET revoked_at = UTC_TIMESTAMP() WHERE id = :id AND employee_id = :employeeId AND revoked_at IS NULL`,
    { id, employeeId },
  );
  return Boolean(result.affectedRows);
}

/** Revokes every other live session for this employee. Returns how many were revoked. */
export async function revokeOtherSessions(
  employeeId: string,
  currentSid: string | null,
): Promise<number> {
  const currentHash = currentSid ? sha256(currentSid) : '';
  if (fs()) {
    const db = firestore();
    const snap = await db
      .collection('employee_sessions')
      .where('employee_id', '==', employeeId)
      .where('revoked_at', '==', null)
      .get();
    const targets = snap.docs.filter((d) => (d.data() as any).session_token_hash !== currentHash);
    const now = utcNow();
    for (let i = 0; i < targets.length; i += 400) {
      const batch = db.batch();
      for (const doc of targets.slice(i, i + 400)) batch.update(doc.ref, { revoked_at: now });
      await batch.commit();
    }
    return targets.length;
  }
  const result: any = await query(
    `UPDATE employee_sessions SET revoked_at = UTC_TIMESTAMP()
    WHERE employee_id = :employeeId AND session_token_hash != :currentHash AND revoked_at IS NULL`,
    { employeeId, currentHash },
  );
  return result.affectedRows;
}

/**
 * Signs the employee out everywhere: bumps session_version, which invalidates every JWT already
 * issued, and revokes every live session record.
 */
export async function signOutEverywhere(employeeId: string) {
  if (fs()) {
    const db = firestore();
    await db
      .collection('employees')
      .doc(employeeId)
      .update(stamped('employees', { session_version: FieldValue.increment(1) }));
    const snap = await db
      .collection('employee_sessions')
      .where('employee_id', '==', employeeId)
      .where('revoked_at', '==', null)
      .get();
    const now = utcNow();
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = db.batch();
      for (const doc of snap.docs.slice(i, i + 400)) batch.update(doc.ref, { revoked_at: now });
      await batch.commit();
    }
    return;
  }
  await transaction(async (connection) => {
    await connection.execute(
      'UPDATE employees SET session_version = session_version + 1 WHERE id=:id',
      { id: employeeId },
    );
    try {
      await connection.execute(
        'UPDATE employee_sessions SET revoked_at = UTC_TIMESTAMP() WHERE employee_id = :id AND revoked_at IS NULL',
        { id: employeeId },
      );
    } catch {}
  });
}

// ---------------------------------------------------------------- audit and notifications

export async function insertAudit(entry: {
  actorId: any;
  action: string;
  entityType: string;
  entityId: any;
  details: any;
  ipAddress: any;
}) {
  const id = crypto.randomUUID();
  const details = JSON.stringify(entry.details ?? {});
  if (fs()) {
    await firestore()
      .collection('audit_logs')
      .doc(id)
      .set({
        id,
        actor_id: entry.actorId ?? null,
        action: entry.action,
        entity_type: entry.entityType,
        entity_id: entry.entityId ?? null,
        details_json: details,
        ip_address: entry.ipAddress ?? null,
        created_at: utcNow(),
      });
    return;
  }
  await query(
    `INSERT INTO audit_logs (id, actor_id, action, entity_type, entity_id, details_json, ip_address, created_at)
    VALUES (:id, :actorId, :action, :entityType, :entityId, :details, :ipAddress, UTC_TIMESTAMP())`,
    {
      id,
      actorId: entry.actorId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      details,
      ipAddress: entry.ipAddress,
    },
  );
}

export async function insertNotifications(
  userIds: string[],
  title: string,
  body: string,
  kind: string,
  entity: any,
) {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (!ids.length) return;
  const entityJson = entity ? JSON.stringify(entity) : null;
  if (fs()) {
    const db = firestore();
    const now = utcNow();
    for (let i = 0; i < ids.length; i += 400) {
      const batch = db.batch();
      for (const employeeId of ids.slice(i, i + 400)) {
        const id = crypto.randomUUID();
        batch.set(db.collection('notifications').doc(id), {
          id,
          employee_id: employeeId,
          title,
          body,
          kind,
          entity_json: entityJson,
          read_at: null,
          created_at: now,
        });
      }
      await batch.commit();
    }
    return;
  }
  // One chunked multi-row insert instead of a query per recipient: a per-user Promise.all
  // exhausted the pool's wait queue past ~30 active people.
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const values = chunk.map(() => '(?,?,?,?,?,?,UTC_TIMESTAMP())').join(',');
    const params: any[] = [];
    for (const userId of chunk)
      params.push(crypto.randomUUID(), userId, title, body, kind, entityJson);
    await query(
      `INSERT INTO notifications (id, employee_id, title, body, kind, entity_json, created_at) VALUES ${values}`,
      params,
    );
  }
}
