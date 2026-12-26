// Database operations behind routes/workplace.mts: private attachments, the employee's WFH
// requests, and the holiday calendar. Each has a MySQL and a Firestore implementation; see
// auth-store.mts for the pattern.
import { query, transaction } from '../db.mts';
import { dataBackend, firestore, utcNow, uniqueGuard, lockRef } from './firestore.mts';
import { assertMonthOpen } from './month-store.mts';

const fs = () => dataBackend === 'firestore';
const conflict = (message: string) => Object.assign(new Error(message), { status: 409 });

// ---------------------------------------------------------------- settings and holidays

export async function getSetting(key: string): Promise<string | null> {
  if (fs()) {
    const snap = await firestore().collection('system_settings').doc(key).get();
    return snap.exists ? ((snap.data() as any).setting_value ?? null) : null;
  }
  const rows = await query(`SELECT setting_value FROM system_settings WHERE setting_key=:key`, {
    key,
  });
  return rows[0]?.setting_value ?? null;
}

export async function isFixedHoliday(date: string): Promise<boolean> {
  if (fs()) {
    const snap = await firestore().collection('company_holidays').doc(date).get();
    return snap.exists && (snap.data() as any).holiday_kind === 'FIXED';
  }
  const rows = await query(
    `SELECT 1 FROM company_holidays WHERE holiday_date=:date AND holiday_kind='FIXED'`,
    { date },
  );
  return Boolean(rows[0]);
}

export async function listHolidaysForYear(year: number) {
  if (fs()) {
    const snap = await firestore()
      .collection('company_holidays')
      .where('holiday_date', '>=', `${year}-01-01`)
      .where('holiday_date', '<=', `${year}-12-31`)
      .get();
    return snap.docs.map((d) => {
      const h: any = d.data();
      return { date: String(h.holiday_date).slice(0, 10), name: h.name, kind: h.holiday_kind };
    });
  }
  return query(
    `SELECT DATE_FORMAT(holiday_date,'%Y-%m-%d') AS date, name, holiday_kind AS kind FROM company_holidays WHERE YEAR(holiday_date)=:year`,
    { year },
  );
}

/** Deletes a holiday; returns false when there was none on that date. */
export async function deleteHoliday(date: string): Promise<boolean> {
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const ref = db.collection('company_holidays').doc(date);
      if (!(await tx.get(ref)).exists) return false;
      await assertMonthOpen({ tx }, date);
      tx.delete(ref);
      return true;
    });
  }
  return transaction(async (connection) => {
    await assertMonthOpen({ connection }, date);
    const [result]: any = await connection.execute(
      'DELETE FROM company_holidays WHERE holiday_date = :date',
      { date },
    );
    return Boolean(result.affectedRows);
  });
}

/** Adds a holiday, or renames/re-kinds an existing one on the same date (keeping its created_at). */
export async function upsertHoliday(h: {
  date: string;
  name: string;
  kind: string;
  actor: string;
}) {
  if (fs()) {
    const db = firestore();
    await db.runTransaction(async (tx) => {
      const ref = db.collection('company_holidays').doc(h.date);
      const fields = { name: h.name, holiday_kind: h.kind, created_by: h.actor };
      await assertMonthOpen({ tx }, h.date);
      if ((await tx.get(ref)).exists) tx.update(ref, fields);
      else tx.set(ref, { holiday_date: h.date, ...fields, created_at: utcNow() });
    });
    return;
  }
  await transaction(async (connection) => {
    await assertMonthOpen({ connection }, h.date);
    await connection.execute(
      `INSERT INTO company_holidays (holiday_date, name, holiday_kind, created_by) VALUES (:date, :name, :kind, :actor)
      ON DUPLICATE KEY UPDATE name=VALUES(name), holiday_kind=VALUES(holiday_kind), created_by=VALUES(created_by)`,
      { date: h.date, name: h.name, kind: h.kind, actor: h.actor },
    );
  });
}

// ---------------------------------------------------------------- attachments

