// Database operations for learning claims, birthday passes and confidential grievances, all served by
// routes/enterprise.mts. The rules (budget, dates, who may review) stay in the route.
import crypto from 'node:crypto';
import { query, transaction } from '../db.mts';
import { assertNotOwnRequest } from '../people.mts';
import { dataBackend, firestore, lockRef, stamped, uniqueGuard, utcNow } from './firestore.mts';
import { byId, docs, newestFirst } from './admin-store.mts';

const fs = () => dataBackend === 'firestore';
const pick = (row: any, fields: string[]) =>
  Object.fromEntries(fields.map((f) => [f, row[f] ?? null])) as any;

// ---------------------------------------------------------------- learning claims

const CLAIM_FIELDS = [
  'id',
  'fiscal_year',
  'title',
  'provider',
  'amount_inr',
  'invoice_attachment_id',
  'notes',
  'status',
  'rejection_reason',
  'reviewed_at',
  'created_at',
];

/** An employee's claims for a year, newest first. */
export async function listOwnClaims(employeeId: string, year: number) {
  if (fs()) {
    const claims = docs(
      await firestore()
        .collection('learning_allowances')
        .where('employee_id', '==', employeeId)
        .where('fiscal_year', '==', year)
        .get(),
    ).sort(newestFirst('created_at'));
    const files = await byId(
      'attachments',
      claims.map((c) => c.invoice_attachment_id),
    );
    return claims.map((c) => ({
      ...pick(c, CLAIM_FIELDS),
      attachment_name: files.get(c.invoice_attachment_id)?.original_filename ?? null,
    }));
  }
  return query(
    `SELECT l.id,l.fiscal_year,l.title,l.provider,l.amount_inr,l.invoice_attachment_id,l.notes,l.status,
      l.rejection_reason,l.reviewed_at,l.created_at,a.original_filename AS attachment_name
     FROM learning_allowances l
     LEFT JOIN attachments a ON a.id=l.invoice_attachment_id
     WHERE l.employee_id=:employee AND l.fiscal_year=:year
     ORDER BY l.created_at DESC,l.id DESC`,
    { employee: employeeId, year },
  );
}

/**
 * Submits a claim. `check` receives the year's approved and pending total and throws if the claim
 * does not fit; it runs under a lock, so claims sent at once cannot together exceed the budget.
 */
export async function createClaim(
  c: {
    id: string;
    employeeId: string;
    year: number;
    title: string;
    provider: string;
    amount: number;
    attachmentId: string | null;
    notes: string | null;
  },
  check: (committed: number) => void,
) {
  const committed = (rows: any[]) =>
    rows
      .filter((r) => r.status === 'APPROVED' || r.status === 'PENDING')
      .reduce((sum, r) => sum + Number(r.amount_inr || 0), 0);
  if (fs()) {
    const db = firestore();
    await db.runTransaction(async (tx) => {
      const lock = lockRef(`employee-learning__${c.employeeId}`);
      await tx.get(lock);
      const existing = await tx.get(
        db
          .collection('learning_allowances')
          .where('employee_id', '==', c.employeeId)
          .where('fiscal_year', '==', c.year),
      );
      check(committed(docs(existing)));
      const now = utcNow();
      tx.create(db.collection('learning_allowances').doc(c.id), {
        id: c.id,
        employee_id: c.employeeId,
        fiscal_year: c.year,
        title: c.title,
        provider: c.provider,
        amount_inr: c.amount.toFixed(2),
        invoice_attachment_id: c.attachmentId,
        notes: c.notes,
        status: 'PENDING',
        reviewed_by: null,
        reviewed_at: null,
        rejection_reason: null,
        created_at: now,
        updated_at: now,
      });
      tx.set(lock, { touched_at: now });
    });
    return;
  }
  await transaction(async (connection) => {
    // The employee row, not the claims: with no claims yet there would be nothing to lock.
    await connection.execute('SELECT id FROM employees WHERE id=:id FOR UPDATE', {
      id: c.employeeId,
    });
    const [existing] = await connection.execute(
      `SELECT status, amount_inr FROM learning_allowances WHERE employee_id=:employee AND fiscal_year=:year FOR UPDATE`,
      { employee: c.employeeId, year: c.year },
    );
    check(committed(existing));
    await connection.execute(
      `INSERT INTO learning_allowances (id, employee_id, fiscal_year, title, provider, amount_inr, invoice_attachment_id, notes, status)
       VALUES (:id, :employeeId, :year, :title, :provider, :amount, :attachmentId, :notes, 'PENDING')`,
      c,
    );
  });
}

