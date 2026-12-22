// Database operations behind the HR screens in routes/enterprise.mts: the HR overview, the employee
// record, onboarding, documents, assets, policies, separations and the readiness checks. Learning
// claims, birthday passes and grievances are in benefits-store.mts.
//
// Rules (who may do what, what may change when) stay in the route. Where a rule has to hold at the
// moment of the write, the route passes it in and it runs inside the transaction; such a callback can
// run more than once if the transaction is retried, so it must have no side effects.
import crypto from 'node:crypto';
import { query, transaction } from '../db.mts';
import {
  dataBackend,
  firestore,
  lockRef,
  pingFirestore,
  stamped,
  uniqueGuard,
  utcNow,
} from './firestore.mts';
import {
  byId,
  countSuperAdminsFirestore,
  docs,
  lockSuperAdminsMysql,
  newestFirst,
  type Authorize,
} from './admin-store.mts';

const fs = () => dataBackend === 'firestore';
const PEOPLE_ROLES = ['EMPLOYEE', 'INTERN'];
const OPEN_CASES = ['OPEN', 'IN_PROGRESS'];

const compare = (a: unknown, b: unknown) =>
  String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
const pick = (row: any, fields: string[]) =>
  Object.fromEntries(fields.map((f) => [f, row[f] ?? null])) as any;
const countOf = async (q: FirebaseFirestore.Query) => (await q.count().get()).data().count;
/** Rows of a collection belonging to one employee. */
const ownedBy = async (collection: string, employeeId: string, field = 'employee_id') =>
  docs(await firestore().collection(collection).where(field, '==', String(employeeId)).get());
const isStaff = (e: any) => e.status === 'ACTIVE' && PEOPLE_ROLES.includes(e.role);
const activeStaffQuery = () =>
  firestore()
    .collection('employees')
    .where('status', '==', 'ACTIVE')
    .where('role', 'in', PEOPLE_ROLES);

/** An audit entry written in the same transaction as the change it records. */
export type AuditEntry = {
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  details: unknown;
  ipAddress: string | null | undefined;
};
async function auditMysql(connection: any, a: AuditEntry) {
  await connection.execute(
    `INSERT INTO audit_logs (id,actor_id,action,entity_type,entity_id,details_json,ip_address,created_at) VALUES (:id,:actor,:action,:entity,:entityId,:details,:ip,UTC_TIMESTAMP())`,
    {
      id: crypto.randomUUID(),
      actor: a.actorId,
      action: a.action,
      entity: a.entityType,
      entityId: a.entityId,
      details: JSON.stringify(a.details),
      ip: a.ipAddress,
    },
  );
}
function auditFirestore(tx: FirebaseFirestore.Transaction, a: AuditEntry) {
  const id = crypto.randomUUID();
  tx.set(firestore().collection('audit_logs').doc(id), {
    id,
    actor_id: a.actorId,
    action: a.action,
    entity_type: a.entityType,
    entity_id: a.entityId,
    details_json: JSON.stringify(a.details),
    ip_address: a.ipAddress ?? null,
    created_at: utcNow(),
  });
}

// ---------------------------------------------------------------- overview

/** `months` calendar months before a date, clamped to the month's last day as MySQL does. */
function monthsBefore(date: string, months: number) {
  const [y, m, d] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - months, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 - months, Math.min(d, last))).toISOString().slice(0, 10);
}

/**
 * Attendance over a range: how many different people have a record, and how many late and absent
 * records there are. Firestore cannot count distinct values, but asking "any record?" once per
 * person costs one read each, where loading the range would cost one read per person per day.
 */
async function attendanceCounts(employeeIds: string[], from: string, to: string) {
  const records = firestore().collection('attendance_records');
  const inRange = (q: FirebaseFirestore.Query) =>
    q.where('attendance_date', '>=', from).where('attendance_date', '<=', to);
  if (!(await countOf(inRange(records)))) return { present: 0, late: 0, absent: 0 };
  const [late, absent, ...found] = await Promise.all([
    countOf(inRange(records.where('status', '==', 'LATE_ENTRY'))),
    countOf(inRange(records.where('status', '==', 'ABSENT'))),
    ...employeeIds.map(async (id) =>
      (
        await inRange(records.where('employee_id', '==', id))
          .limit(1)
          .select()
          .get()
      ).empty
        ? 0
        : 1,
    ),
  ]);
  return { present: found.reduce((a: number, b) => a + b, 0), late, absent };
}

async function countByStatus(collection: string, statuses: string[]) {
  const c = firestore().collection(collection);
  const totals = await Promise.all(
    statuses.map(async (status) => ({
      status,
      total: await countOf(c.where('status', '==', status)),
    })),
  );
  return totals.filter((t) => t.total > 0);
}

