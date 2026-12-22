// Database operations behind the approvals queue in routes/admin.mts. The approval rules (what
// conflicts with what, and the messages) live once, in the route; `withPendingRequest` gives them a
// small set of reads and writes that all run in one transaction, on MySQL or Firestore.
import crypto from 'node:crypto';
import { query, transaction } from '../db.mts';
import {
  dataBackend,
  firestore,
  utcNow,
  toUtcDateTime,
  stamped,
  uniqueGuard,
  lockRef,
} from './firestore.mts';
import { byId, docs } from './admin-store.mts';

const fs = () => dataBackend === 'firestore';
const ACTIVE = ['PENDING', 'APPROVED'];

export type RequestKind = 'leave' | 'wfh' | 'correction' | 'flex';
const TABLES: Record<RequestKind, string> = {
  leave: 'leave_requests',
  wfh: 'wfh_requests',
  correction: 'attendance_correction_requests',
  flex: 'flex_start_requests',
};
const DATE_COLUMN = {
  wfh: 'request_date',
  flex: 'request_date',
  correction: 'attendance_date',
} as const;
/** "10:30:00" as "10:30 AM", like MySQL's TIME_FORMAT(…, '%h:%i %p'). */
function clock12(time: string) {
  const [h, m] = String(time).split(':');
  const hour = Number(h);
  return `${String(hour % 12 || 12).padStart(2, '0')}:${m} ${hour < 12 ? 'AM' : 'PM'}`;
}

// ---------------------------------------------------------------- the queue