export async function insertAttachment(a: {
  id: string;
  owner: string;
  name: string;
  key: string;
  type: string;
  size: number;
}) {
  if (fs()) {
    await firestore().collection('attachments').doc(a.id).set({
      id: a.id,
      uploaded_by: a.owner,
      original_filename: a.name,
      object_key: a.key,
      content_type: a.type,
      size_bytes: a.size,
      created_at: utcNow(),
    });
    return;
  }
  await query(
    `INSERT INTO attachments (id, uploaded_by, original_filename, object_key, content_type, size_bytes)
    VALUES (:id, :owner, :name, :key, :type, :size)`,
    a,
  );
}

/** The attachment, plus whether it is attached to one of this employee's own leave requests. */
export async function getAttachmentForViewer(id: string, employeeId: string) {
  if (fs()) {
    const db = firestore();
    const snap = await db.collection('attachments').doc(String(id)).get();
    if (!snap.exists) return null;
    const used = await db
      .collection('leave_requests')
      .where('attachment_id', '==', snap.id)
      .where('employee_id', '==', employeeId)
      .limit(1)
      .get();
    return { ...(snap.data() as any), id: snap.id, attached_to_user: used.empty ? 0 : 1 };
  }
  const rows = await query(
    `SELECT a.*, EXISTS(SELECT 1 FROM leave_requests l WHERE l.attachment_id=a.id AND l.employee_id=:employee) AS attached_to_user
    FROM attachments a WHERE a.id=:id`,
    { employee: employeeId, id },
  );
  return rows[0] || null;
}

// ---------------------------------------------------------------- WFH

const ACTIVE = ['PENDING', 'APPROVED'];

/** The employee's 100 most recent WFH requests by date. Needs (employee_id, request_date desc). */
export async function listWfhRequests(employeeId: string) {
  if (fs()) {
    const snap = await firestore()
      .collection('wfh_requests')
      .where('employee_id', '==', employeeId)
      .orderBy('request_date', 'desc')
      .limit(100)
      .get();
    return snap.docs.map((d) => {
      const w: any = d.data();
      return {
        id: d.id,
        request_date: String(w.request_date).slice(0, 10),
        request_kind: w.request_kind,
        reason: w.reason,
        status: w.status,
        reviewer_note: w.reviewer_note ?? null,
        created_at: w.created_at,
      };
    });
  }
  return query(
    `SELECT id, DATE_FORMAT(request_date,'%Y-%m-%d') AS request_date, request_kind, reason, status, reviewer_note, created_at FROM wfh_requests WHERE employee_id=:employee ORDER BY request_date DESC, id DESC LIMIT 100`,
    { employee: employeeId },
  );
}

export async function hasApprovedWfh(employeeId: string, date: string): Promise<boolean> {
  if (fs()) {
    const snap = await firestore()
      .collection('wfh_requests')
      .where('employee_id', '==', employeeId)
      .where('request_date', '==', date)
      .where('status', '==', 'APPROVED')
      .limit(1)
      .get();
    return !snap.empty;
  }
  const rows = await query(
    `SELECT id FROM wfh_requests WHERE employee_id=:employee AND request_date=:date AND status='APPROVED' LIMIT 1`,
    { employee: employeeId, date },
  );
  return Boolean(rows[0]);
}

/**
 * Creates a WFH request after every conflict check and the monthly cap, atomically. All of one
 * employee's request submissions serialise on the same lock (MySQL: the employee row; Firestore:
 * a lock document), so two simultaneous submissions cannot both pass the cap or the
 * duplicate-day check. The unique guard on (employee_id, active_request_date) is the backstop.
 */