/** Everything on the HR overview, as rows; the route turns them into summaries. */
export async function getHrOverview() {
  if (fs()) {
    const db = firestore();
    const today = utcNow().slice(0, 10);
    const inDays = (n: number) => utcNow(n * 86400000).slice(0, 10);
    const everyone = docs(await db.collection('employees').get());
    const active = everyone.filter((e) => e.status === 'ACTIVE');
    const ids = everyone.map((e) => e.id);
    const personById = new Map(everyone.map((e) => [e.id, e]));

    const trendStart = monthsBefore(today, 5);
    const months = [5, 4, 3, 2, 1, 0].map((n) => monthsBefore(`${today.slice(0, 7)}-01`, n));
    const [attendance, trend, leaveRows, onboarding, assets, policyRows, cases, withDocuments] =
      await Promise.all([
        attendanceCounts(ids, inDays(-29), today),
        Promise.all(
          months.map(async (first) => ({
            month: first.slice(0, 7),
            ...(await attendanceCounts(
              ids,
              first < trendStart ? trendStart : first,
              `${first.slice(0, 7)}-31`,
            )),
          })),
        ),
        db
          .collection('leave_requests')
          .where('start_date', '>=', `${today.slice(0, 4)}-01-01`)
          .get()
          .then(docs),
        countByStatus('onboarding_tasks', ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'BLOCKED']),
        countByStatus('company_assets', ['AVAILABLE', 'ASSIGNED', 'REPAIR', 'RETIRED']),
        db.collection('company_policies').orderBy('updated_at', 'desc').limit(12).get().then(docs),
        db.collection('separation_cases').where('status', 'in', OPEN_CASES).get().then(docs),
        Promise.all(
          active.map(async (e) => {
            const found = await db
              .collection('employee_documents')
              .where('employee_id', '==', e.id)
              .where('status', 'in', ['ACTIVE', 'EXPIRING'])
              .limit(1)
              .select()
              .get();
            return found.empty ? null : e.id;
          }),
        ),
      ]);

    const departments = new Map<string, { department: string; total: number }>();
    for (const e of active) {
      const name = e.department || 'Unassigned';
      const entry = departments.get(name.toLowerCase()) || { department: name, total: 0 };
      entry.total += 1;
      departments.set(name.toLowerCase(), entry);
    }
    const leave = new Map<string, any>();
    for (const l of leaveRows) {
      const t = leave.get(l.leave_type) || {
        leave_type: l.leave_type,
        approved: 0,
        pending: 0,
        committed: 0,
      };
      const days = Number(l.days || 0);
      if (l.status === 'APPROVED') t.approved += days;
      if (l.status === 'PENDING') t.pending += days;
      if (l.status === 'APPROVED' || l.status === 'PENDING') t.committed += days;
      leave.set(l.leave_type, t);
    }
    const documented = new Set(withDocuments);
    const activePeople = active.filter(isStaff).length;
    return {
      headcount: {
        total: everyone.length,
        active: active.length,
        admins: active.filter((e) => e.role === 'ADMIN').length,
      },
      departments: [...departments.values()]
        .sort((a, b) => b.total - a.total || a.department.localeCompare(b.department))
        .slice(0, 12),
      attendance,
      attendanceTrend: trend.filter((t) => t.present > 0),
      leave: [...leave.values()].sort((a, b) => compare(a.leave_type, b.leave_type)),
      onboarding,
      assets,
      policies: await Promise.all(
        policyRows.map(async (p) => ({
          ...pick(p, ['id', 'title', 'category', 'version', 'status', 'published_at']),
          active_people: activePeople,
          acknowledgements: await countAcknowledgements(p.id),
        })),
      ),
      separations: cases
        .filter((s) => personById.has(s.employee_id))
        .sort((a, b) => compare(a.last_working_date, b.last_working_date) || compare(a.id, b.id))
        .slice(0, 10)
        .map((s) => ({
          ...pick(s, ['id', 'employee_id', 'separation_type', 'last_working_date', 'status']),
          full_name: personById.get(s.employee_id)!.full_name,
          employee_code: personById.get(s.employee_id)!.employee_code,
        })),
      upcomingProbation: active
        .filter(
          (e) =>
            e.probation_end_date &&
            e.probation_end_date >= today &&
            e.probation_end_date <= inDays(60),
        )
        .sort((a, b) => compare(a.probation_end_date, b.probation_end_date) || compare(a.id, b.id))
        .slice(0, 12)
        .map((e) =>
          pick(e, ['id', 'full_name', 'employee_code', 'joined_on', 'probation_end_date']),
        ),
      missingDocuments: active
        .filter((e) => !documented.has(e.id))
        .sort((a, b) => a.full_name.localeCompare(b.full_name) || compare(a.id, b.id))
        .slice(0, 20)
        .map((e) => pick(e, ['id', 'full_name', 'employee_code'])),
    };
  }
  const [
    headcount,
    departments,
    attendance,
    attendanceTrend,
    leave,
    onboarding,
    assets,
    policies,
    separations,
    upcomingProbation,
    missingDocuments,
  ] = await Promise.all([
    query(
      `SELECT COUNT(*) total,SUM(status='ACTIVE') active,SUM(role='ADMIN' AND status='ACTIVE') admins FROM employees`,
    ),
    query(
      `SELECT COALESCE(NULLIF(department,''),'Unassigned') department,COUNT(*) total FROM employees WHERE status='ACTIVE' GROUP BY COALESCE(NULLIF(department,''),'Unassigned') ORDER BY total DESC,department LIMIT 12`,
    ),
    query(
      `SELECT COUNT(DISTINCT employee_id) present,SUM(status='LATE_ENTRY') late,SUM(status='ABSENT') absent FROM attendance_records WHERE attendance_date BETWEEN DATE_SUB(CURDATE(),INTERVAL 29 DAY) AND CURDATE()`,
    ),
    query(
      `SELECT DATE_FORMAT(attendance_date,'%Y-%m') month,COUNT(DISTINCT employee_id) present,SUM(status='LATE_ENTRY') late,SUM(status='ABSENT') absent FROM attendance_records WHERE attendance_date>=DATE_SUB(CURDATE(),INTERVAL 5 MONTH) GROUP BY month ORDER BY month`,
    ),
    query(
      `SELECT leave_type,SUM(CASE WHEN status='APPROVED' THEN days ELSE 0 END) approved,SUM(CASE WHEN status='PENDING' THEN days ELSE 0 END) pending,SUM(CASE WHEN status IN ('APPROVED','PENDING') THEN days ELSE 0 END) committed FROM leave_requests WHERE start_date>=DATE_FORMAT(CURDATE(),'%Y-01-01') GROUP BY leave_type ORDER BY CAST(leave_type AS CHAR)`,
    ),
    query(`SELECT status,COUNT(*) total FROM onboarding_tasks GROUP BY status`),
    query(`SELECT status,COUNT(*) total FROM company_assets GROUP BY status`),
    query(
      `SELECT p.id,p.title,p.category,p.version,p.status,p.published_at,(SELECT COUNT(*) FROM employees e WHERE e.status='ACTIVE' AND e.role IN ('EMPLOYEE','INTERN')) active_people,(SELECT COUNT(*) FROM policy_acknowledgements a WHERE a.policy_id=p.id) acknowledgements FROM company_policies p ORDER BY p.updated_at DESC,p.id DESC LIMIT 12`,
    ),
    query(
      `SELECT s.id,s.employee_id,s.separation_type,s.last_working_date,s.status,e.full_name,e.employee_code FROM separation_cases s JOIN employees e ON e.id=s.employee_id WHERE s.status IN ('OPEN','IN_PROGRESS') ORDER BY s.last_working_date ASC,s.id LIMIT 10`,
    ),
    query(
      `SELECT id,full_name,employee_code,joined_on,probation_end_date FROM employees WHERE status='ACTIVE' AND probation_end_date IS NOT NULL AND probation_end_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(),INTERVAL 60 DAY) ORDER BY probation_end_date,id LIMIT 12`,
    ),
    query(
      `SELECT e.id,e.full_name,e.employee_code FROM employees e LEFT JOIN employee_documents d ON d.employee_id=e.id AND d.status IN ('ACTIVE','EXPIRING') WHERE e.status='ACTIVE' GROUP BY e.id HAVING COUNT(d.id)=0 ORDER BY e.full_name,e.id LIMIT 20`,
    ),
  ]);
  return {
    headcount: headcount[0],
    departments,
    attendance: attendance[0],
    attendanceTrend,
    leave,
    onboarding,
    assets,
    policies,
    separations,
    upcomingProbation,
    missingDocuments,
  };
}

