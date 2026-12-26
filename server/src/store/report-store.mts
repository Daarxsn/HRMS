// Data behind the admin dashboard, the attendance report and the leave reports in routes/admin.mts.
// These functions only load rows; every status, balance and total is computed by the route and
// policy.mts, the same way for either backend.
//
// Firestore bills each document read, so each load here reads a table once and joins in memory,
// and is bounded by date rather than reading a whole collection. A range that would need two range
// conditions uses the more selective one and finishes in code.
import { query } from '../db.mts';
import {
  attendanceFrom,
  attendanceFromSql,
  isStaffMember,
  staffFilter,
  staffSql,
  worksAsIntern,
} from '../people.mts';
import { dataBackend, firestore } from './firestore.mts';
import { byId, docs, exitsForRecords, newestFirst } from './admin-store.mts';
import { attendanceBetween } from './attendance-months.mts';

const fs = () => dataBackend === 'firestore';
const day = (value: unknown) => (value ? String(value).slice(0, 10) : null);
const byName = (a: any, b: any) =>
  String(a.full_name).localeCompare(String(b.full_name)) ||
  String(a.id).localeCompare(String(b.id));

async function fixedHolidays(from: string, to: string) {
  if (!fs())
    return query(
      `SELECT DATE_FORMAT(holiday_date,'%Y-%m-%d') AS date FROM company_holidays WHERE holiday_kind='FIXED' AND holiday_date BETWEEN :from AND :to`,
      { from, to },
    );
  const snap = await firestore()
    .collection('company_holidays')
    .where('holiday_date', '>=', from)
    .where('holiday_date', '<=', to)
    .get();
  return docs(snap)
    .filter((h) => h.holiday_kind === 'FIXED')
    .map((h) => ({ date: day(h.holiday_date), name: h.name }));
}

// ---------------------------------------------------------------- attendance

async function loadAttendance(from: string, to: string) {
  const db = firestore();
  const between = (collection: string, column: string) =>
    db.collection(collection).where(column, '>=', from).where(column, '<=', to).get();
  const [employeeSnap, records, leaveSnap, wfhSnap, holidays, exceptionSnap] = await Promise.all([
    db.collection('employees').get(),
    attendanceBetween(from, to),
    db.collection('leave_requests').where('end_date', '>=', from).get(),
    between('wfh_requests', 'request_date'),
    fixedHolidays(from, to),
    between('employee_schedule_exceptions', 'exception_date'),
  ]);
  const employees = docs(employeeSnap);
  const employeeById = new Map(employees.map((e) => [e.id, e]));
  const raw = records.filter((r) => employeeById.has(r.employee_id));
  const recordById = new Map(raw.map((r) => [r.id, r]));
  // Longer ranges come from the month summaries, which already carry each day's number of exits.
  const oneDay = from === to;
  const exits = oneDay ? await exitsForRecords(recordById, from, to) : [];
  const exitCount = new Map<string, number>();
  for (const x of exits) exitCount.set(x.attendance_id, (exitCount.get(x.attendance_id) || 0) + 1);
  const report = {
    records: raw
      .map((r) => {
        const e: any = employeeById.get(r.employee_id);
        return {
          id: r.id,
          employee_id: r.employee_id,
          attendance_date: r.attendance_date,
          check_in_at: r.check_in_at ?? null,
          check_out_at: r.check_out_at ?? null,
          check_in_method: r.check_in_method ?? null,
          check_out_method: r.check_out_method ?? null,
          check_in_latitude: r.check_in_latitude ?? null,
          check_in_longitude: r.check_in_longitude ?? null,
          check_in_accuracy_m: r.check_in_accuracy_m ?? null,
          check_in_distance_m: r.check_in_distance_m ?? null,
          status: r.status,
          correction_pending: r.correction_pending ?? 0,
          late_review: r.late_review ?? null,
          late_reason: r.late_reason ?? null,
          late_review_note: r.late_review_note ?? null,
          full_name: e.full_name,
          employee_code: e.employee_code,
          user_type: e.user_type,
          position: e.position ?? e.title,
          exit_count: (oneDay ? exitCount.get(r.id) : r.exit_count) || 0,
        };
      })
      .sort(newestFirst('check_in_at')),
    people: employees
      .filter((e) => isStaffMember(e) && e.status === 'ACTIVE' && String(attendanceFrom(e)) <= to)
      .sort(byName)
      .map((e) => ({
        id: e.id,
        full_name: e.full_name,
        employee_code: e.employee_code,
        user_type: e.user_type,
        position: e.position ?? e.title,
        joined_on: attendanceFrom(e),
      })),
    leaves: docs(leaveSnap)
      .filter((l) => l.status === 'APPROVED' && String(l.start_date) <= to)
      .map((l) => ({
        employee_id: l.employee_id,
        start_date: day(l.start_date),
        end_date: day(l.end_date),
      })),
    wfh: docs(wfhSnap)
      .filter((w) => w.status === 'APPROVED')
      .map((w) => ({ employee_id: w.employee_id, request_date: day(w.request_date) })),
    customHolidays: holidays,
    scheduleExceptions: docs(exceptionSnap).map((x) => ({
      employee_id: x.employee_id,
      exception_date: day(x.exception_date),
      approved_start_time: String(x.approved_start_time).slice(0, 5),
    })),
  };
  // `exits` is only loaded for a single day.
  return { employees, employeeById, recordById, exits, holidays, report };
}