/** Every pending request, each kind oldest first, with who asked and what a correction would change. */
export async function listPendingRequests(): Promise<any[]> {
  if (fs()) {
    const db = firestore();
    const pending = async (table: string) =>
      docs(await db.collection(table).where('status', '==', 'PENDING').get()).sort(
        (a, b) =>
          String(a.created_at).localeCompare(String(b.created_at)) ||
          String(a.id).localeCompare(String(b.id)),
      );
    const [leave, wfh, correction, flex] = await Promise.all([
      pending(TABLES.leave),
      pending(TABLES.wfh),
      pending(TABLES.correction),
      pending(TABLES.flex),
    ]);
    const [people, attachments, current] = await Promise.all([
      byId(
        'employees',
        [...leave, ...wfh, ...correction, ...flex].map((r) => r.employee_id),
      ),
      byId(
        'attachments',
        leave.map((r) => r.attachment_id),
      ),
      Promise.all(
        correction.map(async (r) => {
          const snap = await db
            .collection('attendance_records')
            .where('employee_id', '==', r.employee_id)
            .where('attendance_date', '==', r.attendance_date)
            .limit(1)
            .get();
          return [r.id, docs(snap)[0]] as const;
        }),
      ),
    ]);
    const currentById = new Map(current);
    const none = {
      requested_check_in_at: null,
      requested_check_out_at: null,
      current_check_in_at: null,
      current_check_out_at: null,
    };
    const base = (r: any, type: RequestKind) => ({
      id: r.id,
      type,
      employee_id: r.employee_id,
      full_name: people.get(r.employee_id).full_name,
      employee_code: people.get(r.employee_id).employee_code,
      reason: r.reason,
      created_at: r.created_at,
      attachment_name: null as string | null,
      ...none,
    });
    const known = (r: any) => people.has(r.employee_id);
    return [
      ...leave.filter(known).map((r) => ({
        ...base(r, 'leave'),
        category: r.leave_type,
        date: r.start_date,
        end_date: r.end_date,
        days: r.days,
        half_day: r.half_day ?? null,
        attachment_id: r.attachment_id ?? null,
        attachment_name: attachments.get(r.attachment_id)?.original_filename ?? null,
      })),
      ...wfh.filter(known).map((r) => ({
        ...base(r, 'wfh'),
        category: r.request_kind,
        date: r.request_date,
        end_date: null,
        days: 1,
      })),
      ...correction.filter(known).map((r) => ({
        ...base(r, 'correction'),
        category: 'Attendance correction',
        date: r.attendance_date,
        end_date: null,
        days: null,
        requested_check_in_at: r.requested_check_in_at ?? null,
        requested_check_out_at: r.requested_check_out_at ?? null,
        current_check_in_at: currentById.get(r.id)?.check_in_at ?? null,
        current_check_out_at: currentById.get(r.id)?.check_out_at ?? null,
      })),
      ...flex.filter(known).map((r) => ({
        ...base(r, 'flex'),
        category: `Flex start · ${clock12(r.requested_start_time)}`,
        date: r.request_date,
        end_date: null,
        days: null,
      })),
    ];
  }
  const [leave, wfh, correction, flex] = await Promise.all([
    query(`SELECT r.id,'leave' AS type,r.employee_id,e.full_name,e.employee_code,r.leave_type AS category,r.start_date AS date,r.end_date,r.days,r.half_day,r.reason,r.created_at,r.attachment_id,a.original_filename AS attachment_name,
      NULL AS requested_check_in_at, NULL AS requested_check_out_at, NULL AS current_check_in_at, NULL AS current_check_out_at
      FROM leave_requests r JOIN employees e ON e.id=r.employee_id LEFT JOIN attachments a ON a.id=r.attachment_id WHERE r.status='PENDING' ORDER BY r.created_at, r.id`),
    query(`SELECT r.id,'wfh' AS type,r.employee_id,e.full_name,e.employee_code,r.request_kind AS category,r.request_date AS date,NULL AS end_date,1 AS days,r.reason,r.created_at,NULL AS attachment_name,
      NULL AS requested_check_in_at, NULL AS requested_check_out_at, NULL AS current_check_in_at, NULL AS current_check_out_at
      FROM wfh_requests r JOIN employees e ON e.id=r.employee_id WHERE r.status='PENDING' ORDER BY r.created_at, r.id`),
    query(`SELECT r.id,'correction' AS type,r.employee_id,e.full_name,e.employee_code,'Attendance correction' AS category,r.attendance_date AS date,NULL AS end_date,NULL AS days,r.reason,r.created_at,NULL AS attachment_name,
      r.requested_check_in_at, r.requested_check_out_at,
      ar.check_in_at AS current_check_in_at, ar.check_out_at AS current_check_out_at
      FROM attendance_correction_requests r
      JOIN employees e ON e.id=r.employee_id
      LEFT JOIN attendance_records ar ON ar.employee_id=r.employee_id AND ar.attendance_date=r.attendance_date
      WHERE r.status='PENDING' ORDER BY r.created_at, r.id`),
    query(`SELECT r.id,'flex' AS type,r.employee_id,e.full_name,e.employee_code,CONCAT('Flex start · ',TIME_FORMAT(r.requested_start_time,'%h:%i %p')) AS category,r.request_date AS date,NULL AS end_date,NULL AS days,r.reason,r.created_at,NULL AS attachment_name,
      NULL AS requested_check_in_at, NULL AS requested_check_out_at, NULL AS current_check_in_at, NULL AS current_check_out_at
      FROM flex_start_requests r JOIN employees e ON e.id=r.employee_id WHERE r.status='PENDING' ORDER BY r.created_at, r.id`),
  ]);
  return [...leave, ...wfh, ...correction, ...flex];
}

// ---------------------------------------------------------------- deciding one request

/**
 * The reads and writes a decision may use, all inside its transaction. Firestore requires every
 * read to come before the first write, so do all checks first: `grantFlexStart`,
 * `saveCorrectedAttendance` and `decide` come last, in that order.
 */