export async function createWfhRequest(r: {
  id: string;
  employeeId: string;
  date: string;
  kind: string;
  reason: string;
  cap: number;
  monthStart: string;
  monthEnd: string;
}) {
  const fail = {
    duplicate: () => conflict('A pending or approved WFH request already exists for this date.'),
    leave: () =>
      conflict(
        'A pending or approved leave request already covers this date. Resolve it before requesting WFH.',
      ),
    flex: () =>
      conflict(
        'A pending or approved flex-start request already exists for this date. Resolve it before requesting WFH.',
      ),
    correction: () =>
      conflict(
        'A pending attendance correction exists for this date. Resolve it before requesting WFH.',
      ),
    attendance: () =>
      conflict(
        'Attendance has already been recorded for this date. Contact HR if the record needs correction.',
      ),
    cap: () =>
      Object.assign(
        new Error(
          `You have reached the usual limit of ${r.cap} WFH day(s) for this month. Ask a manager to approve an exception.`,
        ),
        { status: 400 },
      ),
  };

  if (fs()) {
    const db = firestore();
    const mine = (collection: string) =>
      db.collection(collection).where('employee_id', '==', r.employeeId);
    await db.runTransaction(async (tx) => {
      const lock = lockRef(`employee-requests__${r.employeeId}`);
      await tx.get(lock);
      if (
        !(
          await tx.get(
            mine('wfh_requests')
              .where('request_date', '==', r.date)
              .where('status', 'in', ACTIVE)
              .limit(1),
          )
        ).empty
      )
        throw fail.duplicate();
      // Two range conditions cannot share one Firestore query: range on start_date here, and
      // end_date and half_day are checked in code.
      const leave = await tx.get(
        mine('leave_requests').where('status', 'in', ACTIVE).where('start_date', '<=', r.date),
      );
      if (
        leave.docs.some((d) => {
          const l: any = d.data();
          return (l.half_day ?? null) === null && String(l.end_date) >= r.date;
        })
      )
        throw fail.leave();
      if (
        !(
          await tx.get(
            mine('flex_start_requests')
              .where('request_date', '==', r.date)
              .where('status', 'in', ACTIVE)
              .limit(1),
          )
        ).empty
      )
        throw fail.flex();
      if (
        !(
          await tx.get(
            mine('attendance_correction_requests')
              .where('attendance_date', '==', r.date)
              .where('status', '==', 'PENDING')
              .limit(1),
          )
        ).empty
      )
        throw fail.correction();
      if (
        !(await tx.get(mine('attendance_records').where('attendance_date', '==', r.date).limit(1)))
          .empty
      )
        throw fail.attendance();
      const month = await tx.get(
        mine('wfh_requests')
          .where('status', 'in', ACTIVE)
          .where('request_date', '>=', r.monthStart)
          .where('request_date', '<=', r.monthEnd),
      );
      if (month.size >= r.cap) throw fail.cap();

      const row = {
        id: r.id,
        employee_id: r.employeeId,
        request_date: r.date,
        request_kind: r.kind,
        reason: r.reason,
        status: 'PENDING',
        reviewed_by: null,
        reviewer_note: null,
        reviewed_at: null,
        created_at: utcNow(),
        active_request_date: r.date,
      };
      tx.create(uniqueGuard('uq_wfh_active_employee_day', row)!, {
        table: 'wfh_requests',
        id: r.id,
      });
      tx.set(db.collection('wfh_requests').doc(r.id), row);
      tx.set(lock, { touched_at: utcNow() });
    });
    return;
  }

  await transaction(async (connection) => {
    await connection.execute('SELECT id FROM employees WHERE id=:employee FOR UPDATE', {
      employee: r.employeeId,
    });
    const one = async (sql: string, params: any) => {
      const [rows]: any = await connection.execute(sql, params);
      return rows[0];
    };
    const e = { employee: r.employeeId, date: r.date };
    if (
      await one(
        `SELECT id FROM wfh_requests WHERE employee_id=:employee AND request_date=:date AND status IN ('PENDING','APPROVED') LIMIT 1 FOR UPDATE`,
        e,
      )
    )
      throw fail.duplicate();
    if (
      await one(
        `SELECT id FROM leave_requests WHERE employee_id=:employee AND status IN ('PENDING','APPROVED') AND half_day IS NULL AND start_date<=:date AND end_date>=:date LIMIT 1`,
        e,
      )
    )
      throw fail.leave();
    if (
      await one(
        `SELECT id FROM flex_start_requests WHERE employee_id=:employee AND request_date=:date AND status IN ('PENDING','APPROVED') LIMIT 1`,
        e,
      )
    )
      throw fail.flex();
    if (
      await one(
        `SELECT id FROM attendance_correction_requests WHERE employee_id=:employee AND attendance_date=:date AND status='PENDING' LIMIT 1`,
        e,
      )
    )
      throw fail.correction();
    if (
      await one(
        `SELECT id FROM attendance_records WHERE employee_id=:employee AND attendance_date=:date LIMIT 1`,
        e,
      )
    )
      throw fail.attendance();
    const count = await one(
      `SELECT COUNT(*) AS count FROM wfh_requests WHERE employee_id=:employee AND request_date BETWEEN :start AND :end AND status IN ('APPROVED','PENDING')`,
      { employee: r.employeeId, start: r.monthStart, end: r.monthEnd },
    );
    if (Number(count.count) >= r.cap) throw fail.cap();
    await connection.execute(
      `INSERT INTO wfh_requests (id, employee_id, request_date, request_kind, reason) VALUES (:id, :employee, :date, :kind, :reason)`,
      { id: r.id, employee: r.employeeId, date: r.date, kind: r.kind, reason: r.reason },
    );
  });
}

