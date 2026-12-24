// Database operations behind the administration screens in routes/admin.mts: people, settings, the
// audit trail and small lists. Approvals are in approval-store.mts, attendance and leave reports in
// report-store.mts. Who may do what (the role guards) stays in the route, which passes it in.
import crypto from 'node:crypto';
import { Filter } from 'firebase-admin/firestore';
import { query, transaction } from '../db.mts';
import { isStaffMember, staffSql } from '../people.mts';
import {
  dataBackend,
  firestore,
  utcNow,
  stamped,
  uniqueGuard,
  pingFirestore,
} from './firestore.mts';

const fs = () => dataBackend === 'firestore';

export function docs(snap: FirebaseFirestore.QuerySnapshot) {
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
}
/** Documents by id, as a map. Reads each distinct id once. */
export async function byId(collection: string, ids: unknown[]): Promise<Map<string, any>> {
  const wanted = [...new Set(ids.filter(Boolean).map(String))];
  const found = new Map<string, any>();
  const db = firestore();
  for (let i = 0; i < wanted.length; i += 300)
    for (const s of await db.getAll(
      ...wanted.slice(i, i + 300).map((id) => db.collection(collection).doc(id)),
    ))
      if (s.exists) found.set(s.id, { id: s.id, ...(s.data() as any) });
  return found;
}
/** Newest first, then by id, matching the `ORDER BY <field> DESC, id DESC` used on MySQL. */
export const newestFirst = (field: string) => (a: any, b: any) =>
  String(b[field]).localeCompare(String(a[field])) || String(b.id).localeCompare(String(a.id));

// ---------------------------------------------------------------- people

export async function listActiveStaffIds(): Promise<string[]> {
  if (fs()) {
    const snap = await firestore().collection('employees').where('status', '==', 'ACTIVE').get();
    return docs(snap)
      .filter(isStaffMember)
      .map((e) => e.id);
  }
  const rows = await query(`SELECT id FROM employees WHERE status='ACTIVE' AND ${staffSql()}`);
  return rows.map((r: any) => r.id);
}

const USER_FIELDS = [
  'id',
  'employee_code',
  'full_name',
  'email',
  'role',
  'user_type',
  'status',
  'title',
  'position',
  'branch',
  'department',
  'phone',
  'profile_photo_key',
  'wfh_enabled',
  'joined_on',
  'probation_end_date',
  'works_as',
];
const ROLE_ORDER = ['SUPER_ADMIN', 'ADMIN', 'EMPLOYEE', 'INTERN'];

/** Everyone, by role then name, with their late entries over the last 30 days. */
export async function listUsers() {
  if (fs()) {
    const db = firestore();
    const since = utcNow(-30 * 86400000).slice(0, 10);
    const [people, late] = await Promise.all([
      db.collection('employees').get(),
      db
        .collection('attendance_records')
        .where('status', '==', 'LATE_ENTRY')
        .where('attendance_date', '>=', since)
        .select('employee_id')
        .get(),
    ]);
    const lateCount = new Map<string, number>();
    for (const d of late.docs) {
      const id = String(d.get('employee_id'));
      lateCount.set(id, (lateCount.get(id) || 0) + 1);
    }
    return docs(people)
      .map((e) => ({
        ...Object.fromEntries(USER_FIELDS.map((f) => [f, e[f] ?? null])),
        late_count: lateCount.get(e.id) || 0,
      }))
      .sort(
        (a: any, b: any) =>
          ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) ||
          String(a.full_name).localeCompare(String(b.full_name)) ||
          String(a.id).localeCompare(String(b.id)),
      );
  }
  return query(`SELECT e.id, e.employee_code, e.full_name, e.email, e.role, e.user_type, e.status, e.title, e.position, e.branch, e.department, e.phone, e.profile_photo_key, e.wfh_enabled, e.joined_on,
    e.probation_end_date, e.works_as, (SELECT COUNT(*) FROM attendance_records a WHERE a.employee_id=e.id AND a.attendance_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY) AND a.status='LATE_ENTRY') AS late_count
    FROM employees e ORDER BY FIELD(e.role, 'SUPER_ADMIN', 'ADMIN', 'EMPLOYEE', 'INTERN'), e.full_name, e.id`);
}