/** The newest 100 claims, optionally of one status, with who made each. */
export async function listClaims(status: string | null) {
  if (fs()) {
    let q: FirebaseFirestore.Query = firestore().collection('learning_allowances');
    if (status) q = q.where('status', '==', status);
    const claims = docs(await q.orderBy('created_at', 'desc').limit(100).get());
    const [people, files] = await Promise.all([
      byId(
        'employees',
        claims.map((c) => c.employee_id),
      ),
      byId(
        'attachments',
        claims.map((c) => c.invoice_attachment_id),
      ),
    ]);
    return claims
      .filter((c) => people.has(c.employee_id))
      .map((c) => ({
        ...pick(c, CLAIM_FIELDS),
        employee_id: c.employee_id,
        ...pick(people.get(c.employee_id), ['full_name', 'employee_code', 'email', 'department']),
        attachment_name: files.get(c.invoice_attachment_id)?.original_filename ?? null,
      }));
  }
  return query(
    `SELECT l.id, l.fiscal_year, l.title, l.provider, l.amount_inr, l.invoice_attachment_id, l.notes,
      l.status, l.rejection_reason, l.reviewed_at, l.created_at,
      e.id AS employee_id, e.full_name, e.employee_code, e.email, e.department,
      a.original_filename AS attachment_name
     FROM learning_allowances l
     JOIN employees e ON e.id=l.employee_id
     LEFT JOIN attachments a ON a.id=l.invoice_attachment_id
     WHERE (:status IS NULL OR l.status=:status)
     ORDER BY l.created_at DESC, l.id DESC LIMIT 100`,
    { status },
  );
}

/**
 * Records a decision on a pending claim. Returns the claim as it was, and whether this call decided
 * it: of two reviewers acting at once, only one gets `decided: true`. Null if there is no such claim.
 */
export async function reviewClaim(
  id: string,
  review: { status: string; actorId: string; reason: string | null },
): Promise<{
  claim: { employee_id: string; title: string; amount_inr: string };
  decided: boolean;
} | null> {
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const ref = db.collection('learning_allowances').doc(String(id));
      const claim: any = (await tx.get(ref)).data();
      if (!claim) return null;
      assertNotOwnRequest(claim.employee_id, review.actorId);
      if (claim.status !== 'PENDING') return { claim, decided: false };
      tx.update(
        ref,
        stamped('learning_allowances', {
          status: review.status,
          reviewed_by: review.actorId,
          reviewed_at: utcNow(),
          rejection_reason: review.reason,
        }),
      );
      return { claim, decided: true };
    });
  }
  const [claim] = await query(
    'SELECT id, employee_id, title, amount_inr, status FROM learning_allowances WHERE id=:id LIMIT 1',
    { id },
  );
  if (!claim) return null;
  assertNotOwnRequest(claim.employee_id, review.actorId);
  // Guard the write itself so two concurrent reviewers cannot both record a decision
  // (which previously emitted both an approval and a rejection email for one claim).
  const update = await query(
    `UPDATE learning_allowances SET status=:status, reviewed_by=:actorId, reviewed_at=UTC_TIMESTAMP(), rejection_reason=:reason WHERE id=:id AND status='PENDING'`,
    { id, ...review },
  );
  return { claim, decided: update.affectedRows === 1 };
}

// ---------------------------------------------------------------- birthday passes

