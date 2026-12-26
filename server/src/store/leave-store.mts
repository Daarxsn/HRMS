// Database operations behind routes/leave.mts. The leave policy itself (pools, accrual,
// carry-forward, the ceiling) stays in policy.mts and the route; this module only loads and writes
// data, on MySQL or Firestore.
//
// Balance checks must run inside the same transaction as the insert they guard, so two requests
// cannot both spend the same balance. Functions that take a `ctx` read through that transaction:
// a MySQL connection, or a Firestore transaction.
import type { Transaction } from 'firebase-admin/firestore';
import { query, transaction } from '../db.mts';
import { dataBackend, firestore, utcNow, lockRef } from './firestore.mts';
import { assertMonthOpen } from './month-store.mts';
import { byId } from './admin-store.mts';
import { isStaffMember, staffSql } from '../people.mts';

const fs = () => dataBackend === 'firestore';
export type Ctx = { connection?: any; tx?: Transaction } | null;

const ACTIVE = ['PENDING', 'APPROVED'];
const conflict = (message: string) => Object.assign(new Error(message), { status: 409 });
// MySQL returns DECIMAL(5,2) as a string such as "2.00", and the API passes it straight through.
// Firestore stores the same string, so responses are identical on either backend.
const decimal2 = (n: number) => Number(n).toFixed(2);

async function rows(ctx: Ctx, sql: string, values: any = {}): Promise<any[]> {
  return ctx?.connection ? (await ctx.connection.execute(sql, values))[0] : query(sql, values);
}
async function fsDocs(ctx: Ctx, q: FirebaseFirestore.Query) {
  return (ctx?.tx ? await ctx.tx.get(q) : await q.get()).docs.map((d) => ({
    id: d.id,
    ...(d.data() as any),
  }));
}
async function fsDoc(ctx: Ctx, ref: FirebaseFirestore.DocumentReference) {
  const snap = ctx?.tx ? await ctx.tx.get(ref) : await ref.get();
  return snap.exists ? { id: snap.id, ...(snap.data() as any) } : null;
}
const myLeave = (employee: string) =>
  firestore().collection('leave_requests').where('employee_id', '==', employee);

// ---------------------------------------------------------------- balance inputs

const LEAVE_SETTING_KEYS = [
  'leave_casual_sl_entitlement',
  'leave_earned_entitlement',
  'leave_floating_entitlement',
  'leave_el_carry_from_year',
  'leave_el_max_carry_forward',
];

export async function getLeaveSettings(ctx: Ctx = null): Promise<Record<string, number>> {
  let list: any[];
  if (fs()) {
    const db = firestore();
    list = (
      await Promise.all(
        LEAVE_SETTING_KEYS.map((k) => fsDoc(ctx, db.collection('system_settings').doc(k))),
      )
    ).filter(Boolean);
  } else {
    list = await rows(
      ctx,
      `SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN ('leave_casual_sl_entitlement','leave_earned_entitlement','leave_floating_entitlement','leave_el_carry_from_year','leave_el_max_carry_forward')`,
    );
  }
  return Object.fromEntries(list.map((r) => [r.setting_key, Number(r.setting_value)]));
}

/**
 * Everything the balance calculation needs for one employee: this year's usage by type and status,
 * casual and sick totals since joining, Earned Leave and encashment totals since the carry-forward
 * start, and the employee's own fields.
 * Firestore has no SUM ... GROUP BY, so totals are summed here from the employee's own documents
 * (a few dozen per person), which also needs no extra indexes.
 */