/**
 * Creates an employee with their joining record and onboarding tasks, all or nothing. A duplicate
 * email or employee code fails with the database's duplicate error, which the API reports as a 409.
 */
export async function createEmployee(e: {
  id: string;
  code: string;
  name: string;
  email: string;
  role: string;
  title: string;
  position: string;
  branch: string;
  department: string;
  phone: string | null;
  /** Null when the person enters it themselves at first sign-in. */
  joined: string | null;
  probation: string | null;
  wfh: boolean;
  history: { title: string; notes: string };
  tasks: Array<[title: string, category: string]>;
  actorId: string;
  /** Set only when bringing in existing staff (scripts/start-fresh-firestore.mts). */
  dateOfBirth?: string | null;
  openingLeave?: number;
  worksAs?: string | null;
}) {
  if (fs()) {
    const db = firestore();
    const due = new Date(`${e.joined || utcNow().slice(0, 10)}T12:00:00Z`);
    due.setUTCDate(due.getUTCDate() + 7);
    await db.runTransaction(async (tx) => {
      const now = utcNow();
      const row = {
        id: e.id,
        employee_code: e.code,
        full_name: e.name,
        email: e.email,
        email_lower: e.email.trim().toLowerCase(),
        google_subject: null,
        role: e.role,
        user_type: e.role,
        status: 'ACTIVE',
        session_version: 0,
        title: e.title,
        phone: e.phone,
        reporting_manager_id: null,
        joined_on: e.joined,
        probation_end_date: e.probation,
        wfh_enabled: e.wfh ? 1 : 0,
        created_at: now,
        updated_at: now,
        branch: e.branch,
        department: e.department,
        position: e.position,
        profile_photo_key: null,
        profile_photo_content_type: null,
        profile_photo_filename: null,
        date_of_birth: e.dateOfBirth ?? null,
        el_opening_balance: (e.openingLeave ?? 0).toFixed(2),
        works_as: e.worksAs ?? null,
      };
      for (const constraint of ['employees_email', 'employees_employee_code'])
        tx.create(uniqueGuard(constraint, row)!, { table: 'employees', id: e.id });
      tx.create(db.collection('employees').doc(e.id), row);
      // Without a joining date this record is written when the person enters it (saveOwnDetails).
      if (e.joined) {
        const historyId = crypto.randomUUID();
        tx.set(db.collection('employment_history').doc(historyId), {
          id: historyId,
          employee_id: e.id,
          event_type: 'JOINED',
          effective_date: e.joined,
          title: e.history.title,
          department: e.department,
          branch: e.branch,
          notes: e.history.notes,
          created_by: e.actorId,
          created_at: now,
        });
      }
      for (const [title, category] of e.tasks) {
        const taskId = crypto.randomUUID();
        tx.set(db.collection('onboarding_tasks').doc(taskId), {
          id: taskId,
          employee_id: e.id,
          title,
          category,
          due_date: due.toISOString().slice(0, 10),
          status: 'PENDING',
          completed_at: null,
          completed_by: null,
          notes: null,
          created_by: e.actorId,
          created_at: now,
          updated_at: now,
        });
      }
    });
    return;
  }
  await transaction(async (connection) => {
    await connection.execute(
      `INSERT INTO employees (id, employee_code, full_name, email, role, user_type, title, position, branch, department, phone, joined_on, probation_end_date, wfh_enabled, date_of_birth, el_opening_balance, works_as)
    VALUES (:id,:code,:name,:email,:role,:role,:title,:position,:branch,:department,:phone,:joined,:probation,:wfh,:birth,:opening,:worksAs)`,
      {
        id: e.id,
        code: e.code,
        name: e.name,
        email: e.email,
        role: e.role,
        title: e.title,
        position: e.position,
        branch: e.branch,
        department: e.department,
        phone: e.phone,
        joined: e.joined,
        probation: e.probation,
        wfh: e.wfh,
        birth: e.dateOfBirth ?? null,
        opening: e.openingLeave ?? 0,
        worksAs: e.worksAs ?? null,
      },
    );
    if (e.joined)
      await connection.execute(
        `INSERT INTO employment_history (id,employee_id,event_type,effective_date,title,department,branch,notes,created_by)
      VALUES (?,?,'JOINED',?,?,?,?,?,?)`,
        [
          crypto.randomUUID(),
          e.id,
          e.joined,
          e.history.title,
          e.department,
          e.branch,
          e.history.notes,
          e.actorId,
        ],
      );
    for (const [title, category] of e.tasks)
      await connection.execute(
        `INSERT INTO onboarding_tasks (id,employee_id,title,category,due_date,status,created_by)
        VALUES (?,?,?,?,DATE_ADD(?,INTERVAL 7 DAY),'PENDING',?)`,
        [crypto.randomUUID(), e.id, title, category, e.joined || utcNow().slice(0, 10), e.actorId],
      );
  });
}