// ---------------------------------------------------------------- the employee record

const LIFECYCLE_FIELDS = [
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
  'joined_on',
  'probation_end_date',
  'wfh_enabled',
  'session_version',
];
const DOCUMENT_FIELDS = [
  'id',
  'document_type',
  'title',
  'description',
  'original_filename',
  'content_type',
  'size_bytes',
  'issued_on',
  'expires_on',
  'status',
  'created_at',
];
/** Soonest to expire first, undated last, then newest. */
const byExpiry = (a: any, b: any) =>
  compare(a.expires_on || '9999-12-31', b.expires_on || '9999-12-31') ||
  newestFirst('created_at')(a, b);

/** An employee's HR record, or null if there is no such employee. */
export async function getLifecycle(id: string) {
  if (fs()) {
    const snap = await firestore().collection('employees').doc(String(id)).get();
    if (!snap.exists) return null;
    const [contacts, tasks, history, documents, assets, cases] = await Promise.all([
      ownedBy('employee_emergency_contacts', id),
      ownedBy('onboarding_tasks', id),
      ownedBy('employment_history', id),
      ownedBy('employee_documents', id),
      ownedBy('company_assets', id, 'assigned_employee_id'),
      ownedBy('separation_cases', id),
    ]);
    const list = (rows: any[], order: (a: any, b: any) => number, fields: string[]) =>
      rows.sort(order).map((r) => pick(r, fields));
    return {
      employee: pick({ ...snap.data(), id: snap.id }, LIFECYCLE_FIELDS),
      contacts: list(
        contacts,
        (a, b) =>
          Number(b.is_primary) - Number(a.is_primary) ||
          a.contact_name.localeCompare(b.contact_name) ||
          compare(a.id, b.id),
        [
          'id',
          'contact_name',
          'relationship',
          'phone',
          'email',
          'is_primary',
          'created_at',
          'updated_at',
        ],
      ),
      tasks: list(
        tasks,
        (a, b) =>
          compare(a.due_date || '9999-12-31', b.due_date || '9999-12-31') ||
          a.title.localeCompare(b.title) ||
          compare(a.id, b.id),
        ['id', 'title', 'category', 'due_date', 'status', 'completed_at', 'notes'],
      ),
      history: list(
        history,
        (a, b) => compare(b.effective_date, a.effective_date) || newestFirst('created_at')(a, b),
        [
          'id',
          'event_type',
          'effective_date',
          'title',
          'department',
          'branch',
          'notes',
          'created_at',
        ],
      ),
      documents: list(documents, byExpiry, DOCUMENT_FIELDS),
      assets: list(assets, newestFirst('updated_at'), [
        'id',
        'asset_tag',
        'name',
        'category',
        'serial_number',
        'status',
        'assigned_at',
        'returned_at',
        'notes',
      ]),
      separation:
        list(cases, newestFirst('created_at'), [
          'id',
          'separation_type',
          'reason',
          'last_working_date',
          'status',
          'notes',
          'completed_at',
          'created_at',
        ])[0] || null,
    };
  }
  const employees = await query(
    'SELECT id,employee_code,full_name,email,role,user_type,status,title,position,branch,department,phone,joined_on,probation_end_date,wfh_enabled,session_version FROM employees WHERE id=:id LIMIT 1',
    { id },
  );
  if (!employees[0]) return null;
  const [contacts, tasks, history, documents, assets, separation] = await Promise.all([
    query(
      'SELECT id,contact_name,relationship,phone,email,is_primary,created_at,updated_at FROM employee_emergency_contacts WHERE employee_id=:id ORDER BY is_primary DESC,contact_name,id',
      { id },
    ),
    query(
      'SELECT id,title,category,due_date,status,completed_at,notes FROM onboarding_tasks WHERE employee_id=:id ORDER BY (due_date IS NULL),due_date,title,id',
      { id },
    ),
    query(
      'SELECT id,event_type,effective_date,title,department,branch,notes,created_at FROM employment_history WHERE employee_id=:id ORDER BY effective_date DESC,created_at DESC,id DESC',
      { id },
    ),
    query(
      "SELECT id,document_type,title,description,original_filename,content_type,size_bytes,issued_on,expires_on,status,created_at FROM employee_documents WHERE employee_id=:id ORDER BY COALESCE(expires_on,'9999-12-31') ASC,created_at DESC,id DESC",
      { id },
    ),
    query(
      'SELECT id,asset_tag,name,category,serial_number,status,assigned_at,returned_at,notes FROM company_assets WHERE assigned_employee_id=:id ORDER BY updated_at DESC,id DESC',
      { id },
    ),
    query(
      'SELECT id,separation_type,reason,last_working_date,status,notes,completed_at,created_at FROM separation_cases WHERE employee_id=:id ORDER BY created_at DESC,id DESC LIMIT 1',
      { id },
    ),
  ]);
  return {
    employee: employees[0],
    contacts,
    tasks,
    history,
    documents,
    assets,
    separation: separation[0] || null,
  };
}

export async function createOnboardingTask(
  t: {
    id: string;
    employeeId: string;
    title: string;
    category: string;
    dueDate: string | null;
    notes: string | null;
    actorId: string;
  },
  entry: AuditEntry,
) {
  if (fs()) {
    const db = firestore();
    await db.runTransaction(async (tx) => {
      const now = utcNow();
      tx.create(db.collection('onboarding_tasks').doc(t.id), {
        id: t.id,
        employee_id: t.employeeId,
        title: t.title,
        category: t.category,
        due_date: t.dueDate,
        status: 'PENDING',
        completed_at: null,
        completed_by: null,
        notes: t.notes,
        created_by: t.actorId,
        created_at: now,
        updated_at: now,
      });
      auditFirestore(tx, entry);
    });
    return;
  }
  await transaction(async (connection) => {
    await connection.execute(
      'INSERT INTO onboarding_tasks (id,employee_id,title,category,due_date,notes,created_by) VALUES (:id,:employeeId,:title,:category,:dueDate,:notes,:actorId)',
      t,
    );
    await auditMysql(connection, entry);
  });
}