/** Stored attendance between two dates, plus everything needed to fill in the days without any. */
export async function getAttendanceData(from: string, to: string) {
  if (fs()) return (await loadAttendance(from, to)).report;
  const [records, people, leaves, wfh, customHolidays, scheduleExceptions] = await Promise.all([
    query(
      `SELECT a.id,a.employee_id,a.attendance_date,a.check_in_at,a.check_out_at,a.check_in_method,a.check_out_method,a.check_in_latitude,a.check_in_longitude,a.check_in_accuracy_m,a.check_in_distance_m,a.status,a.correction_pending,a.late_review,a.late_reason,a.late_review_note,
      e.full_name,e.employee_code,e.user_type,COALESCE(e.position,e.title) AS position,(SELECT COUNT(*) FROM temporary_exits x WHERE x.attendance_id=a.id) AS exit_count
      FROM attendance_records a JOIN employees e ON e.id=a.employee_id WHERE a.attendance_date BETWEEN :from AND :to ORDER BY a.attendance_date DESC,a.check_in_at DESC,a.id DESC`,
      { from, to },
    ),
    query(
      `SELECT id,full_name,employee_code,user_type,COALESCE(position,title) AS position,${attendanceFromSql()} AS joined_on FROM employees WHERE ${staffSql()} AND status='ACTIVE' AND ${attendanceFromSql()}<=:to ORDER BY full_name,id`,
      { to },
    ),
    query(
      // Half-days are deliberately included here: this drives the ON_LEAVE/ABSENT label, and a
      // day with approved leave of any size must never be reported as an unexcused absence.
      // (The blocking guards elsewhere DO filter half_day IS NULL, which is correct for them.)
      `SELECT employee_id,DATE_FORMAT(start_date,'%Y-%m-%d') AS start_date,DATE_FORMAT(end_date,'%Y-%m-%d') AS end_date FROM leave_requests WHERE status='APPROVED' AND start_date<=:to AND end_date>=:from`,
      { from, to },
    ),
    query(
      `SELECT employee_id,DATE_FORMAT(request_date,'%Y-%m-%d') AS request_date FROM wfh_requests WHERE status='APPROVED' AND request_date BETWEEN :from AND :to`,
      { from, to },
    ),
    fixedHolidays(from, to),
    query(
      `SELECT employee_id,DATE_FORMAT(exception_date,'%Y-%m-%d') AS exception_date,TIME_FORMAT(approved_start_time,'%H:%i') AS approved_start_time FROM employee_schedule_exceptions WHERE exception_date BETWEEN :from AND :to`,
      { from, to },
    ),
  ]);
  return { records, people, leaves, wfh, customHolidays, scheduleExceptions };
}

/**
 * What the early warnings need between two dates: times worked, approved leave (half days included)
 * and fixed holidays. Who the people are comes from the overview, which has already loaded them.
 */