export async function getDateOfBirth(employeeId: string): Promise<string | null> {
  if (fs())
    return (
      (await firestore().collection('employees').doc(employeeId).get()).get('date_of_birth') ?? null
    );
  const [e] = await query('SELECT date_of_birth FROM employees WHERE id=:id LIMIT 1', {
    id: employeeId,
  });
  return e?.date_of_birth ?? null;
}

type Pass = { id: string; pass_date: string; status: string; claimed_at: string | null };

/**
 * The employee's pass for a date, created if there is none, and claimed if `claim` is set. There is
 * one per person per date; claiming again keeps the first claim's time.
 */
export async function ensureBirthdayPass(
  employeeId: string,
  date: string,
  { claim = false } = {},
): Promise<Pass> {
  const id = crypto.randomUUID();
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const passes = db.collection('birthday_passes');
      const guard = uniqueGuard('uq_birthday_pass', { employee_id: employeeId, pass_date: date })!;
      const existing = await tx.get(guard);
      if (existing.exists) {
        const ref = passes.doc(existing.get('id'));
        const pass: any = (await tx.get(ref)).data();
        if (claim) {
          const change = { status: 'CLAIMED', claimed_at: pass.claimed_at || utcNow() };
          tx.update(ref, change);
          Object.assign(pass, change);
        }
        return pick(pass, ['id', 'pass_date', 'status', 'claimed_at']);
      }
      const now = utcNow();
      const pass = {
        id,
        pass_date: date,
        status: claim ? 'CLAIMED' : 'AVAILABLE',
        claimed_at: claim ? now : null,
      };
      tx.create(guard, { table: 'birthday_passes', id });
      tx.create(passes.doc(id), { ...pass, employee_id: employeeId, created_at: now });
      return pass;
    });
  }
  const find = async () =>
    (
      await query(
        'SELECT id, pass_date, status, claimed_at FROM birthday_passes WHERE employee_id=:employee AND pass_date=:date LIMIT 1',
        { employee: employeeId, date },
      )
    )[0];
  if (claim)
    await query(
      `INSERT INTO birthday_passes (id, employee_id, pass_date, status, claimed_at)
     VALUES (:id, :employee, :date, 'CLAIMED', UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE status='CLAIMED', claimed_at=COALESCE(claimed_at, UTC_TIMESTAMP())`,
      { id, employee: employeeId, date },
    );
  else {
    const existing = await find();
    if (existing) return existing;
    await query(
      "INSERT IGNORE INTO birthday_passes (id, employee_id, pass_date, status) VALUES (:id, :employee, :date, 'AVAILABLE')",
      { id, employee: employeeId, date },
    );
  }
  return find();
}

// ---------------------------------------------------------------- grievances

export async function insertGrievance(g: {
  id: string;
  reference: string;
  category: string;
  subject: string;
  description: string;
  anonymous: boolean;
  /** Null for an anonymous report: nothing stored may identify who sent it. */
  reporter: { id: string; name: string; email: string } | null;
  icc: boolean;
}) {
  if (fs()) {
    const db = firestore();
    await db.runTransaction(async (tx) => {
      const now = utcNow();
      tx.create(
        uniqueGuard('confidential_grievances_reference_code', { reference_code: g.reference })!,
        { table: 'confidential_grievances', id: g.id },
      );
      tx.create(db.collection('confidential_grievances').doc(g.id), {
        id: g.id,
        reference_code: g.reference,
        category: g.category,
        subject: g.subject,
        description: g.description,
        is_anonymous: g.anonymous ? 1 : 0,
        reporter_employee_id: g.reporter?.id ?? null,
        reporter_name: g.reporter?.name ?? null,
        reporter_email: g.reporter?.email ?? null,
        status: 'OPEN',
        assigned_to_icc: g.icc ? 1 : 0,
        resolution_notes: null,
        resolved_at: null,
        created_at: now,
        updated_at: now,
      });
    });
    return;
  }
  await query(
    `INSERT INTO confidential_grievances
     (id, reference_code, category, subject, description, is_anonymous, reporter_employee_id, reporter_name, reporter_email, status, assigned_to_icc)
     VALUES (:id, :ref, :cat, :subj, :desc, :anon, :reporterId, :name, :email, 'OPEN', :icc)`,
    {
      id: g.id,
      ref: g.reference,
      cat: g.category,
      subj: g.subject,
      desc: g.description,
      anon: g.anonymous ? 1 : 0,
      reporterId: g.reporter?.id ?? null,
      name: g.reporter?.name ?? null,
      email: g.reporter?.email ?? null,
      icc: g.icc ? 1 : 0,
    },
  );
}