/** Sets a task's status and notes; returns false if there is no such task. */
export async function updateOnboardingTask(
  id: string,
  change: { status: string; notes: string | null },
  entry: AuditEntry,
): Promise<boolean> {
  const done = change.status === 'COMPLETED';
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const ref = db.collection('onboarding_tasks').doc(String(id));
      if (!(await tx.get(ref)).exists) return false;
      tx.update(
        ref,
        stamped('onboarding_tasks', {
          status: change.status,
          notes: change.notes,
          completed_at: done ? utcNow() : null,
          completed_by: done ? entry.actorId : null,
        }),
      );
      auditFirestore(tx, entry);
      return true;
    });
  }
  return transaction(async (connection) => {
    const [rows] = await connection.execute(
      'SELECT id FROM onboarding_tasks WHERE id=:id LIMIT 1 FOR UPDATE',
      { id },
    );
    if (!rows[0]) return false;
    await connection.execute(
      `UPDATE onboarding_tasks SET status=:status,notes=:notes,completed_at=${done ? 'UTC_TIMESTAMP()' : 'NULL'},completed_by=:by WHERE id=:id`,
      { status: change.status, notes: change.notes, by: done ? entry.actorId : null, id },
    );
    await auditMysql(connection, entry);
    return true;
  });
}

export async function insertHistory(h: {
  id: string;
  employeeId: string;
  eventType: string;
  effectiveDate: string;
  title: string | null;
  department: string | null;
  branch: string | null;
  notes: string | null;
  actorId: string;
}) {
  if (fs()) {
    await firestore().collection('employment_history').doc(h.id).create({
      id: h.id,
      employee_id: h.employeeId,
      event_type: h.eventType,
      effective_date: h.effectiveDate,
      title: h.title,
      department: h.department,
      branch: h.branch,
      notes: h.notes,
      created_by: h.actorId,
      created_at: utcNow(),
    });
    return;
  }
  await query(
    'INSERT INTO employment_history (id,employee_id,event_type,effective_date,title,department,branch,notes,created_by) VALUES (:id,:employeeId,:eventType,:effectiveDate,:title,:department,:branch,:notes,:actorId)',
    h,
  );
}

/** Adds a contact. A new primary contact replaces the previous one in the same transaction. */
export async function insertEmergencyContact(c: {
  id: string;
  employeeId: string;
  name: string;
  relationship: string;
  phone: string;
  email: string | null;
  primary: boolean;
}) {
  if (fs()) {
    const db = firestore();
    await db.runTransaction(async (tx) => {
      const lock = lockRef(`employee-contacts__${c.employeeId}`);
      await tx.get(lock);
      const current = c.primary
        ? await tx.get(
            db
              .collection('employee_emergency_contacts')
              .where('employee_id', '==', c.employeeId)
              .where('is_primary', '==', 1),
          )
        : null;
      const now = utcNow();
      for (const d of current?.docs || [])
        tx.update(d.ref, stamped('employee_emergency_contacts', { is_primary: 0 }));
      tx.create(db.collection('employee_emergency_contacts').doc(c.id), {
        id: c.id,
        employee_id: c.employeeId,
        contact_name: c.name,
        relationship: c.relationship,
        phone: c.phone,
        email: c.email,
        is_primary: c.primary ? 1 : 0,
        created_at: now,
        updated_at: now,
      });
      tx.set(lock, { touched_at: now });
    });
    return;
  }
  await transaction(async (connection) => {
    if (c.primary) {
      await connection.execute('SELECT id FROM employees WHERE id=:id FOR UPDATE', {
        id: c.employeeId,
      });
      await connection.execute(
        'UPDATE employee_emergency_contacts SET is_primary=FALSE WHERE employee_id=:id',
        { id: c.employeeId },
      );
    }
    await connection.execute(
      'INSERT INTO employee_emergency_contacts (id,employee_id,contact_name,relationship,phone,email,is_primary) VALUES (:id,:employeeId,:name,:relationship,:phone,:email,:primary)',
      c,
    );
  });
}

// ---------------------------------------------------------------- documents

export async function listOwnDocuments(employeeId: string) {
  if (fs())
    return (await ownedBy('employee_documents', employeeId))
      .filter((d) => d.status !== 'ARCHIVED')
      .sort(byExpiry)
      .map((d) => pick(d, DOCUMENT_FIELDS));
  return query(
    `SELECT id,document_type,title,description,original_filename,content_type,size_bytes,issued_on,expires_on,status,created_at FROM employee_documents WHERE employee_id=:employee AND status<>'ARCHIVED' ORDER BY COALESCE(expires_on,'9999-12-31') ASC,created_at DESC,id DESC`,
    { employee: employeeId },
  );
}

type StoredDocument = {
  object_key: string | null;
  original_filename: string;
  content_type: string;
};

/** A document's stored file, for HR. */
export async function getDocument(id: string): Promise<StoredDocument | null> {
  if (fs()) {
    const snap = await firestore().collection('employee_documents').doc(String(id)).get();
    return snap.exists
      ? pick(snap.data(), ['object_key', 'original_filename', 'content_type'])
      : null;
  }
  const rows = await query(
    'SELECT object_key,original_filename,content_type FROM employee_documents WHERE id=:id LIMIT 1',
    { id },
  );
  return rows[0] || null;
}

/** A document's stored file, only if it belongs to this employee and is not archived. */
export async function getOwnDocument(
  id: string,
  employeeId: string,
): Promise<StoredDocument | null> {
  if (fs()) {
    const snap = await firestore().collection('employee_documents').doc(String(id)).get();
    const d: any = snap.data();
    if (!d || d.employee_id !== employeeId || d.status === 'ARCHIVED') return null;
    return pick(d, ['object_key', 'original_filename', 'content_type']);
  }
  const rows = await query(
    `SELECT object_key,original_filename,content_type FROM employee_documents WHERE id=:id AND employee_id=:employee AND status<>'ARCHIVED' LIMIT 1`,
    { id, employee: employeeId },
  );
  return rows[0] || null;
}