export async function getBalanceData(
  employee: string,
  year: number,
  carryFromDate: string,
  ctx: Ctx = null,
) {
  if (fs()) {
    const db = firestore();
    const [leaves, encashments, user, separations] = await Promise.all([
      fsDocs(ctx, myLeave(employee)),
      fsDocs(ctx, db.collection('leave_encashments').where('employee_id', '==', employee)),
      fsDoc(ctx, db.collection('employees').doc(employee)),
      fsDocs(ctx, db.collection('separation_cases').where('employee_id', '==', employee)),
    ]);
    const group = (list: any[], key: (r: any) => string) => {
      const totals = new Map<string, number>();
      for (const r of list) totals.set(key(r), (totals.get(key(r)) || 0) + Number(r.days || 0));
      return totals;
    };
    const yearTotals = group(
      leaves.filter((l) => String(l.start_date).slice(0, 4) === String(year)),
      (l) => `${l.leave_type}\u0000${l.status}`,
    );
    const earnedTotals = group(
      leaves.filter(
        (l) =>
          l.leave_type === 'EARNED' &&
          ACTIVE.includes(l.status) &&
          String(l.start_date) >= carryFromDate,
      ),
      (l) => l.status,
    );
    const joined = String(user?.joined_on || '').slice(0, 10);
    const casualTotals = group(
      leaves.filter(
        (l) =>
          ['CASUAL', 'SICK'].includes(l.leave_type) &&
          ACTIVE.includes(l.status) &&
          String(l.start_date) >= joined,
      ),
      (l) => l.status,
    );
    const encashTotals = group(
      encashments.filter(
        (e) => ACTIVE.includes(e.status) && String(e.created_at).slice(0, 10) >= carryFromDate,
      ),
      (e) => e.status,
    );
    const lastWorking = separations
      .filter((s) => ['OPEN', 'IN_PROGRESS', 'COMPLETED'].includes(s.status) && s.last_working_date)
      .map((s) => String(s.last_working_date).slice(0, 10))
      .sort()
      .pop();
    return {
      requests: [...yearTotals].map(([k, days]) => {
        const [leave_type, status] = k.split('\u0000');
        return { leave_type, status, days };
      }),
      earnedRows: [...earnedTotals].map(([status, days]) => ({ status, days })),
      casualRows: [...casualTotals].map(([status, days]) => ({ status, days })),
      encashmentRows: [...encashTotals].map(([status, days]) => ({ status, days })),
      user: user
        ? {
            joined_on: user.joined_on ?? null,
            probation_end_date: user.probation_end_date ?? null,
            status: user.status,
            role: user.role,
            user_type: user.user_type,
            works_as: user.works_as ?? null,
            el_opening_balance: user.el_opening_balance ?? 0,
            last_working_date: lastWorking ?? null,
          }
        : null,
    };
  }
  const [requests, earnedRows, casualRows, encashmentRows, userRows] = await Promise.all([
    rows(
      ctx,
      `SELECT leave_type, status, SUM(days) AS days FROM leave_requests WHERE employee_id=:employee AND YEAR(start_date)=:year GROUP BY leave_type, status`,
      { employee, year },
    ),
    rows(
      ctx,
      `SELECT status, SUM(days) AS days FROM leave_requests WHERE employee_id=:employee AND leave_type='EARNED' AND status IN ('APPROVED','PENDING') AND start_date>=:carryFrom GROUP BY status`,
      { employee, carryFrom: carryFromDate },
    ),
    rows(
      ctx,
      `SELECT r.status, SUM(r.days) AS days FROM leave_requests r JOIN employees e ON e.id=r.employee_id WHERE r.employee_id=:employee AND r.leave_type IN ('CASUAL','SICK') AND r.status IN ('APPROVED','PENDING') AND (e.joined_on IS NULL OR r.start_date>=e.joined_on) GROUP BY r.status`,
      { employee },
    ),
    rows(
      ctx,
      `SELECT status, SUM(days) AS days FROM leave_encashments WHERE employee_id=:employee AND status IN ('APPROVED','PENDING') AND created_at>=:carryFrom GROUP BY status`,
      { employee, carryFrom: carryFromDate },
    ),
    rows(
      ctx,
      `SELECT joined_on, probation_end_date, status, role, user_type, works_as, el_opening_balance,
      (SELECT DATE_FORMAT(MAX(s.last_working_date),'%Y-%m-%d') FROM separation_cases s WHERE s.employee_id=employees.id AND s.status IN ('OPEN','IN_PROGRESS','COMPLETED')) AS last_working_date
      FROM employees WHERE id=:employee`,
      { employee },
    ),
  ]);
  return { requests, earnedRows, casualRows, encashmentRows, user: userRows[0] || null };
}