export type EditableEmployee = {
  id: string;
  employee_code: string;
  full_name: string;
  email: string;
  role: string;
  user_type: string;
  status: string;
  session_version: number;
  el_opening_balance: string | number;
};
/**
 * Decides whether an edit may go ahead, by throwing if not. Runs inside the edit's transaction, on
 * the locked employee (undefined if there is none), before anything is written. It can run more than
 * once if the transaction is retried, so it must have no side effects.
 */
export type Authorize = (
  target: EditableEmployee | undefined,
  countActiveSuperAdmins: () => Promise<number>,
) => Promise<void> | void;

const emailTaken = () =>
  Object.assign(new Error('This email address is already assigned to another employee.'), {
    status: 409,
  });

/** How many active super administrators there are, read inside a Firestore transaction. */
export async function countSuperAdminsFirestore(tx: FirebaseFirestore.Transaction) {
  const people = await tx.get(
    firestore()
      .collection('employees')
      .where(
        Filter.or(
          Filter.where('role', '==', 'SUPER_ADMIN'),
          Filter.where('user_type', '==', 'SUPER_ADMIN'),
        ),
      ),
  );
  return docs(people).filter((e) => e.status === 'ACTIVE').length;
}
/**
 * The same on MySQL, which must lock them: two super admins leaving at once would otherwise each
 * count the other and leave nobody. One of the two now waits (or is retried after a deadlock) and is
 * refused.
 */
export async function lockSuperAdminsMysql(connection: any): Promise<number> {
  const [supers]: any = await connection.execute(
    "SELECT id FROM employees WHERE (role = 'SUPER_ADMIN' OR user_type = 'SUPER_ADMIN') AND status = 'ACTIVE' FOR UPDATE",
  );
  return supers.length;
}

/**
 * Updates an employee's columns and returns the row as it was before. With `endSessions`, also
 * bumps session_version and revokes every open session, so the change applies at once everywhere.
 * A new email address also ends every session, and unlinks the old Google account.
 * On Firestore an email change moves its unique guard and `email_lower` with it.
 */