export async function insertDocument(d: {
  id: string;
  employeeId: string;
  type: string;
  title: string;
  description: string | null;
  key: string;
  filename: string;
  contentType: string;
  size: number;
  issuedOn: string | null;
  expiresOn: string | null;
  actorId: string;
}) {
  if (fs()) {
    const now = utcNow();
    await firestore().collection('employee_documents').doc(d.id).create({
      id: d.id,
      employee_id: d.employeeId,
      document_type: d.type,
      title: d.title,
      description: d.description,
      object_key: d.key,
      original_filename: d.filename,
      content_type: d.contentType,
      size_bytes: d.size,
      issued_on: d.issuedOn,
      expires_on: d.expiresOn,
      status: 'ACTIVE',
      uploaded_by: d.actorId,
      created_at: now,
      updated_at: now,
    });
    return;
  }
  await query(
    'INSERT INTO employee_documents (id,employee_id,document_type,title,description,object_key,original_filename,content_type,size_bytes,issued_on,expires_on,uploaded_by) VALUES (:id,:employeeId,:type,:title,:description,:key,:filename,:contentType,:size,:issuedOn,:expiresOn,:actorId)',
    d,
  );
}

// ---------------------------------------------------------------- assets

const ASSET_ORDER = ['ASSIGNED', 'REPAIR', 'AVAILABLE', 'RETIRED'];

export async function listAssets() {
  if (fs()) {
    const assets = docs(await firestore().collection('company_assets').get());
    const people = await byId(
      'employees',
      assets.map((a) => a.assigned_employee_id),
    );
    return assets
      .sort(
        (a, b) =>
          ASSET_ORDER.indexOf(a.status) - ASSET_ORDER.indexOf(b.status) ||
          a.name.localeCompare(b.name) ||
          compare(a.id, b.id),
      )
      .map((a) => ({
        ...pick(a, [
          'id',
          'asset_tag',
          'name',
          'category',
          'serial_number',
          'status',
          'assigned_employee_id',
          'assigned_at',
          'returned_at',
          'notes',
        ]),
        full_name: people.get(a.assigned_employee_id)?.full_name ?? null,
        employee_code: people.get(a.assigned_employee_id)?.employee_code ?? null,
      }));
  }
  return query(
    "SELECT a.id,a.asset_tag,a.name,a.category,a.serial_number,a.status,a.assigned_employee_id,a.assigned_at,a.returned_at,a.notes,e.full_name,e.employee_code FROM company_assets a LEFT JOIN employees e ON e.id=a.assigned_employee_id ORDER BY FIELD(a.status,'ASSIGNED','REPAIR','AVAILABLE','RETIRED'),a.name,a.id",
  );
}

/** Adds an asset. A tag already in use fails with the database's duplicate error (a 409). */
export async function insertAsset(a: {
  id: string;
  tag: string;
  name: string;
  category: string;
  serial: string | null;
  notes: string | null;
  actorId: string;
}) {
  if (fs()) {
    const db = firestore();
    await db.runTransaction(async (tx) => {
      const now = utcNow();
      tx.create(uniqueGuard('company_assets_asset_tag', { asset_tag: a.tag })!, {
        table: 'company_assets',
        id: a.id,
      });
      tx.create(db.collection('company_assets').doc(a.id), {
        id: a.id,
        asset_tag: a.tag,
        name: a.name,
        category: a.category,
        serial_number: a.serial,
        status: 'AVAILABLE',
        assigned_employee_id: null,
        assigned_at: null,
        returned_at: null,
        notes: a.notes,
        created_by: a.actorId,
        created_at: now,
        updated_at: now,
      });
    });
    return;
  }
  await query(
    'INSERT INTO company_assets (id,asset_tag,name,category,serial_number,notes,created_by) VALUES (:id,:tag,:name,:category,:serial,:notes,:actorId)',
    a,
  );
}

/**
 * Changes an asset's status, holder and notes. `decide` sees who holds it now and can ask whether
 * someone is active staff; it returns the new state or throws. A null note keeps the current one.
 */
export async function updateAsset(
  id: string,
  decide: (
    holder: string | null,
    isActiveStaff: (employeeId: string) => Promise<boolean>,
  ) => Promise<{ status: string; holder: string | null; notes: string | null }>,
): Promise<{ status: string; holder: string | null; handedOver: boolean } | null> {
  const outcome = (before: string | null, next: { status: string; holder: string | null }) => ({
    status: next.status,
    holder: next.holder,
    handedOver: Boolean(next.holder && next.holder !== before),
  });
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const ref = db.collection('company_assets').doc(String(id));
      const snap = await tx.get(ref);
      if (!snap.exists) return null;
      const before = snap.get('assigned_employee_id') ?? null;
      const next = await decide(before, async (employeeId) => {
        const e = (await tx.get(db.collection('employees').doc(employeeId))).data();
        return Boolean(e && isStaff(e));
      });
      const result = outcome(before, next);
      tx.update(
        ref,
        stamped('company_assets', {
          status: next.status,
          assigned_employee_id: next.holder,
          ...(result.handedOver ? { assigned_at: utcNow() } : {}),
          ...(before && !next.holder ? { returned_at: utcNow() } : {}),
          ...(next.notes === null ? {} : { notes: next.notes }),
        }),
      );
      return result;
    });
  }
  return transaction(async (connection) => {
    const [rows] = await connection.execute(
      'SELECT id,assigned_employee_id FROM company_assets WHERE id=:id LIMIT 1 FOR UPDATE',
      { id },
    );
    if (!rows[0]) return null;
    const before = rows[0].assigned_employee_id;
    const next = await decide(before, async (employeeId) => {
      const [people] = await connection.execute(
        "SELECT id FROM employees WHERE id=:id AND status='ACTIVE' AND role IN ('EMPLOYEE','INTERN') LIMIT 1",
        { id: employeeId },
      );
      return Boolean(people[0]);
    });
    const result = outcome(before, next);
    await connection.execute(
      'UPDATE company_assets SET status=:status,assigned_employee_id=:holder,assigned_at=CASE WHEN :handedOver=1 THEN UTC_TIMESTAMP() ELSE assigned_at END,returned_at=CASE WHEN :returned=1 THEN UTC_TIMESTAMP() ELSE returned_at END,notes=COALESCE(:notes,notes) WHERE id=:id',
      {
        status: next.status,
        holder: next.holder,
        handedOver: result.handedOver ? 1 : 0,
        returned: before && !next.holder ? 1 : 0,
        notes: next.notes,
        id,
      },
    );
    return result;
  });
}

