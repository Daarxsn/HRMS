// Database operations behind routes/attendance.mts: check-in, check-out, history, corrections,
// flex-start requests and temporary exits. The attendance rules (geofence, office network, lateness,
// lunch deduction) stay in the route and policy.mts; this module only loads and writes data.
//
// Values are stored exactly as MySQL returns them, so later readers (reports, admin screens) see
// identical data on either backend: DECIMAL coordinates as strings with their scale, TIME as
// 'HH:MM:SS', DATETIME as 'YYYY-MM-DD HH:MM:SS' UTC, and TINYINT flags as 0/1.
import crypto from 'node:crypto';
import { query, transaction } from '../db.mts';
import { attendanceFrom, attendanceFromSql } from '../people.mts';
import { dataBackend, firestore, utcNow, parseUtc, toUtcDateTime, lockRef } from './firestore.mts';
import {
  attendanceBetween,
  countExit,
  createAttendance,
  updateAttendance,
} from './attendance-months.mts';
import { assertMonthOpen } from './month-store.mts';

const fs = () => dataBackend === 'firestore';
const ACTIVE = ['PENDING', 'APPROVED'];
const conflict = (message: string) => Object.assign(new Error(message), { status: 409 });
const dec = (value: unknown, scale: number) =>
  value === null || value === undefined || !Number.isFinite(Number(value))
    ? null
    : Number(value).toFixed(scale);
const time = (hhmm: string) => (hhmm.length === 5 ? `${hhmm}:00` : hhmm);

function docs(snap: FirebaseFirestore.QuerySnapshot) {
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
}
const mine = (collection: string, employee: string) =>
  firestore().collection(collection).where('employee_id', '==', employee);

/** An audit_logs row, written in the same transaction as the change it records. */
function auditDoc(e: { actorId: string; action: string; entityId: string; details: any; ip: any }) {
  const id = crypto.randomUUID();
  return {
    ref: firestore().collection('audit_logs').doc(id),
    data: {
      id,
      actor_id: e.actorId,
      action: e.action,
      entity_type: 'attendance',
      entity_id: e.entityId,
      details_json: JSON.stringify(e.details),
      ip_address: e.ip ?? null,
      created_at: utcNow(),
    },
  };
}

// ---------------------------------------------------------------- reads

export async function getAllSettings(): Promise<Record<string, string>> {
  if (fs()) {
    const snap = await firestore().collection('system_settings').get();
    return Object.fromEntries(snap.docs.map((d) => [d.id, (d.data() as any).setting_value]));
  }
  const rows = await query('SELECT setting_key, setting_value FROM system_settings');
  return Object.fromEntries(rows.map((row: any) => [row.setting_key, row.setting_value]));
}