/** Learning Time Off already used or requested in the same calendar quarter as `start`. */
export async function learningQuarterUsed(employee: string, start: string, ctx: Ctx) {
  if (fs()) {
    const quarter = (d: string) =>
      `${d.slice(0, 4)}Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3)}`;
    const leaves = await fsDocs(ctx, myLeave(employee).where('leave_type', '==', 'LEARNING'));
    return leaves
      .filter((l) => ACTIVE.includes(l.status) && quarter(String(l.start_date)) === quarter(start))
      .reduce((sum, l) => sum + Number(l.days || 0), 0);
  }
  const [row] = await rows(
    ctx,
    `SELECT COALESCE(SUM(days), 0) AS used_days FROM leave_requests
     WHERE employee_id = :employee AND leave_type = 'LEARNING' AND status IN ('PENDING', 'APPROVED')
       AND YEAR(start_date) = YEAR(:start) AND QUARTER(start_date) = QUARTER(:start)`,
    { employee, start },
  );
  return Number(row?.used_days || 0);
}

// ---------------------------------------------------------------- leave requests

/** The employee's 100 most recent leave requests, with the attachment's file name and who covers. */
export async function listLeaveRequests(employee: string) {
  if (fs()) {
    const db = firestore();
    const docs = await fsDocs(null, myLeave(employee).orderBy('created_at', 'desc').limit(100));
    const ids = [...new Set(docs.map((d) => d.attachment_id).filter(Boolean))];
    const names = new Map<string, string>();
    if (ids.length)
      for (const s of await db.getAll(...ids.map((id) => db.collection('attachments').doc(id))))
        if (s.exists) names.set(s.id, (s.data() as any).original_filename);
    const covers = await byId(
      'employees',
      docs.map((d) => d.cover_id),
    );
    return docs.map((r) => ({
      id: r.id,
      leave_type: r.leave_type,
      start_date: r.start_date,
      end_date: r.end_date,
      days: r.days,
      half_day: r.half_day ?? null,
      reason: r.reason,
      status: r.status,
      reviewer_note: r.reviewer_note ?? null,
      created_at: r.created_at,
      attachment_name: r.attachment_id ? (names.get(r.attachment_id) ?? null) : null,
      cover_name: covers.get(r.cover_id)?.full_name ?? null,
      handover_note: r.handover_note ?? null,
    }));
  }
  return query(
    `SELECT r.id, r.leave_type, r.start_date, r.end_date, r.days, r.half_day, r.reason, r.status, r.reviewer_note, r.created_at,
      a.original_filename AS attachment_name, c.full_name AS cover_name, r.handover_note
    FROM leave_requests r LEFT JOIN attachments a ON a.id=r.attachment_id LEFT JOIN employees c ON c.id=r.cover_id
    WHERE r.employee_id=:employee ORDER BY r.created_at DESC, r.id DESC LIMIT 100`,
    { employee },
  );
}

/** The people someone can name to cover for them: every active colleague who is staff. */
export async function listCoverOptions(
  employee: string,
): Promise<{ id: string; full_name: string }[]> {
  if (fs()) {
    const list = await fsDocs(
      null,
      firestore().collection('employees').where('status', '==', 'ACTIVE'),
    );
    return list
      .filter((e) => e.id !== employee && isStaffMember(e))
      .map((e) => ({ id: e.id, full_name: e.full_name }))
      .sort((a, b) => a.full_name.localeCompare(b.full_name) || a.id.localeCompare(b.id));
  }
  return query(
    `SELECT id,full_name FROM employees WHERE status='ACTIVE' AND id<>:employee AND ${staffSql()} ORDER BY full_name,id`,
    { employee },
  );
}

/**
 * Approved leave that `employee` covers, today or later. Only who is away, the dates and the note:
 * the leave type and reason are private and must never be added here.
 */