export type PendingRequest = {
  /** The request's own row. */
  item: any;
  employment(): Promise<{ status: string; last_working_date: string | null } | undefined>;
  /** Whether the employee has another kind of request in `statuses` (default: pending or approved) between two dates. */
  hasRequest(
    kind: 'wfh' | 'flex' | 'correction',
    from: string,
    to: string,
    statuses?: string[],
  ): Promise<boolean>;
  hasFullDayLeave(date: string): Promise<boolean>;
  hasAttendance(from: string, to: string): Promise<boolean>;
  attendanceOn(date: string): Promise<any | undefined>;
  approvedStartOn(date: string): Promise<string | null>;
  setting(key: string): Promise<string | null>;
  grantFlexStart(g: { date: string; time: string; reason: string; actorId: string }): Promise<void>;
  saveCorrectedAttendance(c: {
    existing: any | undefined;
    date: string;
    checkIn: Date;
    checkOut: Date | null;
    status: string;
    approvedStart: string | null;
  }): Promise<void>;
  decide(d: {
    decision: 'APPROVED' | 'REJECTED';
    actorId: string;
    note: string | null;
  }): Promise<void>;
};

const notFound = () => Object.assign(new Error('This request was not found.'), { status: 404 });
const notPending = () =>
  Object.assign(new Error('This request is no longer pending.'), { status: 409 });

/**
 * Runs `decide` on one pending request, atomically. Serialises on the employee, with the same lock
 * their own submissions and check-ins take, so an approval cannot race a conflicting request, and
 * two administrators cannot both decide one. May run `decide` again if the transaction is retried.
 */