/** Everything the attendance history screen needs for one employee and date range. */
export async function getHistoryData(employee: string, from: string, to: string) {
  if (fs()) {
    const db = firestore();
    const [records, leaves, wfh, holidays, person, exceptions] = await Promise.all([
      attendanceBetween(from, to, employee),
      mine('leave_requests', employee)
        .where('status', '==', 'APPROVED')
        .where('end_date', '>=', from)
        .get(),
      mine('wfh_requests', employee)
        .where('status', '==', 'APPROVED')
        .where('request_date', '>=', from)
        .where('request_date', '<=', to)
        .get(),
      db
        .collection('company_holidays')
        .where('holiday_date', '>=', from)
        .where('holiday_date', '<=', to)
        .get(),
      db.collection('employees').doc(employee).get(),
      mine('employee_schedule_exceptions', employee)
        .where('exception_date', '>=', from)
        .where('exception_date', '<=', to)
        .get(),
    ]);
    return {
      rows: records
        .sort(
          (a, b) =>
            String(b.attendance_date).localeCompare(String(a.attendance_date)) ||
            String(b.id).localeCompare(String(a.id)),
        )
        .map((r) => ({
          id: r.id,
          attendance_date: r.attendance_date,
          check_in_at: r.check_in_at ?? null,
          check_out_at: r.check_out_at ?? null,
          check_in_method: r.check_in_method ?? null,
          check_out_method: r.check_out_method ?? null,
          status: r.status,
          approved_start_time: r.approved_start_time ?? null,
          correction_pending: r.correction_pending ?? 0,
          late_review: r.late_review ?? null,
          late_reason: r.late_reason ?? null,
          late_review_note: r.late_review_note ?? null,
        })),
      // Half-days included: they label the day ON_LEAVE rather than ABSENT. See admin.mts.
      leaves: docs(leaves)
        .filter((l) => String(l.start_date) <= to)
        .map((l) => ({
          start_date: String(l.start_date).slice(0, 10),
          end_date: String(l.end_date).slice(0, 10),
        })),
      remoteDays: docs(wfh).map((w) => ({ request_date: String(w.request_date).slice(0, 10) })),
      holidays: docs(holidays)
        .filter((h) => h.holiday_kind === 'FIXED')
        .map((h) => ({ date: String(h.holiday_date).slice(0, 10) })),
      joinedOn: attendanceFrom(person.data()),
      scheduleExceptions: docs(exceptions).map((x) => ({
        exception_date: String(x.exception_date).slice(0, 10),
        approved_start_time: x.approved_start_time
          ? String(x.approved_start_time).slice(0, 5)
          : null,
      })),
    };
  }
  const [rows, leaves, remoteDays, holidays, person, scheduleExceptions] = await Promise.all([
    query(
      `SELECT id, attendance_date, check_in_at, check_out_at, check_in_method, check_out_method, status, approved_start_time, correction_pending, late_review, late_reason, late_review_note
      FROM attendance_records WHERE employee_id=:employee AND attendance_date BETWEEN :from AND :to ORDER BY attendance_date DESC, id DESC`,
      { employee, from, to },
    ),
    query(
      // Half-days included: they label the day ON_LEAVE rather than ABSENT. See admin.mts.
      `SELECT DATE_FORMAT(start_date,'%Y-%m-%d') AS start_date,DATE_FORMAT(end_date,'%Y-%m-%d') AS end_date FROM leave_requests WHERE employee_id=:employee AND status='APPROVED' AND start_date<=:to AND end_date>=:from`,
      { employee, from, to },
    ),
    query(
      `SELECT DATE_FORMAT(request_date,'%Y-%m-%d') AS request_date FROM wfh_requests WHERE employee_id=:employee AND status='APPROVED' AND request_date BETWEEN :from AND :to`,
      { employee, from, to },
    ),
    query(
      `SELECT DATE_FORMAT(holiday_date,'%Y-%m-%d') AS date FROM company_holidays WHERE holiday_kind='FIXED' AND holiday_date BETWEEN :from AND :to`,
      { from, to },
    ),
    query(`SELECT ${attendanceFromSql()} AS joined_on FROM employees WHERE id=:employee`, {
      employee,
    }),
    query(
      `SELECT DATE_FORMAT(exception_date,'%Y-%m-%d') AS exception_date,TIME_FORMAT(approved_start_time,'%H:%i') AS approved_start_time FROM employee_schedule_exceptions WHERE employee_id=:employee AND exception_date BETWEEN :from AND :to`,
      { employee, from, to },
    ),
  ]);
  return {
    rows,
    leaves,
    remoteDays,
    holidays,
    joinedOn: person[0]?.joined_on || null,
    scheduleExceptions,
  };
}

export async function getApprovedStart(employee: string, date: string): Promise<string | null> {
  if (fs()) {
    const snap = await mine('employee_schedule_exceptions', employee)
      .where('exception_date', '==', date)
      .limit(1)
      .get();
    return snap.empty ? null : ((snap.docs[0].data() as any).approved_start_time ?? null);
  }
  const rows = await query(
    `SELECT approved_start_time FROM employee_schedule_exceptions WHERE employee_id=:employee AND exception_date=:date LIMIT 1`,
    { employee, date },
  );
  return rows[0]?.approved_start_time || null;
}

/** The most recent shift with no check-out, on or before `today` (an overnight shift counts). */
export async function getLatestOpenShift(employee: string, today: string) {
  if (fs()) {
    const open = docs(
      await mine('attendance_records', employee).where('check_out_at', '==', null).get(),
    )
      .filter((r) => String(r.attendance_date) <= today)
      .sort(
        (a, b) =>
          String(b.attendance_date).localeCompare(String(a.attendance_date)) ||
          String(b.id).localeCompare(String(a.id)),
      );
    return open[0]
      ? {
          id: open[0].id,
          attendance_date: String(open[0].attendance_date).slice(0, 10),
          check_in_method: open[0].check_in_method,
        }
      : null;
  }
  const rows = await query(
    `SELECT id,DATE_FORMAT(attendance_date,'%Y-%m-%d') AS attendance_date,check_in_method FROM attendance_records WHERE employee_id=:employee AND attendance_date<=:today AND check_out_at IS NULL ORDER BY attendance_date DESC, id DESC LIMIT 1`,
    { employee, today },
  );
  return rows[0] || null;
}

// ---------------------------------------------------------------- check-in / check-out

const leaveCoversDayMessage =
  'You have a pending or approved leave request for today. Resolve it with HR before recording attendance.';

/**
 * Records today's check-in and its audit entry atomically. Serialises on the employee's request lock
 * (shared with leave and WFH, as MySQL shares the employee row), refuses a full-day leave on the date
 * and a second record for the day (also enforced by the one-record-per-day guard), and reports
 * earlier shifts left open, without changing them. `lateReview` asks HR to decide what the day counts
 * as, unless approved leave already covers the morning.
 */