// ---------------------------------------------------------------- policies

const countAcknowledgements = (policyId: string) =>
  countOf(firestore().collection('policy_acknowledgements').where('policy_id', '==', policyId));

/** Published policies, with whether and how this employee acknowledged each. */
export async function listPublishedPolicies(employeeId: string) {
  if (fs()) {
    const [policies, mine] = await Promise.all([
      firestore()
        .collection('company_policies')
        .where('status', '==', 'PUBLISHED')
        .get()
        .then(docs),
      ownedBy('policy_acknowledgements', employeeId),
    ]);
    const ackOf = new Map(mine.map((a) => [a.policy_id, a]));
    return policies
      .sort(
        (a, b) =>
          compare(b.published_at || '', a.published_at || '') || newestFirst('created_at')(a, b),
      )
      .map((p) => {
        const a: any = ackOf.get(p.id);
        return {
          ...pick(p, ['id', 'title', 'category', 'version', 'body', 'status', 'published_at']),
          acknowledged: a ? 1 : 0,
          acknowledged_at: a?.acknowledged_at ?? null,
          ip_address: a?.ip_address ?? null,
          user_agent: a?.user_agent ?? null,
        };
      });
  }
  return query(
    `SELECT p.id,p.title,p.category,p.version,p.body,p.status,p.published_at,
    CASE WHEN a.id IS NULL THEN 0 ELSE 1 END acknowledged,
    a.acknowledged_at, a.ip_address, a.user_agent
    FROM company_policies p
    LEFT JOIN policy_acknowledgements a ON a.policy_id=p.id AND a.employee_id=:employee
    WHERE p.status='PUBLISHED'
    ORDER BY p.published_at DESC,p.created_at DESC,p.id DESC`,
    { employee: employeeId },
  );
}

/**
 * Records that an employee acknowledged a policy, once per person: repeating it refreshes the time
 * and device. Returns the policy's title, or null if it does not exist or is not published.
 */
export async function acknowledgePolicy(a: {
  policyId: string;
  employeeId: string;
  ip: string | null | undefined;
  userAgent: string | null;
}): Promise<string | null> {
  const id = crypto.randomUUID();
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const policy = (
        await tx.get(db.collection('company_policies').doc(String(a.policyId)))
      ).data();
      if (!policy || policy.status !== 'PUBLISHED') return null;
      const guard = uniqueGuard('uq_policy_employee_ack', {
        policy_id: a.policyId,
        employee_id: a.employeeId,
      })!;
      const existing = await tx.get(guard);
      const acks = db.collection('policy_acknowledgements');
      const seen = {
        acknowledged_at: utcNow(),
        ip_address: a.ip ?? null,
        user_agent: a.userAgent,
      };
      if (existing.exists) tx.update(acks.doc(existing.get('id')), seen);
      else {
        tx.create(guard, { table: 'policy_acknowledgements', id });
        tx.create(acks.doc(id), {
          id,
          policy_id: a.policyId,
          employee_id: a.employeeId,
          ...seen,
        });
      }
      return policy.title;
    });
  }
  const rows = await query(
    "SELECT id,title FROM company_policies WHERE id=:id AND status='PUBLISHED' LIMIT 1",
    { id: a.policyId },
  );
  if (!rows[0]) return null;
  await query(
    `INSERT INTO policy_acknowledgements (id,policy_id,employee_id,acknowledged_at,ip_address,user_agent)
    VALUES (:id,:policy,:employee,UTC_TIMESTAMP(),:ip,:ua)
    ON DUPLICATE KEY UPDATE acknowledged_at=VALUES(acknowledged_at),ip_address=VALUES(ip_address),user_agent=VALUES(user_agent)`,
    { id, policy: a.policyId, employee: a.employeeId, ip: a.ip, ua: a.userAgent },
  );
  return rows[0].title;
}

export async function listAcknowledgements(policyId: string) {
  if (fs()) {
    const acks = await ownedBy('policy_acknowledgements', policyId, 'policy_id');
    const people = await byId(
      'employees',
      acks.map((a) => a.employee_id),
    );
    return acks
      .filter((a) => people.has(a.employee_id))
      .sort(newestFirst('acknowledged_at'))
      .map((a) => {
        const e = people.get(a.employee_id);
        return {
          ...pick(a, ['id', 'acknowledged_at', 'ip_address', 'user_agent']),
          employee_id: e.id,
          ...pick(e, ['full_name', 'employee_code', 'email', 'department']),
        };
      });
  }
  return query(
    `SELECT a.id,a.acknowledged_at,a.ip_address,a.user_agent,
    e.id AS employee_id,e.full_name,e.employee_code,e.email,e.department
    FROM policy_acknowledgements a
    JOIN employees e ON e.id=a.employee_id
    WHERE a.policy_id=:id
    ORDER BY a.acknowledged_at DESC,a.id DESC`,
    { id: policyId },
  );
}

/** Every policy, most recently changed first, with its acknowledgement count. */
export async function listPolicies() {
  if (fs()) {
    const [policies, activePeople] = await Promise.all([
      firestore().collection('company_policies').get().then(docs),
      countOf(activeStaffQuery()),
    ]);
    return Promise.all(
      policies.sort(newestFirst('updated_at')).map(async (p) => ({
        ...pick(p, [
          'id',
          'title',
          'category',
          'version',
          'body',
          'status',
          'published_at',
          'created_at',
          'updated_at',
        ]),
        acknowledgements: await countAcknowledgements(p.id),
        active_people: activePeople,
      })),
    );
  }
  return query(
    "SELECT p.id,p.title,p.category,p.version,p.body,p.status,p.published_at,p.created_at,p.updated_at,(SELECT COUNT(*) FROM policy_acknowledgements a WHERE a.policy_id=p.id) acknowledgements,(SELECT COUNT(*) FROM employees e WHERE e.status='ACTIVE' AND e.role IN ('EMPLOYEE','INTERN')) active_people FROM company_policies p ORDER BY p.updated_at DESC,p.id DESC",
  );
}

export async function insertPolicy(p: {
  id: string;
  title: string;
  category: string;
  version: string;
  body: string;
  actorId: string;
}) {
  if (fs()) {
    const now = utcNow();
    await firestore().collection('company_policies').doc(p.id).create({
      id: p.id,
      title: p.title,
      category: p.category,
      version: p.version,
      body: p.body,
      status: 'DRAFT',
      published_at: null,
      created_by: p.actorId,
      created_at: now,
      updated_at: now,
    });
    return;
  }
  await query(
    'INSERT INTO company_policies (id,title,category,version,body,created_by) VALUES (:id,:title,:category,:version,:body,:actorId)',
    p,
  );
}