export async function withPendingRequest<T>(
  kind: RequestKind,
  id: string,
  decide: (request: PendingRequest) => Promise<T>,
): Promise<T> {
  const table = TABLES[kind];
  return fs()
    ? firestore().runTransaction(async (tx) => {
        const db = firestore();
        const ref = db.collection(table).doc(String(id));
        const snap = await tx.get(ref);
        if (!snap.exists) throw notFound();
        const item: any = { id: snap.id, ...(snap.data() as any) };
        const lock = lockRef(`employee-requests__${item.employee_id}`);
        await tx.get(lock);
        if (item.status !== 'PENDING') throw notPending();
        const mine = (collection: string) =>
          db.collection(collection).where('employee_id', '==', item.employee_id);
        // MySQL's update by id quietly does nothing for a missing row; Firestore's would fail.
        const linkedAttendance =
          kind === 'correction' && item.attendance_id
            ? await tx.get(db.collection('attendance_records').doc(String(item.attendance_id)))
            : null;
        const exceptionOn = async (date: string) =>
          docs(
            await tx.get(
              mine('employee_schedule_exceptions').where('exception_date', '==', date).limit(1),
            ),
          )[0];
        const result = await decide({
          item,
          async employment() {
            const e = await tx.get(db.collection('employees').doc(item.employee_id));
            if (!e.exists) return undefined;
            const cases = docs(await tx.get(mine('separation_cases')));
            return {
              status: (e.data() as any).status,
              last_working_date:
                cases
                  .filter((s) => ['OPEN', 'IN_PROGRESS', 'COMPLETED'].includes(s.status))
                  .map((s) => String(s.last_working_date).slice(0, 10))
                  .sort()
                  .pop() ?? null,
            };
          },
          async hasRequest(other, from, to, statuses = ACTIVE) {
            const column = DATE_COLUMN[other];
            const found = await tx.get(
              mine(TABLES[other])
                .where('status', 'in', statuses)
                .where(column, '>=', from)
                .where(column, '<=', to)
                .limit(1),
            );
            return !found.empty;
          },
          async hasFullDayLeave(date) {
            const leaves = docs(
              await tx.get(
                mine('leave_requests')
                  .where('status', 'in', ACTIVE)
                  .where('start_date', '<=', date),
              ),
            );
            return leaves.some((l) => (l.half_day ?? null) === null && String(l.end_date) >= date);
          },
          async hasAttendance(from, to) {
            const found = await tx.get(
              mine('attendance_records')
                .where('attendance_date', '>=', from)
                .where('attendance_date', '<=', to)
                .limit(1),
            );
            return !found.empty;
          },
          async attendanceOn(date) {
            return docs(
              await tx.get(
                mine('attendance_records').where('attendance_date', '==', date).limit(1),
              ),
            )[0];
          },
          async approvedStartOn(date) {
            return (await exceptionOn(date))?.approved_start_time ?? null;
          },
          async setting(key) {
            const s = await tx.get(db.collection('system_settings').doc(key));
            return (s.data() as any)?.setting_value ?? null;
          },
          async grantFlexStart(g) {
            const existing = await exceptionOn(g.date);
            const fields = {
              approved_start_time: g.time,
              approved_by: g.actorId,
              reason: g.reason,
            };
            if (existing) {
              tx.update(db.collection('employee_schedule_exceptions').doc(existing.id), fields);
              return;
            }
            const row = {
              id: crypto.randomUUID(),
              employee_id: item.employee_id,
              exception_date: g.date,
              ...fields,
              created_at: utcNow(),
            };
            tx.create(uniqueGuard('uq_schedule_exception', row)!, {
              table: 'employee_schedule_exceptions',
              id: row.id,
            });
            tx.set(db.collection('employee_schedule_exceptions').doc(row.id), row);
          },
          async saveCorrectedAttendance(c) {
            const checkOut = toUtcDateTime(c.checkOut);
            if (c.existing) {
              tx.update(
                db.collection('attendance_records').doc(c.existing.id),
                stamped('attendance_records', {
                  check_in_at: toUtcDateTime(c.checkIn),
                  check_out_at: checkOut,
                  status: c.status,
                  correction_pending: 0,
                  check_in_method: c.existing.check_in_method ?? 'ADMIN',
                  check_out_method: checkOut ? 'ADMIN' : (c.existing.check_out_method ?? null),
                }),
              );
              return;
            }
            const now = utcNow();
            const row = {
              id: crypto.randomUUID(),
              employee_id: item.employee_id,
              attendance_date: c.date,
              check_in_at: toUtcDateTime(c.checkIn),
              check_out_at: checkOut,
              check_in_method: 'ADMIN',
              check_out_method: checkOut ? 'ADMIN' : null,
              check_in_latitude: null,
              check_in_longitude: null,
              check_in_accuracy_m: null,
              check_in_distance_m: null,
              check_out_latitude: null,
              check_out_longitude: null,
              check_out_accuracy_m: null,
              status: c.status,
              approved_start_time: c.approvedStart,
              correction_pending: 0,
              created_at: now,
              updated_at: now,
            };
            tx.create(uniqueGuard('uq_attendance_employee_date', row)!, {
              table: 'attendance_records',
              id: row.id,
            });
            tx.set(db.collection('attendance_records').doc(row.id), row);
          },
          async decide(d) {
            const update: Record<string, unknown> = {
              status: d.decision,
              reviewed_by: d.actorId,
              reviewer_note: d.note,
              reviewed_at: utcNow(),
            };
            // MySQL computes active_request_date from the status. A declined request must release
            // its day, or the employee could never ask for it again.
            if (kind === 'wfh' && d.decision === 'REJECTED') {
              const guard = uniqueGuard('uq_wfh_active_employee_day', item);
              if (guard) tx.delete(guard);
              update.active_request_date = null;
            }
            tx.update(ref, update);
            if (linkedAttendance?.exists)
              tx.update(
                linkedAttendance.ref,
                stamped('attendance_records', { correction_pending: 0 }),
              );
          },
        });
        tx.set(lock, { touched_at: utcNow() });
        return result;
      })
    : transaction(async (connection) => {
        const one = async (sql: string, params: any = {}) =>
          ((await connection.execute(sql, params)) as any)[0][0];
        // Consistent employee-first lock order serializes approvals against submissions.
        const owner = await one(`SELECT employee_id FROM ${table} WHERE id=:id`, { id });
        if (!owner) throw notFound();
        const employee = owner.employee_id;
        await one('SELECT id FROM employees WHERE id=:employee FOR UPDATE', { employee });
        const item = await one(
          `SELECT * FROM ${table} WHERE id=:id AND status='PENDING' FOR UPDATE`,
          { id },
        );
        if (!item) throw notPending();
        return decide({
          item,
          employment: () =>
            one(
              `SELECT status,
        (SELECT DATE_FORMAT(MAX(s.last_working_date),'%Y-%m-%d') FROM separation_cases s WHERE s.employee_id=employees.id AND s.status IN ('OPEN','IN_PROGRESS','COMPLETED')) AS last_working_date
        FROM employees WHERE id=:employee`,
              { employee },
            ),
          async hasRequest(other, from, to, statuses = ACTIVE) {
            // Table, column and statuses are all constants from this module or the route.
            return Boolean(
              await one(
                `SELECT id FROM ${TABLES[other]} WHERE employee_id=:employee AND status IN (${statuses.map((s) => `'${s}'`).join(',')}) AND ${DATE_COLUMN[other]} BETWEEN :from AND :to LIMIT 1`,
                { employee, from, to },
              ),
            );
          },
          async hasFullDayLeave(date) {
            return Boolean(
              await one(
                `SELECT id FROM leave_requests WHERE employee_id=:employee AND status IN ('PENDING','APPROVED') AND half_day IS NULL AND start_date<=:date AND end_date>=:date LIMIT 1`,
                { employee, date },
              ),
            );
          },
          async hasAttendance(from, to) {
            return Boolean(
              await one(
                `SELECT id FROM attendance_records WHERE employee_id=:employee AND attendance_date BETWEEN :from AND :to LIMIT 1`,
                { employee, from, to },
              ),
            );
          },
          attendanceOn: (date) =>
            one(
              'SELECT * FROM attendance_records WHERE employee_id=:employee AND attendance_date=:date FOR UPDATE',
              { employee, date },
            ),
          async approvedStartOn(date) {
            const row = await one(
              'SELECT approved_start_time FROM employee_schedule_exceptions WHERE employee_id=:employee AND exception_date=:date',
              { employee, date },
            );
            return row?.approved_start_time ?? null;
          },
          async setting(key) {
            const row = await one(
              'SELECT setting_value FROM system_settings WHERE setting_key=:key',
              { key },
            );
            return row?.setting_value ?? null;
          },
          async grantFlexStart(g) {
            await connection.execute(
              `INSERT INTO employee_schedule_exceptions (id,employee_id,exception_date,approved_start_time,approved_by,reason)
        VALUES (:id,:employee,:date,:time,:actor,:reason) ON DUPLICATE KEY UPDATE approved_start_time=VALUES(approved_start_time),approved_by=VALUES(approved_by),reason=VALUES(reason)`,
              {
                id: crypto.randomUUID(),
                employee,
                date: g.date,
                time: g.time,
                actor: g.actorId,
                reason: g.reason,
              },
            );
          },
          async saveCorrectedAttendance(c) {
            if (c.existing)
              await connection.execute(
                `UPDATE attendance_records SET check_in_at=:checkIn,check_out_at=:checkOut,status=:status,correction_pending=FALSE,check_in_method=COALESCE(check_in_method,'ADMIN'),check_out_method=IF(:checkOut IS NULL,check_out_method,'ADMIN') WHERE id=:id`,
                { checkIn: c.checkIn, checkOut: c.checkOut, status: c.status, id: c.existing.id },
              );
            else
              await connection.execute(
                `INSERT INTO attendance_records (id,employee_id,attendance_date,check_in_at,check_out_at,check_in_method,check_out_method,status,approved_start_time)
          VALUES (:id,:employee,:date,:checkIn,:checkOut,'ADMIN',IF(:checkOut IS NULL,NULL,'ADMIN'),:status,:approvedStart)`,
                {
                  id: crypto.randomUUID(),
                  employee,
                  date: c.date,
                  checkIn: c.checkIn,
                  checkOut: c.checkOut,
                  status: c.status,
                  approvedStart: c.approvedStart,
                },
              );
          },
          async decide(d) {
            await connection.execute(
              `UPDATE ${table} SET status=:status,reviewed_by=:actor,reviewer_note=:note,reviewed_at=UTC_TIMESTAMP() WHERE id=:id`,
              { status: d.decision, actor: d.actorId, note: d.note, id },
            );
            if (kind === 'correction' && item.attendance_id)
              await connection.execute(
                'UPDATE attendance_records SET correction_pending=FALSE WHERE id=:id',
                { id: item.attendance_id },
              );
          },
        });
      });
}