/**
 * Cancels the employee's own pending or approved WFH request for today or later, unless attendance
 * has already been recorded for that day. Releases the active-day guard so the day can be
 * requested again.
 */
export async function cancelWfhRequest(id: string, employeeId: string, today: string) {
  const notCancellable = () => conflict('Only pending or approved WFH requests can be cancelled.');
  const past = () =>
    conflict(
      'Past WFH records cannot be cancelled. Contact HR if a historical record needs correction.',
    );
  const inUse = () =>
    conflict(
      'Attendance is already recorded for this date. Contact HR instead of cancelling an in-use WFH approval.',
    );

  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const lock = lockRef(`employee-requests__${employeeId}`);
      await tx.get(lock);
      const ref = db.collection('wfh_requests').doc(String(id));
      const snap = await tx.get(ref);
      const w: any = snap.data();
      if (!snap.exists || w.employee_id !== employeeId || !ACTIVE.includes(String(w.status)))
        throw notCancellable();
      const requestDate = String(w.request_date).slice(0, 10);
      if (requestDate < today) throw past();
      const attendance = await tx.get(
        db
          .collection('attendance_records')
          .where('employee_id', '==', employeeId)
          .where('attendance_date', '==', requestDate)
          .limit(1),
      );
      if (!attendance.empty) throw inUse();
      const guard = uniqueGuard('uq_wfh_active_employee_day', w);
      if (guard) tx.delete(guard);
      tx.update(ref, { status: 'CANCELLED', active_request_date: null });
      tx.set(lock, { touched_at: utcNow() });
      return { id: snap.id, date: requestDate, previousStatus: String(w.status) };
    });
  }

  return transaction(async (connection) => {
    await connection.execute('SELECT id FROM employees WHERE id=:employee FOR UPDATE', {
      employee: employeeId,
    });
    const [rows]: any = await connection.execute(
      `SELECT id,DATE_FORMAT(request_date,'%Y-%m-%d') AS request_date,status FROM wfh_requests WHERE id=:id AND employee_id=:employee FOR UPDATE`,
      { id, employee: employeeId },
    );
    if (!rows[0] || !ACTIVE.includes(String(rows[0].status))) throw notCancellable();
    const requestDate = String(rows[0].request_date).slice(0, 10);
    if (requestDate < today) throw past();
    const [attendance]: any = await connection.execute(
      'SELECT id FROM attendance_records WHERE employee_id=:employee AND attendance_date=:date LIMIT 1',
      { employee: employeeId, date: requestDate },
    );
    if (attendance[0]) throw inUse();
    const [updated]: any = await connection.execute(
      `UPDATE wfh_requests SET status='CANCELLED' WHERE id=:id AND employee_id=:employee AND status IN ('PENDING','APPROVED')`,
      { id, employee: employeeId },
    );
    if (!updated.affectedRows)
      throw conflict('The WFH request changed before cancellation. Refresh and try again.');
    return { id: String(rows[0].id), date: requestDate, previousStatus: String(rows[0].status) };
  });
}