/**
 * Edits a policy. `authorize` sees its current status and whether anyone has acknowledged it, and
 * throws to refuse. Publishing sets published_at once; draft and archived clear it. Returns the
 * policy's title and version afterwards, or null if there is no such policy.
 */
export async function updatePolicy(
  id: string,
  changes: Partial<Record<'title' | 'category' | 'version' | 'body' | 'status', string>>,
  authorize: (current: { status: string; acknowledged: boolean }) => void,
): Promise<{ title: string; version: string } | null> {
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const ref = db.collection('company_policies').doc(String(id));
      const current: any = (await tx.get(ref)).data();
      if (!current) return null;
      const acks = await tx.get(
        db.collection('policy_acknowledgements').where('policy_id', '==', String(id)).limit(1),
      );
      authorize({ status: current.status, acknowledged: !acks.empty });
      const update: Record<string, any> = { ...changes };
      if (changes.status === 'PUBLISHED') update.published_at = current.published_at || utcNow();
      else if (changes.status) update.published_at = null;
      tx.update(ref, stamped('company_policies', update));
      return {
        title: changes.title ?? current.title,
        version: changes.version ?? current.version,
      };
    });
  }
  return transaction(async (connection) => {
    const [rows] = await connection.execute(
      'SELECT p.status,p.title,p.version,(SELECT COUNT(*) FROM policy_acknowledgements a WHERE a.policy_id=p.id) acknowledgements FROM company_policies p WHERE p.id=? LIMIT 1 FOR UPDATE',
      [id],
    );
    if (!rows[0]) return null;
    authorize({ status: rows[0].status, acknowledged: Number(rows[0].acknowledgements) > 0 });
    // Column names come from the route's validated schema, never from the request.
    const sets = Object.keys(changes).map((column) => `${column}=?`);
    if (changes.status === 'PUBLISHED')
      sets.push('published_at=COALESCE(published_at,UTC_TIMESTAMP())');
    else if (changes.status) sets.push('published_at=NULL');
    await connection.execute(`UPDATE company_policies SET ${sets.join(',')} WHERE id=?`, [
      ...Object.values(changes),
      id,
    ]);
    return {
      title: changes.title ?? rows[0].title,
      version: changes.version ?? rows[0].version,
    };
  });
}

// ---------------------------------------------------------------- separations

const CASE_ORDER = ['OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];

export async function listSeparations() {
  if (fs()) {
    const cases = docs(await firestore().collection('separation_cases').get());
    const people = await byId(
      'employees',
      cases.map((s) => s.employee_id),
    );
    return cases
      .filter((s) => people.has(s.employee_id))
      .sort(
        (a, b) =>
          CASE_ORDER.indexOf(a.status) - CASE_ORDER.indexOf(b.status) ||
          compare(a.last_working_date, b.last_working_date) ||
          compare(a.id, b.id),
      )
      .map((s) => ({
        ...pick(s, [
          'id',
          'employee_id',
          'separation_type',
          'reason',
          'last_working_date',
          'status',
          'notes',
          'completed_at',
          'created_at',
        ]),
        ...pick(people.get(s.employee_id), ['full_name', 'employee_code']),
      }));
  }
  return query(
    "SELECT s.id,s.employee_id,s.separation_type,s.reason,s.last_working_date,s.status,s.notes,s.completed_at,s.created_at,e.full_name,e.employee_code FROM separation_cases s JOIN employees e ON e.id=s.employee_id ORDER BY FIELD(s.status,'OPEN','IN_PROGRESS','COMPLETED','CANCELLED'),s.last_working_date ASC,s.id",
  );
}

/**
 * Opens a separation case, unless `authorize` refuses or the employee already has one open. Both
 * are checked under a lock on the employee, so two requests at once cannot open two cases.
 */
export async function createSeparation(
  s: {
    id: string;
    employeeId: string;
    type: string;
    reason: string | null;
    lastDate: string;
    notes: string | null;
    actorId: string;
  },
  authorize: Authorize,
) {
  const alreadyOpen = () =>
    Object.assign(new Error('This employee already has an open separation case.'), {
      status: 409,
    });
  if (fs()) {
    const db = firestore();
    await db.runTransaction(async (tx) => {
      const lock = lockRef(`employee-separation__${s.employeeId}`);
      await tx.get(lock);
      const person = await tx.get(db.collection('employees').doc(s.employeeId));
      await authorize(
        person.exists ? { ...(person.data() as any), id: person.id } : undefined,
        () => countSuperAdminsFirestore(tx),
      );
      const open = await tx.get(
        db
          .collection('separation_cases')
          .where('employee_id', '==', s.employeeId)
          .where('status', 'in', OPEN_CASES)
          .limit(1),
      );
      if (!open.empty) throw alreadyOpen();
      const now = utcNow();
      tx.create(db.collection('separation_cases').doc(s.id), {
        id: s.id,
        employee_id: s.employeeId,
        separation_type: s.type,
        reason: s.reason,
        last_working_date: s.lastDate,
        status: 'OPEN',
        notes: s.notes,
        created_by: s.actorId,
        completed_at: null,
        created_at: now,
        updated_at: now,
      });
      tx.set(lock, { touched_at: now });
    });
    return;
  }
  await transaction(async (connection) => {
    const [people] = await connection.execute('SELECT * FROM employees WHERE id=:id FOR UPDATE', {
      id: s.employeeId,
    });
    await authorize(people[0], () => lockSuperAdminsMysql(connection));
    const [open] = await connection.execute(
      "SELECT id FROM separation_cases WHERE employee_id=:employee AND status IN ('OPEN','IN_PROGRESS') LIMIT 1",
      { employee: s.employeeId },
    );
    if (open[0]) throw alreadyOpen();
    await connection.execute(
      'INSERT INTO separation_cases (id,employee_id,separation_type,reason,last_working_date,notes,created_by) VALUES (:id,:employeeId,:type,:reason,:lastDate,:notes,:actorId)',
      s,
    );
  });
}

export type SeparationCase = {
  id: string;
  employee_id: string;
  status: string;
  separation_type: string | null;
  reason: string | null;
  last_working_date: string;
};

/**
 * Moves a separation case to a new status. Completing it also deactivates the employee, ends their
 * sessions and records the exit in their employment history, all or nothing. Returns the status it
 * had before, or null if there is no such case. Null notes keep the current ones.
 */
export async function updateSeparation(
  id: string,
  change: { status: string; notes: string | null; actorId: string },
  rules: {
    assertTransition: (current: SeparationCase) => void;
    authorizeExit: Authorize;
    exitNote: (current: SeparationCase) => string;
  },
): Promise<string | null> {
  const completing = change.status === 'COMPLETED';
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const ref = db.collection('separation_cases').doc(String(id));
      const snap = await tx.get(ref);
      if (!snap.exists) return null;
      const current = { ...(snap.data() as any), id: snap.id };
      rules.assertTransition(current);
      let person: any = null;
      if (completing) {
        const found = await tx.get(db.collection('employees').doc(current.employee_id));
        person = found.exists ? { ...(found.data() as any), id: found.id } : undefined;
        await rules.authorizeExit(person, () => countSuperAdminsFirestore(tx));
      }
      const now = utcNow();
      tx.update(
        ref,
        stamped('separation_cases', {
          status: change.status,
          completed_at: completing ? current.completed_at || now : null,
          ...(change.notes === null ? {} : { notes: change.notes }),
        }),
      );
      if (completing && person.status !== 'INACTIVE')
        tx.update(
          db.collection('employees').doc(person.id),
          stamped('employees', {
            status: 'INACTIVE',
            session_version: Number(person.session_version || 0) + 1,
          }),
        );
      if (completing && current.status !== 'COMPLETED') {
        const historyId = crypto.randomUUID();
        tx.create(db.collection('employment_history').doc(historyId), {
          id: historyId,
          employee_id: person.id,
          event_type: 'STATUS_CHANGED',
          effective_date: String(current.last_working_date).slice(0, 10),
          title: person.position ?? person.title ?? null,
          department: person.department ?? null,
          branch: person.branch ?? null,
          notes: rules.exitNote(current),
          created_by: change.actorId,
          created_at: now,
        });
      }
      return current.status;
    });
  }
  const result = await transaction(async (connection) => {
    const [rows] = await connection.execute(
      "SELECT id,employee_id,status,separation_type,reason,DATE_FORMAT(last_working_date,'%Y-%m-%d') AS last_working_date FROM separation_cases WHERE id=? LIMIT 1 FOR UPDATE",
      [id],
    );
    const current = rows[0];
    if (!current) return null;
    rules.assertTransition(current);
    if (completing) {
      const [people] = await connection.execute('SELECT * FROM employees WHERE id=? FOR UPDATE', [
        current.employee_id,
      ]);
      await rules.authorizeExit(people[0], () => lockSuperAdminsMysql(connection));
    }
    await connection.execute(
      "UPDATE separation_cases SET status=?,notes=COALESCE(?,notes),completed_at=CASE WHEN ?='COMPLETED' THEN COALESCE(completed_at,UTC_TIMESTAMP()) ELSE NULL END WHERE id=?",
      [change.status, change.notes, change.status, id],
    );
    if (completing) {
      await connection.execute(
        "UPDATE employees SET status='INACTIVE',session_version=session_version+1 WHERE id=? AND status<>'INACTIVE'",
        [current.employee_id],
      );
      // Keep the exit in the person's employment history, so their record still shows when they left.
      if (current.status !== 'COMPLETED')
        await connection.execute(
          `INSERT INTO employment_history (id,employee_id,event_type,effective_date,title,department,branch,notes,created_by)
            SELECT ?,id,'STATUS_CHANGED',?,COALESCE(position,title),department,branch,?,? FROM employees WHERE id=?`,
          [
            crypto.randomUUID(),
            current.last_working_date,
            rules.exitNote(current),
            change.actorId,
            current.employee_id,
          ],
        );
    }
    return current.status;
  });
  return result;
}