export async function listCovering(employee: string, today: string) {
  if (fs()) {
    const mine = (
      await fsDocs(
        null,
        firestore()
          .collection('leave_requests')
          .where('cover_id', '==', employee)
          .where('status', '==', 'APPROVED'),
      )
    ).filter((l) => String(l.end_date) >= today);
    const people = await byId(
      'employees',
      mine.map((l) => l.employee_id),
    );
    return mine
      .filter((l) => people.has(l.employee_id))
      .map((l) => ({
        full_name: people.get(l.employee_id).full_name,
        start_date: l.start_date,
        end_date: l.end_date,
        half_day: l.half_day ?? null,
        note: l.handover_note ?? null,
      }))
      .sort(
        (a, b) =>
          a.start_date.localeCompare(b.start_date) || a.full_name.localeCompare(b.full_name),
      );
  }
  return query(
    `SELECT e.full_name, r.start_date, r.end_date, r.half_day, r.handover_note AS note
    FROM leave_requests r JOIN employees e ON e.id=r.employee_id
    WHERE r.cover_id=:employee AND r.status='APPROVED' AND r.end_date>=:today
    ORDER BY r.start_date, e.full_name`,
    { employee, today },
  );
}

/** What the leave planner has to work around: leave, WFH and flex-start days from `from` onwards. */
export async function getPlannerBookings(employee: string, from: string) {
  const day = (value: unknown) => String(value).slice(0, 10);
  let leaves: any[], others: any[];
  if (fs()) {
    const mine = (collection: string) =>
      fsDocs(
        null,
        firestore()
          .collection(collection)
          .where('employee_id', '==', employee)
          .where('status', 'in', ACTIVE),
      );
    const [leave, wfh, flex] = await Promise.all([
      mine('leave_requests'),
      mine('wfh_requests'),
      mine('flex_start_requests'),
    ]);
    leaves = leave.filter((l) => day(l.end_date) >= from);
    others = [...wfh, ...flex].filter((r) => day(r.request_date) >= from);
  } else
    [leaves, others] = await Promise.all([
      query(
        `SELECT leave_type,start_date,end_date,half_day FROM leave_requests WHERE employee_id=:employee AND status IN ('PENDING','APPROVED') AND end_date>=:from`,
        { employee, from },
      ),
      query(
        `SELECT request_date FROM wfh_requests WHERE employee_id=:employee AND status IN ('PENDING','APPROVED') AND request_date>=:from
        UNION SELECT request_date FROM flex_start_requests WHERE employee_id=:employee AND status IN ('PENDING','APPROVED') AND request_date>=:from`,
        { employee, from },
      ),
    ]);
  return {
    leaves: leaves.map((l) => ({
      type: String(l.leave_type),
      start: day(l.start_date),
      end: day(l.end_date),
      halfDay: Boolean(l.half_day),
    })),
    otherDays: others.map((r) => day(r.request_date)),
  };
}

export async function getFixedHolidaysBetween(from: string, to: string): Promise<string[]> {
  if (fs()) {
    const snap = await firestore()
      .collection('company_holidays')
      .where('holiday_date', '>=', from)
      .where('holiday_date', '<=', to)
      .get();
    return snap.docs
      .map((d) => d.data() as any)
      .filter((h) => h.holiday_kind === 'FIXED')
      .map((h) => String(h.holiday_date).slice(0, 10));
  }
  const list = await query(
    `SELECT DATE_FORMAT(holiday_date,'%Y-%m-%d') AS date FROM company_holidays WHERE holiday_kind='FIXED' AND holiday_date BETWEEN :from AND :to`,
    { from, to },
  );
  return list.map((r: any) => r.date);
}

export async function isOwnAttachment(id: string, employee: string): Promise<boolean> {
  if (fs()) {
    const a = await fsDoc(null, firestore().collection('attachments').doc(id));
    return Boolean(a && a.uploaded_by === employee);
  }
  const list = await query('SELECT id FROM attachments WHERE id=:id AND uploaded_by=:employee', {
    id,
    employee,
  });
  return Boolean(list[0]);
}

/**
 * Creates a leave request: conflict checks, then the caller's balance check (`check`, which reads
 * through the same transaction), then the insert. Serialises on the employee's request lock, shared
 * with WFH and encashment, exactly as MySQL serialises on the employee row.
 */