export async function updateEmployee(
  id: string,
  changes: Record<string, any>,
  authorize: Authorize,
  { endSessions = false } = {},
): Promise<EditableEmployee> {
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const ref = db.collection('employees').doc(String(id));
      const snap = await tx.get(ref);
      const target: any = snap.exists ? { id: snap.id, ...(snap.data() as any) } : undefined;
      await authorize(target, () => countSuperAdminsFirestore(tx));
      const update: Record<string, any> = { ...changes };
      if (typeof update.wfh_enabled === 'boolean') update.wfh_enabled = update.wfh_enabled ? 1 : 0;
      if (update.el_opening_balance !== undefined)
        update.el_opening_balance = Number(update.el_opening_balance).toFixed(2);
      let oldGuard = null;
      let newGuard = null;
      if (update.email !== undefined) {
        update.email_lower = String(update.email).trim().toLowerCase();
        if (update.email_lower !== String(target.email).trim().toLowerCase()) {
          const others = docs(
            await tx.get(
              db.collection('employees').where('email_lower', '==', update.email_lower).limit(2),
            ),
          );
          if (others.some((e) => e.id !== target.id)) throw emailTaken();
          oldGuard = uniqueGuard('employees_email', { email: target.email });
          newGuard = uniqueGuard('employees_email', { email: update.email });
        }
      }
      const signOut = endSessions || Boolean(oldGuard);
      const sessions = signOut
        ? await tx.get(
            db
              .collection('employee_sessions')
              .where('employee_id', '==', target.id)
              .where('revoked_at', '==', null),
          )
        : null;
      if (signOut) update.session_version = Number(target.session_version || 0) + 1;
      if (oldGuard) tx.delete(oldGuard);
      // The new address belongs to a different Google account, which links itself at next sign-in.
      if (oldGuard && target.google_subject) {
        update.google_subject = null;
        tx.delete(
          uniqueGuard('employees_google_subject', { google_subject: target.google_subject })!,
        );
      }
      if (newGuard) tx.create(newGuard, { table: 'employees', id: target.id });
      tx.update(ref, stamped('employees', update));
      const now = utcNow();
      for (const s of sessions?.docs || []) tx.update(s.ref, { revoked_at: now });
      return target;
    });
  }
  return transaction(async (connection) => {
    const [rows]: any = await connection.execute(
      'SELECT id, employee_code, full_name, email, role, user_type, status, session_version, el_opening_balance FROM employees WHERE id=:id FOR UPDATE',
      { id },
    );
    const target = rows[0];
    await authorize(target, () => lockSuperAdminsMysql(connection));
    const emailChanged =
      changes.email !== undefined &&
      String(changes.email).toLowerCase() !== String(target.email).toLowerCase();
    const signOut = endSessions || emailChanged;
    if (emailChanged) {
      const [existing]: any = await connection.execute(
        'SELECT id FROM employees WHERE email=:email AND id!=:id LIMIT 1',
        { email: changes.email, id },
      );
      if (existing[0]) throw emailTaken();
    }
    // Column names come from the route's fixed list, never from the request.
    const sets = Object.keys(changes).map((column) => `${column}=?`);
    // The new address belongs to a different Google account, which links itself at next sign-in.
    if (emailChanged) sets.push('google_subject = NULL');
    if (signOut) sets.push('session_version = session_version + 1');
    await connection.execute(`UPDATE employees SET ${sets.join(',')} WHERE id=?`, [
      ...Object.values(changes),
      id,
    ]);
    if (signOut) {
      try {
        await connection.execute(
          'UPDATE employee_sessions SET revoked_at = UTC_TIMESTAMP() WHERE employee_id = :id AND revoked_at IS NULL',
          { id },
        );
      } catch {
        // Table may not exist in mock or pre-012 environments
      }
    }
    return target;
  });
}

export async function employeeExists(id: string): Promise<boolean> {
  if (fs()) return (await firestore().collection('employees').doc(String(id)).get()).exists;
  return Boolean((await query('SELECT id FROM employees WHERE id=:id LIMIT 1', { id }))[0]);
}

// ---------------------------------------------------------------- settings

/** Every setting, in key order. */
export async function listSettings(): Promise<
  Array<{ setting_key: string; setting_value: string; updated_at: string }>
> {
  if (fs()) {
    const snap = await firestore().collection('system_settings').get();
    return snap.docs
      .map((d) => {
        const s: any = d.data();
        return {
          setting_key: d.id,
          setting_value: String(s.setting_value),
          updated_at: s.updated_at,
        };
      })
      .sort((a, b) => a.setting_key.localeCompare(b.setting_key));
  }
  return query(
    'SELECT setting_key,setting_value,updated_at FROM system_settings ORDER BY setting_key',
  );
}

export async function saveSettings(input: Record<string, unknown>, actorId: string) {
  if (fs()) {
    const db = firestore();
    const batch = db.batch();
    for (const [key, value] of Object.entries(input))
      batch.set(
        db.collection('system_settings').doc(key),
        stamped('system_settings', {
          setting_key: key,
          setting_value: String(value),
          updated_by: actorId,
        }),
      );
    await batch.commit();
    return;
  }
  await transaction(async (connection) => {
    for (const [key, value] of Object.entries(input))
      await connection.execute(
        `INSERT INTO system_settings (setting_key,setting_value,updated_by) VALUES (:key,:value,:actor) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value),updated_by=VALUES(updated_by)`,
        { key, value: String(value), actor: actorId },
      );
  });
}

// ---------------------------------------------------------------- audit trail

/**
 * Changes whenever something is recorded in the audit log, which every change shown on the admin
 * overview is. Lets that screen ask "anything new?" for one read instead of reloading everything.
 * It counts today's entries: comparing the newest one would miss two made in the same second.
 */