export async function getWarningData(from: string, to: string) {
  if (fs()) {
    const [records, leaves, holidays] = await Promise.all([
      attendanceBetween(from, to),
      firestore().collection('leave_requests').where('end_date', '>=', from).get(),
      fixedHolidays(from, to),
    ]);
    return {
      records,
      leaves: docs(leaves).filter((l) => l.status === 'APPROVED' && String(l.start_date) <= to),
      holidays: holidays.map((h: any) => String(h.date)),
    };
  }
  const [records, leaves, holidays] = await Promise.all([
    query(
      'SELECT employee_id,attendance_date,check_in_at,check_out_at FROM attendance_records WHERE attendance_date BETWEEN :from AND :to',
      { from, to },
    ),
    query(
      `SELECT employee_id,start_date,end_date FROM leave_requests WHERE status='APPROVED' AND start_date<=:to AND end_date>=:from`,
      { from, to },
    ),
    fixedHolidays(from, to),
  ]);
  return { records, leaves, holidays: holidays.map((h: any) => String(h.date)) };
}

/** Today's figures for the admin overview, and today's attendance data (loaded once for both). */
export async function getDashboardData(today: string) {
  if (fs()) {
    const db = firestore();
    const pendingCount = async (table: string, column = 'status') =>
      (await db.collection(table).where(column, '==', 'PENDING').count().get()).data().count;
    const [loaded, ...pending] = await Promise.all([
      loadAttendance(today, today),
      pendingCount('leave_requests'),
      pendingCount('wfh_requests'),
      pendingCount('attendance_correction_requests'),
      pendingCount('flex_start_requests'),
      pendingCount('attendance_records', 'late_review'),
    ]);
    const { employees, employeeById, recordById, exits, holidays, report } = loaded;
    const staff = employees.filter((e) => isStaffMember(e) && e.status === 'ACTIVE');
    const active = new Set(staff.map((e) => e.id));
    const present = [...recordById.values()].filter((r) => active.has(r.employee_id));
    return {
      employees: staff.length,
      present: present.length,
      onTime: present.filter((r) => r.status === 'ON_TIME').length,
      late: present.filter((r) => r.status === 'LATE_ENTRY').length,
      stillIn: present.filter((r) => (r.check_out_at ?? null) === null).length,
      pending: pending.reduce((sum, n) => sum + n, 0),
      out: exits
        .filter((x) => (x.returned_at ?? null) === null && employeeById.has(x.employee_id))
        .sort(newestFirst('left_at'))
        .map((x) => ({
          id: x.id,
          left_at: x.left_at,
          reason: x.reason ?? null,
          full_name: employeeById.get(x.employee_id)!.full_name,
          employee_code: employeeById.get(x.employee_id)!.employee_code,
        })),
      holidayName: holidays[0] ? String(holidays[0].name) : null,
      staff: staff.sort(byName).map((e) => ({
        id: e.id,
        full_name: e.full_name,
        employee_code: e.employee_code,
        user_type: e.user_type,
        title: e.title,
      })),
      attendance: report,
    };
  }
  const [people, attendance, pending, out, staff, holidayRows, attendanceData] = await Promise.all([
    query(`SELECT SUM(status='ACTIVE') AS active FROM employees WHERE ${staffSql()}`),
    query(
      // Same population as `employees` above: active employees and interns, so present can never exceed the team.
      `SELECT COUNT(*) AS total, SUM(a.status='ON_TIME') AS on_time, SUM(a.status='LATE_ENTRY') AS late, SUM(a.check_out_at IS NULL) AS still_in
      FROM attendance_records a JOIN employees e ON e.id=a.employee_id
      WHERE a.attendance_date=:today AND e.status='ACTIVE' AND ${staffSql('e.')}`,
      { today },
    ),
    query(`SELECT (SELECT COUNT(*) FROM leave_requests WHERE status='PENDING') + (SELECT COUNT(*) FROM wfh_requests WHERE status='PENDING') +
      (SELECT COUNT(*) FROM attendance_correction_requests WHERE status='PENDING') + (SELECT COUNT(*) FROM flex_start_requests WHERE status='PENDING') +
      (SELECT COUNT(*) FROM attendance_records WHERE late_review='PENDING') AS total`),
    query(
      `SELECT x.id,x.left_at,x.reason,e.full_name,e.employee_code FROM temporary_exits x
      JOIN attendance_records a ON a.id=x.attendance_id JOIN employees e ON e.id=x.employee_id
      WHERE a.attendance_date=:today AND x.returned_at IS NULL ORDER BY x.left_at DESC, x.id DESC`,
      { today },
    ),
    query(
      `SELECT id,full_name,employee_code,user_type,title FROM employees WHERE ${staffSql()} AND status='ACTIVE' ORDER BY full_name,id`,
    ),
    query(
      `SELECT name FROM company_holidays WHERE holiday_date=:today AND holiday_kind='FIXED' LIMIT 1`,
      { today },
    ),
    getAttendanceData(today, today),
  ]);
  return {
    employees: Number(people[0].active || 0),
    present: Number(attendance[0].total || 0),
    onTime: Number(attendance[0].on_time || 0),
    late: Number(attendance[0].late || 0),
    stillIn: Number(attendance[0].still_in || 0),
    pending: Number(pending[0].total || 0),
    out,
    holidayName: holidayRows[0] ? String(holidayRows[0].name) : null,
    staff,
    attendance: attendanceData,
  };
}