export async function createLeaveRequest(
  r: {
    id: string;
    employee: string;
    type: string;
    start: string;
    end: string;
    days: number;
    halfDay: string | null;
    reason: string;
    attachment: string | null;
    cover: string | null;
    handoverNote: string | null;
  },
  check: (ctx: Ctx) => Promise<void>,
) {
  const fail = {
    overlap: () =>
      conflict('You already have a pending or approved leave request during those dates.'),
    wfh: () =>
      conflict(
        'A pending or approved WFH request already exists during those dates. Cancel or resolve it before requesting leave.',
      ),
    flex: () =>
      conflict(
        'A pending or approved flex-start request exists during those dates. Resolve it before requesting leave.',
      ),
    correction: () =>
      conflict(
        'A pending attendance correction exists during those dates. Resolve it before requesting leave.',
      ),
    attendance: () =>
      conflict(
        'Attendance has already been recorded during those dates. Submit an attendance correction or contact HR instead.',
      ),
  };

  if (fs()) {
    const db = firestore();
    const mine = (c: string) => db.collection(c).where('employee_id', '==', r.employee);
    await db.runTransaction(async (tx) => {
      const ctx = { tx };
      const lock = lockRef(`employee-requests__${r.employee}`);
      await tx.get(lock);
      await assertMonthOpen({ tx }, r.start, r.end);
      const active = await fsDocs(ctx, myLeave(r.employee).where('status', 'in', ACTIVE));
      if (active.some((l) => String(l.start_date) <= r.end && String(l.end_date) >= r.start))
        throw fail.overlap();
      // A half-day leave coexists with attendance, WFH, flex-start and correction records for the
      // same day (check-in is allowed on a half-day leave), so those guards are skipped.
      if (!r.halfDay) {
        const between = (q: FirebaseFirestore.Query, field: string) =>
          fsDocs(ctx, q.where(field, '>=', r.start).where(field, '<=', r.end).limit(1));
        if (
          (await between(mine('wfh_requests').where('status', 'in', ACTIVE), 'request_date')).length
        )
          throw fail.wfh();
        if (
          (await between(mine('flex_start_requests').where('status', 'in', ACTIVE), 'request_date'))
            .length
        )
          throw fail.flex();
        if (
          (
            await between(
              mine('attendance_correction_requests').where('status', '==', 'PENDING'),
              'attendance_date',
            )
          ).length
        )
          throw fail.correction();
        if ((await between(mine('attendance_records'), 'attendance_date')).length)
          throw fail.attendance();
      }
      await check(ctx);
      tx.set(db.collection('leave_requests').doc(r.id), {
        id: r.id,
        employee_id: r.employee,
        leave_type: r.type,
        start_date: r.start,
        end_date: r.end,
        days: decimal2(r.days),
        reason: r.reason,
        attachment_id: r.attachment,
        status: 'PENDING',
        reviewed_by: null,
        reviewer_note: null,
        reviewed_at: null,
        created_at: utcNow(),
        half_day: r.halfDay,
        cover_id: r.cover,
        handover_note: r.handoverNote,
      });
      tx.set(lock, { touched_at: utcNow() });
    });
    return;
  }

  await transaction(async (connection) => {
    const ctx = { connection };
    await connection.execute('SELECT id FROM employees WHERE id=:employee FOR UPDATE', {
      employee: r.employee,
    });
    await assertMonthOpen(ctx, r.start, r.end);
    const any = async (sql: string) =>
      (await rows(ctx, sql, { employee: r.employee, start: r.start, end: r.end }))[0];
    if (
      await any(
        `SELECT id FROM leave_requests WHERE employee_id=:employee AND status IN ('PENDING','APPROVED') AND start_date<=:end AND end_date>=:start LIMIT 1`,
      )
    )
      throw fail.overlap();
    if (!r.halfDay) {
      if (
        await any(
          `SELECT id FROM wfh_requests WHERE employee_id=:employee AND status IN ('PENDING','APPROVED') AND request_date BETWEEN :start AND :end LIMIT 1`,
        )
      )
        throw fail.wfh();
      if (
        await any(
          `SELECT id FROM flex_start_requests WHERE employee_id=:employee AND status IN ('PENDING','APPROVED') AND request_date BETWEEN :start AND :end LIMIT 1`,
        )
      )
        throw fail.flex();
      if (
        await any(
          `SELECT id FROM attendance_correction_requests WHERE employee_id=:employee AND status='PENDING' AND attendance_date BETWEEN :start AND :end LIMIT 1`,
        )
      )
        throw fail.correction();
      if (
        await any(
          `SELECT id FROM attendance_records WHERE employee_id=:employee AND attendance_date BETWEEN :start AND :end LIMIT 1`,
        )
      )
        throw fail.attendance();
    }
    await check(ctx);
    await connection.execute(
      `INSERT INTO leave_requests (id, employee_id, leave_type, start_date, end_date, days, half_day, reason, attachment_id, cover_id, handover_note)
      VALUES (:id, :employee, :type, :start, :end, :days, :halfDay, :reason, :attachment, :cover, :handoverNote)`,
      r,
    );
  });
}