/** What someone holding the reference code may see: progress, never the reporter or description. */
export async function trackGrievance(code: string) {
  if (fs()) {
    const snap = await firestore()
      .collection('confidential_grievances')
      .where('reference_code', '==', code)
      .limit(1)
      .get();
    return snap.empty
      ? null
      : pick(snap.docs[0].data(), [
          'reference_code',
          'category',
          'subject',
          'status',
          'assigned_to_icc',
          'resolution_notes',
          'resolved_at',
          'created_at',
        ]);
  }
  const [row] = await query(
    `SELECT reference_code, category, subject, status, assigned_to_icc, resolution_notes, resolved_at, created_at
     FROM confidential_grievances WHERE reference_code=:code LIMIT 1`,
    { code },
  );
  return row || null;
}

export async function listGrievances() {
  if (fs()) {
    const rows = docs(
      await firestore()
        .collection('confidential_grievances')
        .orderBy('created_at', 'desc')
        .limit(100)
        .get(),
    );
    return rows.map((g) => ({
      ...pick(g, [
        'id',
        'reference_code',
        'category',
        'subject',
        'description',
        'is_anonymous',
        'status',
        'assigned_to_icc',
        'resolution_notes',
        'resolved_at',
        'created_at',
        'updated_at',
      ]),
      reporter_name: g.is_anonymous ? null : (g.reporter_name ?? null),
      reporter_email: g.is_anonymous ? null : (g.reporter_email ?? null),
    }));
  }
  return query(
    `SELECT id, reference_code, category, subject, description, is_anonymous,
      CASE WHEN is_anonymous THEN NULL ELSE reporter_name END AS reporter_name,
      CASE WHEN is_anonymous THEN NULL ELSE reporter_email END AS reporter_email,
      status, assigned_to_icc, resolution_notes, resolved_at, created_at, updated_at
     FROM confidential_grievances
     ORDER BY created_at DESC, id DESC LIMIT 100`,
  );
}

/** Updates a grievance; null leaves a field as it is. Returns false if there is no such grievance. */
export async function updateGrievance(
  id: string,
  change: { status: string | null; icc: boolean | null; notes: string | null; resolved: boolean },
): Promise<boolean> {
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const ref = db.collection('confidential_grievances').doc(String(id));
      const current = (await tx.get(ref)).data();
      if (!current) return false;
      tx.update(
        ref,
        stamped('confidential_grievances', {
          ...(change.status === null ? {} : { status: change.status }),
          ...(change.icc === null ? {} : { assigned_to_icc: change.icc ? 1 : 0 }),
          ...(change.notes === null ? {} : { resolution_notes: change.notes }),
          ...(change.resolved ? { resolved_at: current.resolved_at || utcNow() } : {}),
        }),
      );
      return true;
    });
  }
  const [existing] = await query('SELECT id FROM confidential_grievances WHERE id=:id LIMIT 1', {
    id,
  });
  if (!existing) return false;
  await query(
    `UPDATE confidential_grievances
     SET status=COALESCE(:status, status),
         assigned_to_icc=COALESCE(:icc, assigned_to_icc),
         resolution_notes=COALESCE(:notes, resolution_notes),
         resolved_at=CASE WHEN :isResolved THEN COALESCE(resolved_at, UTC_TIMESTAMP()) ELSE resolved_at END
     WHERE id=:id`,
    {
      id,
      status: change.status,
      icc: change.icc === null ? null : change.icc ? 1 : 0,
      notes: change.notes,
      isResolved: change.resolved ? 1 : 0,
    },
  );
  return true;
}