export async function checkIn(c: {
  id: string;
  employee: string;
  date: string;
  method: string;
  lat: number | null;
  lon: number | null;
  accuracy: number | null;
  distance: number | null;
  status: string;
  approvedStart: string | null;
  lateReview: boolean;
  ip: any;
  auditDetails: (previousOpenShifts: Array<{ id: string; attendance_date: string }>) => any;
}) {
  const alreadyStarted = () => conflict('Today’s attendance is already started.');
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const lock = lockRef(`employee-requests__${c.employee}`);
      await tx.get(lock);
      const leaves = docs(
        await tx.get(mine('leave_requests', c.employee).where('status', 'in', ACTIVE)),
      );
      if (
        leaves.some(
          (l) =>
            (l.half_day ?? null) === null &&
            String(l.start_date) <= c.date &&
            String(l.end_date) >= c.date,
        )
      )
        throw conflict(leaveCoversDayMessage);
      if (
        !(
          await tx.get(
            mine('attendance_records', c.employee).where('attendance_date', '==', c.date).limit(1),
          )
        ).empty
      )
        throw alreadyStarted();
      const lateReview =
        c.lateReview &&
        !leaves.some(
          (l) =>
            l.half_day === 'FIRST' &&
            l.status === 'APPROVED' &&
            String(l.start_date) <= c.date &&
            String(l.end_date) >= c.date,
        );
      // Historical missing check-outs are HR exceptions, not a reason to refuse today's record.
      // They are reported, never modified.
      const previousOpenShifts = docs(
        await tx.get(mine('attendance_records', c.employee).where('check_out_at', '==', null)),
      )
        .filter((r) => String(r.attendance_date) < c.date)
        .sort(
          (a, b) =>
            String(b.attendance_date).localeCompare(String(a.attendance_date)) ||
            String(b.id).localeCompare(String(a.id)),
        )
        .map((r) => ({
          id: String(r.id),
          attendance_date: String(r.attendance_date).slice(0, 10),
        }));
      const now = utcNow();
      const row = {
        id: c.id,
        employee_id: c.employee,
        attendance_date: c.date,
        check_in_at: now,
        check_out_at: null,
        check_in_method: c.method,
        check_out_method: null,
        check_in_latitude: dec(c.lat, 7),
        check_in_longitude: dec(c.lon, 7),
        check_in_accuracy_m: dec(c.accuracy, 2),
        check_in_distance_m: dec(c.distance, 2),
        check_out_latitude: null,
        check_out_longitude: null,
        check_out_accuracy_m: null,
        status: c.status,
        approved_start_time: c.approvedStart,
        correction_pending: 0,
        late_review: lateReview ? 'PENDING' : null,
        late_reason: null,
        late_review_note: null,
        late_reviewed_by: null,
        late_reviewed_at: null,
        created_at: now,
        updated_at: now,
      };
      createAttendance(tx, row);
      const audit = auditDoc({
        actorId: c.employee,
        action: 'ATTENDANCE_CHECK_IN',
        entityId: c.id,
        details: c.auditDetails(previousOpenShifts),
        ip: c.ip,
      });
      tx.set(audit.ref, audit.data);
      tx.set(lock, { touched_at: now });
      return { previousOpenShifts, lateReview };
    });
  }
  let previousOpenShifts: Array<{ id: string; attendance_date: string }> = [];
  let lateReview = false;
  await transaction(async (connection) => {
    // Serialize check-in against leave/WFH request creation and approval.
    await connection.execute('SELECT id FROM employees WHERE id=:employee FOR UPDATE', {
      employee: c.employee,
    });
    const [leaveConflict] = await connection.execute(
      `SELECT id FROM leave_requests WHERE employee_id=:employee AND status IN ('PENDING','APPROVED') AND half_day IS NULL AND start_date<=:date AND end_date>=:date LIMIT 1 FOR UPDATE`,
      { employee: c.employee, date: c.date },
    );
    if (leaveConflict[0]) throw conflict(leaveCoversDayMessage);
    const [existing] = await connection.execute(
      'SELECT id FROM attendance_records WHERE employee_id=:employee AND attendance_date=:date FOR UPDATE',
      { employee: c.employee, date: c.date },
    );
    if (existing[0]) throw alreadyStarted();
    if (c.lateReview) {
      const [morning] = await connection.execute(
        `SELECT id FROM leave_requests WHERE employee_id=:employee AND status='APPROVED' AND half_day='FIRST' AND start_date<=:date AND end_date>=:date LIMIT 1`,
        { employee: c.employee, date: c.date },
      );
      lateReview = !morning[0];
    }
    const [previousOpen] = await connection.execute(
      "SELECT id, DATE_FORMAT(attendance_date,'%Y-%m-%d') AS attendance_date FROM attendance_records WHERE employee_id=:employee AND attendance_date<:date AND check_out_at IS NULL ORDER BY attendance_date DESC, id DESC FOR UPDATE",
      { employee: c.employee, date: c.date },
    );
    previousOpenShifts = previousOpen.map((row: any) => ({
      id: String(row.id),
      attendance_date: String(row.attendance_date).slice(0, 10),
    }));
    await connection.execute(
      `INSERT INTO attendance_records (id, employee_id, attendance_date, check_in_at, check_in_method, check_in_latitude, check_in_longitude, check_in_accuracy_m, check_in_distance_m, status, approved_start_time, late_review)
      VALUES (:id, :employee, :date, UTC_TIMESTAMP(), :method, :lat, :lon, :accuracy, :distance, :status, :approvedStart, :lateReview)`,
      {
        id: c.id,
        employee: c.employee,
        date: c.date,
        method: c.method,
        lat: c.lat,
        lon: c.lon,
        accuracy: c.accuracy,
        distance: c.distance,
        status: c.status,
        approvedStart: c.approvedStart,
        lateReview: lateReview ? 'PENDING' : null,
      },
    );
    // Keep the attendance row and audit event atomic so a post-commit audit error cannot make a
    // saved check-in look like a failed request.
    await connection.execute(
      `INSERT INTO audit_logs (id, actor_id, action, entity_type, entity_id, details_json, ip_address, created_at)
      VALUES (:logId, :actorId, 'ATTENDANCE_CHECK_IN', 'attendance', :attendanceId, :details, :ipAddress, UTC_TIMESTAMP())`,
      {
        logId: crypto.randomUUID(),
        actorId: c.employee,
        attendanceId: c.id,
        details: JSON.stringify(c.auditDetails(previousOpenShifts)),
        ipAddress: c.ip ?? null,
      },
    );
  });
  return { previousOpenShifts, lateReview };
}