export async function latestChange(): Promise<string> {
  const today = utcNow().slice(0, 10);
  const since = `${today} 00:00:00`;
  const count = fs()
    ? (
        await firestore().collection('audit_logs').where('created_at', '>=', since).count().get()
      ).data().count
    : (await query('SELECT COUNT(*) AS n FROM audit_logs WHERE created_at>=:since', { since }))[0]
        .n;
  return `${today}:${count}`;
}

/** The newest audit entries, optionally only those before a given time, with who did each. */
export async function listAudit({ limit, before }: { limit: number; before?: string }) {
  if (fs()) {
    let q = firestore().collection('audit_logs').orderBy('created_at', 'desc');
    // MySQL reads an ISO time as a datetime; stored values here are 'YYYY-MM-DD HH:MM:SS' strings.
    if (before) q = q.where('created_at', '<', before.replace('T', ' ').replace(/(\.\d+)?Z$/, ''));
    const logs = docs(await q.limit(limit).get());
    const actors = await byId(
      'employees',
      logs.map((l) => l.actor_id),
    );
    return logs.map((l) => ({
      id: l.id,
      action: l.action,
      entity_type: l.entity_type,
      entity_id: l.entity_id ?? null,
      details_json:
        typeof l.details_json === 'string' ? JSON.parse(l.details_json) : (l.details_json ?? null),
      ip_address: l.ip_address ?? null,
      created_at: l.created_at,
      actor_name: actors.get(l.actor_id)?.full_name ?? null,
      employee_code: actors.get(l.actor_id)?.employee_code ?? null,
    }));
  }
  return query(
    `SELECT l.id,l.action,l.entity_type,l.entity_id,l.details_json,l.ip_address,l.created_at,e.full_name AS actor_name,e.employee_code
    FROM audit_logs l LEFT JOIN employees e ON e.id=l.actor_id ${before ? 'WHERE l.created_at<:before' : ''} ORDER BY l.created_at DESC, l.id DESC LIMIT ${Number(limit)}`,
    before ? { before } : {},
  );
}

// ---------------------------------------------------------------- temporary exits

/**
 * Exits that belong to shifts dated `from` to `to`. An exit starts during its shift, so its own time
 * is at most a day either side of the shift's (Indian) date; that bounds the read, and the
 * attendance records given decide exactly which exits belong.
 */
export async function exitsForRecords(records: Map<string, any>, from: string, to: string) {
  const shift = (date: string, days: number) => {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const snap = await firestore()
    .collection('temporary_exits')
    .where('left_at', '>=', shift(from, -1))
    .where('left_at', '<', shift(to, 2))
    .get();
  return docs(snap).filter((x) => records.has(String(x.attendance_id)));
}

export async function listExitsOn(date: string) {
  if (fs()) {
    const records = new Map(
      docs(
        await firestore()
          .collection('attendance_records')
          .where('attendance_date', '==', date)
          .get(),
      ).map((r) => [r.id, r]),
    );
    const exits = await exitsForRecords(records, date, date);
    const people = await byId(
      'employees',
      exits.map((x) => x.employee_id),
    );
    return exits
      .filter((x) => people.has(x.employee_id))
      .sort(newestFirst('left_at'))
      .map((x) => ({
        id: x.id,
        left_at: x.left_at,
        returned_at: x.returned_at ?? null,
        reason: x.reason ?? null,
        full_name: people.get(x.employee_id).full_name,
        employee_code: people.get(x.employee_id).employee_code,
        attendance_date: records.get(x.attendance_id).attendance_date,
      }));
  }
  return query(
    `SELECT x.id,x.left_at,x.returned_at,x.reason,e.full_name,e.employee_code,a.attendance_date FROM temporary_exits x
    JOIN employees e ON e.id=x.employee_id JOIN attendance_records a ON a.id=x.attendance_id WHERE a.attendance_date=:date ORDER BY x.left_at DESC, x.id DESC`,
    { date },
  );
}

// ---------------------------------------------------------------- system health

/** The database's version label, after a round trip to it. */
export async function getDatabaseVersion(): Promise<string | null> {
  if (fs()) {
    await pingFirestore();
    return 'Cloud Firestore';
  }
  const rows = await query('SELECT VERSION() AS mysql_version, UTC_TIMESTAMP() AS database_time');
  return rows[0]?.mysql_version || null;
}