// ---------------------------------------------------------------- security and readiness

/** Account totals, and the most frequent audited actions of the last seven days. */
export async function getSecuritySummary() {
  if (fs()) {
    const people = firestore().collection('employees');
    const [total, active, inactive, activeAdmins, logs] = await Promise.all([
      countOf(people),
      countOf(people.where('status', '==', 'ACTIVE')),
      countOf(people.where('status', '==', 'INACTIVE')),
      countOf(people.where('role', '==', 'ADMIN').where('status', '==', 'ACTIVE')),
      firestore()
        .collection('audit_logs')
        .where('created_at', '>=', utcNow(-7 * 86400000))
        .select('action', 'created_at')
        .get(),
    ]);
    const actions = new Map<string, { action: string; total: number; last_at: string }>();
    for (const d of logs.docs) {
      const action = d.get('action');
      const at = d.get('created_at');
      const entry = actions.get(action) || { action, total: 0, last_at: at };
      entry.total += 1;
      if (at > entry.last_at) entry.last_at = at;
      actions.set(action, entry);
    }
    return {
      total,
      active,
      inactive,
      activeAdmins,
      recentActions: [...actions.values()]
        .sort((a, b) => b.total - a.total || a.action.localeCompare(b.action))
        .slice(0, 12),
    };
  }
  const [people, recent] = await Promise.all([
    query(
      "SELECT COUNT(*) total,SUM(status='ACTIVE') active,SUM(status='INACTIVE') inactive,SUM(role='ADMIN' AND status='ACTIVE') admins FROM employees",
    ),
    query(
      'SELECT action,COUNT(*) total,MAX(created_at) last_at FROM audit_logs WHERE created_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 7 DAY) GROUP BY action ORDER BY total DESC,action LIMIT 12',
    ),
  ]);
  return {
    total: Number(people[0]?.total || 0),
    active: Number(people[0]?.active || 0),
    inactive: Number(people[0]?.inactive || 0),
    activeAdmins: Number(people[0]?.admins || 0),
    recentActions: recent.map((r: any) => ({ ...r, total: Number(r.total) })),
  };
}

/** Fails if the database cannot be reached, or, given a table, if that table cannot be read. */
export async function probe(
  table?: 'employees' | 'audit_logs' | 'employee_documents' | 'company_policies' | 'company_assets',
) {
  if (fs()) {
    if (table) await firestore().collection(table).limit(1).select().get();
    else await pingFirestore();
    return;
  }
  await query(table ? `SELECT 1 FROM ${table} LIMIT 1` : 'SELECT 1');
}