/** Saves why someone was late, while HR has not decided yet. False if there is nothing to explain. */
export async function saveLateReason(employee: string, id: string, reason: string) {
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(db.collection('attendance_records').doc(id));
      const record: any = snap.data();
      if (record?.employee_id !== employee || record.late_review !== 'PENDING') return false;
      updateAttendance(tx, { ...record, id }, { late_reason: reason });
      return true;
    });
  }
  // Matched, not changed: sending the same reason again is not an error.
  return transaction(async (connection) => {
    const [found] = await connection.execute(
      `SELECT id FROM attendance_records WHERE id=:id AND employee_id=:employee AND late_review='PENDING' FOR UPDATE`,
      { id, employee },
    );
    if (!found[0]) return false;
    await connection.execute('UPDATE attendance_records SET late_reason=:reason WHERE id=:id', {
      id,
      reason,
    });
    return true;
  });
}

/**
 * Closes the most recent open shift, claims a birthday pass for today if one is available, and
 * writes the audit entry, atomically. `compute` turns elapsed minutes into the rest of the result
 * (lunch deduction and the short-shift flag stay in the route).
 */
export async function checkOut(c: {
  employee: string;
  today: string;
  method: string;
  lat: number | null;
  lon: number | null;
  accuracy: number | null;
  ip: any;
  compute: (shift: { id: string; date: string; checkInMethod: string; elapsedMinutes: number }) => {
    method: string;
    details: Record<string, unknown>;
    result: Record<string, unknown>;
  };
}) {
  const noShift = () =>
    conflict(
      'No open attendance shift was found. Check in first or contact HR if a previous shift needs correction.',
    );
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const lock = lockRef(`employee-requests__${c.employee}`);
      await tx.get(lock);
      const open = docs(
        await tx.get(mine('attendance_records', c.employee).where('check_out_at', '==', null)),
      )
        .filter((r) => String(r.attendance_date) <= c.today)
        .sort(
          (a, b) =>
            String(b.attendance_date).localeCompare(String(a.attendance_date)) ||
            String(b.id).localeCompare(String(a.id)),
        );
      if (!open[0]) throw noShift();
      const shift = open[0];
      await assertMonthOpen({ tx }, shift.attendance_date);
      const pass = docs(
        await tx.get(
          mine('birthday_passes', c.employee).where('pass_date', '==', c.today).limit(1),
        ),
      )[0];
      const stillOut = await tx.get(
        mine('temporary_exits', c.employee)
          .where('attendance_id', '==', shift.id)
          .where('returned_at', '==', null),
      );
      const elapsedMinutes = Math.max(
        0,
        Math.floor((Date.now() - parseUtc(shift.check_in_at)) / 60000),
      );
      const out = c.compute({
        id: shift.id,
        date: String(shift.attendance_date).slice(0, 10),
        checkInMethod: shift.check_in_method,
        elapsedMinutes,
      });
      const now = utcNow();
      if (pass && pass.status === 'AVAILABLE')
        tx.update(db.collection('birthday_passes').doc(pass.id), {
          status: 'CLAIMED',
          claimed_at: now,
        });
      // Going home ends any temporary exit that was never closed.
      for (const exit of stillOut.docs) tx.update(exit.ref, { returned_at: now });
      const gps = out.method === 'GPS';
      updateAttendance(tx, shift, {
        check_out_at: now,
        check_out_method: out.method,
        check_out_latitude: gps ? dec(c.lat, 7) : null,
        check_out_longitude: gps ? dec(c.lon, 7) : null,
        check_out_accuracy_m: gps ? dec(c.accuracy, 2) : null,
      });
      const audit = auditDoc({
        actorId: c.employee,
        action: 'ATTENDANCE_CHECK_OUT',
        entityId: shift.id,
        details: { ...out.details, birthday_pass_applied: Boolean(pass) },
        ip: c.ip,
      });
      tx.set(audit.ref, audit.data);
      tx.set(lock, { touched_at: now });
      return { ...out.result, birthdayPassApplied: Boolean(pass) };
    });
  }
  let result: any;
  await transaction(async (connection) => {
    await connection.execute('SELECT id FROM employees WHERE id=:employee FOR UPDATE', {
      employee: c.employee,
    });
    const [rows] = await connection.execute(
      `SELECT id,attendance_date,check_in_at,check_in_method,check_out_at,TIMESTAMPDIFF(MINUTE,check_in_at,UTC_TIMESTAMP()) AS elapsed_minutes FROM attendance_records WHERE employee_id=:employee AND attendance_date<=:today AND check_out_at IS NULL ORDER BY attendance_date DESC, id DESC LIMIT 1 FOR UPDATE`,
      { employee: c.employee, today: c.today },
    );
    if (!rows[0]) throw noShift();
    await assertMonthOpen({ connection }, rows[0].attendance_date);
    const out = c.compute({
      id: rows[0].id,
      date: String(rows[0].attendance_date).slice(0, 10),
      checkInMethod: rows[0].check_in_method,
      elapsedMinutes: Math.max(0, Number(rows[0].elapsed_minutes || 0)),
    });
    let birthdayPassApplied = false;
    try {
      const [bpass]: any = await connection.execute(
        `SELECT id, status FROM birthday_passes WHERE employee_id=:employee AND pass_date=:today LIMIT 1 FOR UPDATE`,
        { employee: c.employee, today: c.today },
      );
      birthdayPassApplied = Boolean(bpass?.[0]);
      if (bpass?.[0] && bpass[0].status === 'AVAILABLE')
        await connection.execute(
          `UPDATE birthday_passes SET status='CLAIMED', claimed_at=UTC_TIMESTAMP() WHERE id=:id`,
          { id: bpass[0].id },
        );
    } catch (bpassErr: any) {
      console.warn(
        'Birthday pass check skipped during check-out:',
        String(bpassErr?.message || bpassErr),
      );
    }
    const write = (method: string) => {
      const gps = method === 'GPS';
      return connection.execute(
        `UPDATE attendance_records SET check_out_at=UTC_TIMESTAMP(), check_out_method=:method, check_out_latitude=:lat, check_out_longitude=:lon, check_out_accuracy_m=:accuracy WHERE id=:id`,
        {
          id: rows[0].id,
          method,
          lat: gps ? c.lat : null,
          lon: gps ? c.lon : null,
          accuracy: gps ? c.accuracy : null,
        },
      );
    };
    try {
      await write(out.method);
    } catch (methodErr: any) {
      // Older schemas lack OFF_PREMISES in the method enum; fall back rather than lose the check-out.
      if (methodErr?.code === 'ER_WARN_DATA_TRUNCATED' || methodErr?.errno === 1265)
        await write(rows[0].check_in_method === 'WFH' ? 'WFH' : 'GPS');
      else throw methodErr;
    }
    // Going home ends any temporary exit that was never closed.
    await connection.execute(
      'UPDATE temporary_exits SET returned_at=UTC_TIMESTAMP() WHERE employee_id=:employee AND attendance_id=:attendance AND returned_at IS NULL',
      { employee: c.employee, attendance: rows[0].id },
    );
    await connection.execute(
      `INSERT INTO audit_logs (id,actor_id,action,entity_type,entity_id,details_json,ip_address,created_at)
      VALUES (:logId,:actorId,'ATTENDANCE_CHECK_OUT','attendance',:attendanceId,:details,:ipAddress,UTC_TIMESTAMP())`,
      {
        logId: crypto.randomUUID(),
        actorId: c.employee,
        attendanceId: rows[0].id,
        details: JSON.stringify({ ...out.details, birthday_pass_applied: birthdayPassApplied }),
        ipAddress: c.ip ?? null,
      },
    );
    result = { ...out.result, birthdayPassApplied };
  });
  return result;
}