// ---------------------------------------------------------------- leave

/** Every leave request touching the period, newest first, with who asked. */
export async function listLeaveBetween(from: string, to: string) {
  if (fs()) {
    const requests = docs(
      await firestore().collection('leave_requests').where('end_date', '>=', from).get(),
    ).filter((r) => String(r.start_date) <= to);
    const people = await byId(
      'employees',
      requests.map((r) => r.employee_id),
    );
    return requests
      .filter((r) => people.has(r.employee_id))
      .sort(
        (a, b) =>
          String(b.start_date).localeCompare(String(a.start_date)) ||
          newestFirst('created_at')(a, b),
      )
      .map((r) => ({
        id: r.id,
        leave_type: r.leave_type,
        start_date: day(r.start_date),
        end_date: day(r.end_date),
        days: r.days,
        half_day: r.half_day ?? null,
        reason: r.reason,
        status: r.status,
        created_at: r.created_at,
        employee_code: people.get(r.employee_id).employee_code,
        full_name: people.get(r.employee_id).full_name,
        user_type: people.get(r.employee_id).user_type,
      }));
  }
  return query(
    `SELECT r.id,r.leave_type,DATE_FORMAT(r.start_date,'%Y-%m-%d') AS start_date,DATE_FORMAT(r.end_date,'%Y-%m-%d') AS end_date,r.days,r.half_day,r.reason,r.status,r.created_at,e.employee_code,e.full_name,e.user_type
    FROM leave_requests r JOIN employees e ON e.id=r.employee_id
    WHERE r.start_date<=:to AND r.end_date>=:from
    ORDER BY r.start_date DESC,r.created_at DESC,r.id DESC`,
    { from, to },
  );
}

/**
 * Leave usage, encashments and attendance for the leave-and-attendance summary: one employee, or
 * everyone (active only, unless `includeInactive`).
 */