/** Withdraws the employee's own pending request. Returns false if it was not pending or not theirs. */
export async function withdrawLeaveRequest(id: string, employee: string): Promise<boolean> {
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const lock = lockRef(`employee-requests__${employee}`);
      await tx.get(lock);
      const ref = db.collection('leave_requests').doc(String(id));
      const l = await fsDoc({ tx }, ref);
      if (!l || l.employee_id !== employee || l.status !== 'PENDING') return false;
      tx.update(ref, { status: 'CANCELLED' });
      tx.set(lock, { touched_at: utcNow() });
      return true;
    });
  }
  return transaction(async (connection) => {
    await connection.execute('SELECT id FROM employees WHERE id=:employee FOR UPDATE', {
      employee,
    });
    const [result]: any = await connection.execute(
      `UPDATE leave_requests SET status='CANCELLED' WHERE id=:id AND employee_id=:employee AND status='PENDING'`,
      { id, employee },
    );
    return Boolean(result.affectedRows);
  });
}

// ---------------------------------------------------------------- encashment

export async function getJoinedOn(employee: string): Promise<string | null> {
  if (fs())
    return (
      (await fsDoc(null, firestore().collection('employees').doc(employee)))?.joined_on ?? null
    );
  const [emp] = await query('SELECT joined_on FROM employees WHERE id=:id LIMIT 1', {
    id: employee,
  });
  return emp?.joined_on ?? null;
}

export async function pendingEncashmentDays(employee: string): Promise<number> {
  if (fs()) {
    const list = await fsDocs(
      null,
      firestore()
        .collection('leave_encashments')
        .where('employee_id', '==', employee)
        .where('status', '==', 'PENDING'),
    );
    return list.reduce((sum, e) => sum + Number(e.days || 0), 0);
  }
  const [row] = await query(
    "SELECT COALESCE(SUM(days), 0) AS pending FROM leave_encashments WHERE employee_id=:employee AND status='PENDING'",
    { employee },
  );
  return Number(row?.pending || 0);
}