// ---------------------------------------------------------------- corrections and flex starts

/**
 * Files an attendance correction for a date, unless one is already pending or leave covers the day,
 * and flags that day's record as having a correction pending.
 */
export async function createCorrection(c: {
  id: string;
  employee: string;
  date: string;
  checkIn?: string;
  checkOut?: string;
  reason: string;
}) {
  const pendingExists = () =>
    conflict('A pending attendance correction already exists for this date.');
  const noCheckIn = () =>
    Object.assign(
      new Error('There is no check-in recorded for this day. Add your check-in time as well.'),
      { status: 400 },
    );
  const leaveCovers = () =>
    conflict(
      'A pending or approved leave request covers this date. Resolve it before submitting an attendance correction.',
    );
  if (fs()) {
    const db = firestore();
    await db.runTransaction(async (tx) => {
      const lock = lockRef(`employee-requests__${c.employee}`);
      await tx.get(lock);
      await assertMonthOpen({ tx }, c.date);
      if (
        !(
          await tx.get(
            mine('attendance_correction_requests', c.employee)
              .where('attendance_date', '==', c.date)
              .where('status', '==', 'PENDING')
              .limit(1),
          )
        ).empty
      )
        throw pendingExists();
      const leaves = docs(
        await tx.get(mine('leave_requests', c.employee).where('status', 'in', ACTIVE)),
      );
      if (
        leaves.some(
          (l) =>
            (l.half_day ?? null) === null &&
            String(l.start_date) <= c.date &&
            String(l.end_date) >= c.date,
        )
      )
        throw leaveCovers();
      const record = docs(
        await tx.get(
          mine('attendance_records', c.employee).where('attendance_date', '==', c.date).limit(1),
        ),
      )[0];
      if (!c.checkIn && !record?.check_in_at) throw noCheckIn();
      const now = utcNow();
      tx.set(db.collection('attendance_correction_requests').doc(c.id), {
        id: c.id,
        employee_id: c.employee,
        attendance_id: record?.id ?? null,
        attendance_date: c.date,
        requested_check_in_at: toUtcDateTime(c.checkIn),
        requested_check_out_at: toUtcDateTime(c.checkOut),
        reason: c.reason,
        status: 'PENDING',
        reviewed_by: null,
        reviewer_note: null,
        reviewed_at: null,
        created_at: now,
      });
      if (record) updateAttendance(tx, record, { correction_pending: 1 });
      tx.set(lock, { touched_at: now });
    });
    return;
  }
  await transaction(async (connection) => {
    // Lock the employee row to serialize simultaneous correction submissions even when no
    // attendance row exists yet for the requested date.
    await connection.execute('SELECT id FROM employees WHERE id=:employee FOR UPDATE', {
      employee: c.employee,
    });
    await assertMonthOpen({ connection }, c.date);
    const [pending] = await connection.execute(
      `SELECT id FROM attendance_correction_requests WHERE employee_id=:employee AND attendance_date=:date AND status='PENDING' LIMIT 1 FOR UPDATE`,
      { employee: c.employee, date: c.date },
    );
    if (pending[0]) throw pendingExists();
    const [leaveConflict] = await connection.execute(
      `SELECT id FROM leave_requests WHERE employee_id=:employee AND status IN ('PENDING','APPROVED') AND half_day IS NULL AND start_date<=:date AND end_date>=:date LIMIT 1`,
      { employee: c.employee, date: c.date },
    );
    if (leaveConflict[0]) throw leaveCovers();
    const [locked] = await connection.execute(
      'SELECT id, check_in_at FROM attendance_records WHERE employee_id=:employee AND attendance_date=:date FOR UPDATE',
      { employee: c.employee, date: c.date },
    );
    if (!c.checkIn && !locked[0]?.check_in_at) throw noCheckIn();
    const attendanceId = locked[0]?.id || null;
    await connection.execute(
      `INSERT INTO attendance_correction_requests (id, employee_id, attendance_id, attendance_date, requested_check_in_at, requested_check_out_at, reason)
      VALUES (:id, :employee, :attendance, :date, :checkIn, :checkOut, :reason)`,
      {
        id: c.id,
        employee: c.employee,
        attendance: attendanceId,
        date: c.date,
        checkIn: c.checkIn ? new Date(c.checkIn) : null,
        checkOut: c.checkOut ? new Date(c.checkOut) : null,
        reason: c.reason,
      },
    );
    if (attendanceId)
      await connection.execute(
        'UPDATE attendance_records SET correction_pending=TRUE WHERE id=:id',
        {
          id: attendanceId,
        },
      );
  });
}