export async function getLeaveSummaryData(s: {
  from: string;
  to: string;
  year: string;
  carryFrom: string;
  employeeId: string | null;
  includeInactive: boolean;
}) {
  const yearStart = `${s.year}-01-01`;
  const yearEnd = `${s.year}-12-31`;
  if (fs()) {
    const db = firestore();
    const scope = (collection: string): FirebaseFirestore.Query =>
      s.employeeId
        ? db.collection(collection).where('employee_id', '==', s.employeeId)
        : db.collection(collection);
    // Leave that starts on or after a date also ends on or after it, so one bound covers all three uses.
    const earliest = [yearStart, s.carryFrom, s.from].sort()[0];
    const [people, leaveSnap, encashmentSnap, records, separationSnap, holidayRows] =
      await Promise.all([
        s.employeeId
          ? byId('employees', [s.employeeId]).then((m) => [...m.values()])
          : db.collection('employees').where(staffFilter()).get().then(docs),
        s.employeeId
          ? scope('leave_requests').get()
          : scope('leave_requests').where('end_date', '>=', earliest).get(),
        s.employeeId
          ? scope('leave_encashments').get()
          : scope('leave_encashments').where('created_at', '>=', s.carryFrom).get(),
        attendanceBetween(s.from, s.to, s.employeeId),
        scope('separation_cases').get(),
        fixedHolidays(s.from, s.to),
      ]);
    // An intern's leave is counted from their joining date, which can be before `earliest`.
    const interns = new Map(
      people.filter(worksAsIntern).map((e) => [e.id, day(e.joined_on) || '']),
    );
    const internLeave = s.employeeId
      ? docs(leaveSnap)
      : (
          await Promise.all(
            // Firestore takes at most 30 values in one `in`.
            Array.from({ length: Math.ceil(interns.size / 30) }, (_, i) =>
              db
                .collection('leave_requests')
                .where('employee_id', 'in', [...interns.keys()].slice(i * 30, i * 30 + 30))
                .get()
                .then(docs),
            ),
          )
        ).flat();
    const lastWorking = new Map<string, string>();
    for (const c of docs(separationSnap)) {
      const last = day(c.last_working_date);
      if (!last || !['OPEN', 'IN_PROGRESS', 'COMPLETED'].includes(c.status)) continue;
      if (last > (lastWorking.get(c.employee_id) || '')) lastWorking.set(c.employee_id, last);
    }
    const counted = docs(leaveSnap).filter((l) => ['APPROVED', 'PENDING'].includes(l.status));
    const totals = (rows: any[], keys: string[]) => {
      const groups = new Map<string, any>();
      for (const r of rows) {
        const key = keys.map((k) => r[k]).join('|');
        const group = groups.get(key);
        if (group) group.days += Number(r.days || 0);
        else
          groups.set(key, {
            ...Object.fromEntries(keys.map((k) => [k, r[k]])),
            days: Number(r.days || 0),
          });
      }
      return [...groups.values()];
    };
    return {
      people: people
        .filter((e) => s.employeeId || s.includeInactive || e.status === 'ACTIVE')
        .sort(byName)
        .map((e) => ({
          id: e.id,
          employee_code: e.employee_code,
          full_name: e.full_name,
          department: e.department,
          user_type: e.user_type,
          role: e.role,
          status: e.status,
          el_opening_balance: e.el_opening_balance,
          works_as: e.works_as ?? null,
          joined_on: day(e.joined_on),
          attendance_from: attendanceFrom(e),
          probation_end_date: day(e.probation_end_date),
          last_working_date: lastWorking.get(e.id) ?? null,
        })),
      yearUsage: totals(
        counted.filter((l) => String(l.start_date) >= yearStart && String(l.start_date) <= yearEnd),
        ['employee_id', 'leave_type', 'status'],
      ),
      earnedUsage: totals(
        counted.filter((l) => l.leave_type === 'EARNED' && String(l.start_date) >= s.carryFrom),
        ['employee_id', 'status'],
      ),
      casualUsage: totals(
        internLeave.filter(
          (l) =>
            interns.has(l.employee_id) &&
            ['CASUAL', 'SICK'].includes(l.leave_type) &&
            ['APPROVED', 'PENDING'].includes(l.status) &&
            String(l.start_date) >= interns.get(l.employee_id)!,
        ),
        ['employee_id', 'status'],
      ),
      encashments: totals(
        docs(encashmentSnap).filter(
          (e) => ['APPROVED', 'PENDING'].includes(e.status) && String(e.created_at) >= s.carryFrom,
        ),
        ['employee_id', 'status'],
      ),
      records: records
        .filter((r) => r.check_in_at)
        .map((r) => ({
          employee_id: r.employee_id,
          date: day(r.attendance_date),
          check_in_at: r.check_in_at,
          check_out_at: r.check_out_at ?? null,
          status: r.status,
          check_in_method: r.check_in_method ?? null,
          late_review: r.late_review ?? null,
        })),
      leaves: counted
        .filter(
          (l) =>
            l.status === 'APPROVED' && String(l.start_date) <= s.to && String(l.end_date) >= s.from,
        )
        .map((l) => ({
          employee_id: l.employee_id,
          start_date: day(l.start_date),
          end_date: day(l.end_date),
          half_day: l.half_day ?? null,
        })),
      holidayRows,
    };
  }
  const byEmployee = s.employeeId ? ' AND employee_id=:employeeId' : '';
  const scoped = (params: Record<string, unknown>) =>
    s.employeeId ? { ...params, employeeId: s.employeeId } : params;
  const [people, yearUsage, earnedUsage, casualUsage, encashments, records, leaves, holidayRows] =
    await Promise.all([
      query(
        `SELECT e.id, e.employee_code, e.full_name, e.department, e.user_type, e.role, e.works_as, e.status, e.el_opening_balance, ${attendanceFromSql('e.')} AS attendance_from,
        DATE_FORMAT(e.joined_on,'%Y-%m-%d') AS joined_on, DATE_FORMAT(e.probation_end_date,'%Y-%m-%d') AS probation_end_date,
        sep.last_working_date
        FROM employees e
        LEFT JOIN (
          SELECT employee_id, DATE_FORMAT(MAX(last_working_date),'%Y-%m-%d') AS last_working_date
          FROM separation_cases
          WHERE status IN ('OPEN','IN_PROGRESS','COMPLETED')
          GROUP BY employee_id
        ) sep ON sep.employee_id = e.id
        WHERE ${s.employeeId ? 'e.id=:employeeId' : `${staffSql('e.')}${s.includeInactive ? '' : " AND e.status='ACTIVE'"}`}
        ORDER BY e.full_name, e.id`,
        scoped({}),
      ),
      query(
        `SELECT employee_id, leave_type, status, SUM(days) AS days FROM leave_requests
        WHERE status IN ('APPROVED','PENDING') AND start_date BETWEEN :yearStart AND :yearEnd${byEmployee}
        GROUP BY employee_id, leave_type, status`,
        scoped({ yearStart, yearEnd }),
      ),
      query(
        `SELECT employee_id, status, SUM(days) AS days FROM leave_requests
        WHERE leave_type='EARNED' AND status IN ('APPROVED','PENDING') AND start_date>=:carryFrom${byEmployee}
        GROUP BY employee_id, status`,
        scoped({ carryFrom: s.carryFrom }),
      ),
      query(
        `SELECT r.employee_id, r.status, SUM(r.days) AS days FROM leave_requests r JOIN employees e ON e.id=r.employee_id
        WHERE r.leave_type IN ('CASUAL','SICK') AND r.status IN ('APPROVED','PENDING')
        AND (e.role='INTERN' OR e.user_type='INTERN' OR e.works_as='INTERN') AND (e.joined_on IS NULL OR r.start_date>=e.joined_on)${s.employeeId ? ' AND r.employee_id=:employeeId' : ''}
        GROUP BY r.employee_id, r.status`,
        scoped({}),
      ),
      query(
        `SELECT employee_id, status, SUM(days) AS days FROM leave_encashments
        WHERE status IN ('APPROVED','PENDING') AND created_at>=:carryFrom${byEmployee}
        GROUP BY employee_id, status`,
        scoped({ carryFrom: s.carryFrom }),
      ),
      query(
        `SELECT employee_id, DATE_FORMAT(attendance_date,'%Y-%m-%d') AS date, check_in_at, check_out_at, status, check_in_method, late_review
        FROM attendance_records WHERE check_in_at IS NOT NULL AND attendance_date BETWEEN :from AND :to${byEmployee}`,
        scoped({ from: s.from, to: s.to }),
      ),
      query(
        `SELECT employee_id, DATE_FORMAT(start_date,'%Y-%m-%d') AS start_date, DATE_FORMAT(end_date,'%Y-%m-%d') AS end_date, half_day
        FROM leave_requests WHERE status='APPROVED' AND start_date<=:to AND end_date>=:from${byEmployee}`,
        scoped({ from: s.from, to: s.to }),
      ),
      fixedHolidays(s.from, s.to),
    ]);
  return { people, yearUsage, earnedUsage, casualUsage, encashments, records, leaves, holidayRows };
}