/** Creates an encashment request after the caller's balance check, inside the employee's request lock. */
export async function createEncashment(
  e: { id: string; employee: string; days: number; reason: string | null },
  check: (ctx: Ctx) => Promise<void>,
) {
  const alreadyWaiting = () =>
    Object.assign(new Error('You already have an encashment request waiting for a decision.'), {
      status: 409,
    });
  if (fs()) {
    const db = firestore();
    await db.runTransaction(async (tx) => {
      const lock = lockRef(`employee-requests__${e.employee}`);
      await tx.get(lock);
      const waiting = await tx.get(
        db
          .collection('leave_encashments')
          .where('employee_id', '==', e.employee)
          .where('status', '==', 'PENDING')
          .limit(1),
      );
      if (!waiting.empty) throw alreadyWaiting();
      await check({ tx });
      const now = utcNow();
      tx.set(db.collection('leave_encashments').doc(e.id), {
        id: e.id,
        employee_id: e.employee,
        days: decimal2(e.days),
        reason: e.reason,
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
    // Serialize against other leave/encashment requests for this employee.
    await connection.execute('SELECT id FROM employees WHERE id=:employee FOR UPDATE', {
      employee: e.employee,
    });
    const [waiting] = await connection.execute(
      "SELECT id FROM leave_encashments WHERE employee_id=:employee AND status='PENDING' LIMIT 1",
      { employee: e.employee },
    );
    if (waiting[0]) throw alreadyWaiting();
    await check({ connection });
    await connection.execute(
      `INSERT INTO leave_encashments (id, employee_id, days, reason, status)
       VALUES (:id, :employee, :days, :reason, 'PENDING')`,
      e,
    );
  });
}

const ENCASHMENT_FIELDS = [
  'id',
  'days',
  'reason',
  'status',
  'rejection_reason',
  'reviewed_at',
  'created_at',
];
const pickFields = (o: any, fields: string[]) =>
  Object.fromEntries(fields.map((f) => [f, o[f] ?? null]));

export async function listEncashments(employee: string) {
  if (fs()) {
    const list = await fsDocs(
      null,
      firestore()
        .collection('leave_encashments')
        .where('employee_id', '==', employee)
        .orderBy('created_at', 'desc'),
    );
    return list.map((e) => pickFields(e, ENCASHMENT_FIELDS));
  }
  return query(
    `SELECT id, days, reason, status, rejection_reason, reviewed_at, created_at
     FROM leave_encashments WHERE employee_id=:employee ORDER BY created_at DESC, id DESC`,
    { employee },
  );
}

/** The 100 most recent encashments across everyone, with each employee's name and department. */
export async function listAllEncashments() {
  if (fs()) {
    const db = firestore();
    const list = await fsDocs(
      null,
      db.collection('leave_encashments').orderBy('created_at', 'desc').limit(100),
    );
    const ids = [...new Set(list.map((e) => e.employee_id))];
    const people = new Map<string, any>();
    if (ids.length)
      for (const s of await db.getAll(...ids.map((id) => db.collection('employees').doc(id))))
        if (s.exists) people.set(s.id, s.data());
    // Inner join, as in MySQL: an encashment whose employee no longer exists is not listed.
    return list
      .filter((e) => people.has(e.employee_id))
      .map((e) => {
        const p = people.get(e.employee_id);
        return {
          ...pickFields(e, ENCASHMENT_FIELDS),
          employee_id: e.employee_id,
          full_name: p.full_name,
          employee_code: p.employee_code,
          email: p.email,
          department: p.department ?? null,
        };
      });
  }
  return query(
    `SELECT e.id, e.employee_id, e.days, e.reason, e.status, e.rejection_reason, e.reviewed_at, e.created_at,
      emp.full_name, emp.employee_code, emp.email, emp.department
     FROM leave_encashments e JOIN employees emp ON emp.id=e.employee_id
     ORDER BY e.created_at DESC, e.id DESC LIMIT 100`,
  );
}

export async function getEncashment(id: string) {
  if (fs()) {
    const e = await fsDoc(null, firestore().collection('leave_encashments').doc(String(id)));
    return e ? { id: e.id, employee_id: e.employee_id, days: e.days, status: e.status } : null;
  }
  const [e] = await query(
    'SELECT id, employee_id, days, status FROM leave_encashments WHERE id=:id LIMIT 1',
    { id },
  );
  return e || null;
}

/**
 * Records the review decision only if the encashment is still pending, so two reviewers acting at
 * once cannot both succeed. Returns false if someone else got there first.
 */
export async function reviewEncashment(
  id: string,
  status: string,
  admin: string,
  reason: string | null,
): Promise<boolean> {
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const ref = db.collection('leave_encashments').doc(String(id));
      const e = await fsDoc({ tx }, ref);
      if (!e || e.status !== 'PENDING') return false;
      const now = utcNow();
      tx.update(ref, {
        status,
        reviewed_by: admin,
        reviewed_at: now,
        rejection_reason: reason,
        updated_at: now,
      });
      return true;
    });
  }
  return transaction(async (connection) => {
    const [updated]: any = await connection.execute(
      `UPDATE leave_encashments
       SET status=:status, reviewed_by=:admin, reviewed_at=UTC_TIMESTAMP(), rejection_reason=:reason
       WHERE id=:id AND status='PENDING'`,
      { id, status, admin, reason },
    );
    return updated.affectedRows === 1;
  });
}