/** Files a flex-start request after the leave, WFH, attendance, correction and duplicate checks. */
export async function createFlexRequest(f: {
  id: string;
  employee: string;
  date: string;
  startTime: string;
  reason: string;
}) {
  const fail = {
    leave: () => conflict('A flex-start request cannot overlap pending or approved leave.'),
    wfh: () => conflict('A flex-start request cannot overlap pending or approved WFH.'),
    attendance: () =>
      conflict(
        'Attendance is already recorded for this date; a flex-start request cannot change it retroactively.',
      ),
    correction: () =>
      conflict(
        'A pending attendance correction already exists for this date. Resolve it before requesting a flex start.',
      ),
    duplicate: () =>
      conflict('You already have a pending or approved flex-start request for this date.'),
  };
  if (fs()) {
    const db = firestore();
    await db.runTransaction(async (tx) => {
      const lock = lockRef(`employee-requests__${f.employee}`);
      await tx.get(lock);
      const leaves = docs(
        await tx.get(mine('leave_requests', f.employee).where('status', 'in', ACTIVE)),
      );
      if (
        leaves.some(
          (l) =>
            (l.half_day ?? null) === null &&
            String(l.start_date) <= f.date &&
            String(l.end_date) >= f.date,
        )
      )
        throw fail.leave();
      const onDate = (c: string, field: string) => mine(c, f.employee).where(field, '==', f.date);
      if (
        !(
          await tx.get(
            onDate('wfh_requests', 'request_date').where('status', 'in', ACTIVE).limit(1),
          )
        ).empty
      )
        throw fail.wfh();
      if (!(await tx.get(onDate('attendance_records', 'attendance_date').limit(1))).empty)
        throw fail.attendance();
      if (
        !(
          await tx.get(
            onDate('attendance_correction_requests', 'attendance_date')
              .where('status', '==', 'PENDING')
              .limit(1),
          )
        ).empty
      )
        throw fail.correction();
      if (
        !(
          await tx.get(
            onDate('flex_start_requests', 'request_date').where('status', 'in', ACTIVE).limit(1),
          )
        ).empty
      )
        throw fail.duplicate();
      const now = utcNow();
      tx.set(db.collection('flex_start_requests').doc(f.id), {
        id: f.id,
        employee_id: f.employee,
        request_date: f.date,
        requested_start_time: time(f.startTime),
        reason: f.reason,
        status: 'PENDING',
        reviewed_by: null,
        reviewer_note: null,
        reviewed_at: null,
        created_at: now,
      });
      tx.set(lock, { touched_at: now });
    });
    return;
  }
  await transaction(async (connection) => {
    await connection.execute('SELECT id FROM employees WHERE id=:employee FOR UPDATE', {
      employee: f.employee,
    });
    const one = async (sql: string) =>
      (await connection.execute(sql, { employee: f.employee, date: f.date }))[0][0];
    if (
      await one(
        `SELECT id FROM leave_requests WHERE employee_id=:employee AND status IN ('PENDING','APPROVED') AND half_day IS NULL AND start_date<=:date AND end_date>=:date LIMIT 1`,
      )
    )
      throw fail.leave();
    if (
      await one(
        `SELECT id FROM wfh_requests WHERE employee_id=:employee AND request_date=:date AND status IN ('PENDING','APPROVED') LIMIT 1`,
      )
    )
      throw fail.wfh();
    if (
      await one(
        `SELECT id FROM attendance_records WHERE employee_id=:employee AND attendance_date=:date LIMIT 1`,
      )
    )
      throw fail.attendance();
    if (
      await one(
        `SELECT id FROM attendance_correction_requests WHERE employee_id=:employee AND attendance_date=:date AND status='PENDING' LIMIT 1`,
      )
    )
      throw fail.correction();
    if (
      await one(
        `SELECT id FROM flex_start_requests WHERE employee_id=:employee AND request_date=:date AND status IN ('PENDING','APPROVED') LIMIT 1 FOR UPDATE`,
      )
    )
      throw fail.duplicate();
    await connection.execute(
      `INSERT INTO flex_start_requests (id, employee_id, request_date, requested_start_time, reason) VALUES (:id, :employee, :date, :time, :reason)`,
      { id: f.id, employee: f.employee, date: f.date, time: f.startTime, reason: f.reason },
    );
  });
}

// ---------------------------------------------------------------- temporary exits

/** Today's open temporary exit, if any. */
export async function getCurrentExit(employee: string, today: string) {
  if (fs()) {
    const db = firestore();
    const open = docs(
      await mine('temporary_exits', employee).where('returned_at', '==', null).get(),
    );
    if (!open.length) return null;
    const ids = [...new Set(open.map((x) => x.attendance_id))];
    const dates = new Map<string, string>();
    for (const s of await db.getAll(
      ...ids.map((id) => db.collection('attendance_records').doc(id)),
    ))
      if (s.exists) dates.set(s.id, String((s.data() as any).attendance_date).slice(0, 10));
    const todays = open
      .filter((x) => dates.get(x.attendance_id) === today)
      .sort(
        (a, b) =>
          String(b.left_at).localeCompare(String(a.left_at)) ||
          String(b.id).localeCompare(String(a.id)),
      );
    return todays[0]
      ? { id: todays[0].id, left_at: todays[0].left_at, reason: todays[0].reason ?? null }
      : null;
  }
  const rows = await query(
    `SELECT x.id, x.left_at, x.reason FROM temporary_exits x JOIN attendance_records a ON a.id=x.attendance_id WHERE x.employee_id=:employee AND x.returned_at IS NULL AND a.attendance_date=:date ORDER BY x.left_at DESC, x.id DESC LIMIT 1`,
    { employee, date: today },
  );
  return rows[0] || null;
}

/** Starts a temporary exit from today's open shift; at most one open exit per shift. */
export async function startExit(e: {
  id: string;
  employee: string;
  today: string;
  reason: string | null;
}) {
  const notStarted = () => conflict('Start attendance before recording a temporary exit.');
  const alreadyOut = () => conflict('You already have an open temporary-exit record.');
  if (fs()) {
    const db = firestore();
    await db.runTransaction(async (tx) => {
      const active = docs(
        await tx.get(
          mine('attendance_records', e.employee)
            .where('attendance_date', '==', e.today)
            .where('check_out_at', '==', null)
            .limit(1),
        ),
      )[0];
      if (!active) throw notStarted();
      // Serialises simultaneous exits from one shift without touching the shift itself (MySQL locks
      // the row with FOR UPDATE, which does not change updated_at either).
      const lock = lockRef(`attendance-exits__${active.id}`);
      await tx.get(lock);
      if (
        !(
          await tx.get(
            mine('temporary_exits', e.employee)
              .where('attendance_id', '==', active.id)
              .where('returned_at', '==', null)
              .limit(1),
          )
        ).empty
      )
        throw alreadyOut();
      const now = utcNow();
      tx.set(db.collection('temporary_exits').doc(e.id), {
        id: e.id,
        employee_id: e.employee,
        attendance_id: active.id,
        left_at: now,
        returned_at: null,
        reason: e.reason,
        created_at: now,
      });
      countExit(tx, active);
      tx.set(lock, { touched_at: now });
    });
    return;
  }
  await transaction(async (connection) => {
    const [active] = await connection.execute(
      `SELECT id FROM attendance_records WHERE employee_id=:employee AND attendance_date=:date AND check_out_at IS NULL FOR UPDATE`,
      { employee: e.employee, date: e.today },
    );
    if (!active[0]) throw notStarted();
    const [open] = await connection.execute(
      `SELECT id FROM temporary_exits WHERE employee_id=:employee AND attendance_id=:attendance AND returned_at IS NULL FOR UPDATE`,
      { employee: e.employee, attendance: active[0].id },
    );
    if (open[0]) throw alreadyOut();
    await connection.execute(
      `INSERT INTO temporary_exits (id, employee_id, attendance_id, left_at, reason) VALUES (:id, :employee, :attendance, UTC_TIMESTAMP(), :reason)`,
      { id: e.id, employee: e.employee, attendance: active[0].id, reason: e.reason },
    );
  });
}

/** Closes the employee's own open exit. Returns false if it was not theirs or already closed. */
export async function returnFromExit(id: string, employee: string): Promise<boolean> {
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const ref = db.collection('temporary_exits').doc(String(id));
      const snap = await tx.get(ref);
      const x: any = snap.data();
      if (!snap.exists || x.employee_id !== employee || x.returned_at) return false;
      tx.update(ref, { returned_at: utcNow() });
      return true;
    });
  }
  return transaction(async (connection) => {
    const [locked] = await connection.execute(
      'SELECT id, returned_at FROM temporary_exits WHERE id=:id AND employee_id=:employee FOR UPDATE',
      { id, employee },
    );
    if (!locked[0] || locked[0].returned_at) return false;
    const [result] = await connection.execute(
      'UPDATE temporary_exits SET returned_at=UTC_TIMESTAMP() WHERE id=:id AND employee_id=:employee AND returned_at IS NULL',
      { id, employee },
    );
    return Boolean(result.affectedRows);
  });
}
