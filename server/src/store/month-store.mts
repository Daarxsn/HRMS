// Database operations behind routes/months.mts: closing months, monthly confirmations and payslips.
// `assertMonthOpen` is the lock itself: everything that changes a day's attendance, leave or holiday
// calls it inside its own transaction.
import crypto from 'node:crypto';
import { query, transaction } from '../db.mts';
import { indiaDate } from '../policy.mts';
import { monthLabel, monthRange, monthsBetween, type MonthData } from '../months.mts';
import { dataBackend, firestore, parseUtc, utcNow } from './firestore.mts';
import { byId, docs } from './admin-store.mts';
import { attendanceBetween } from './attendance-months.mts';

const fs = () => dataBackend === 'firestore';
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
type Ctx = { tx?: FirebaseFirestore.Transaction; connection?: any };

// ---------------------------------------------------------------- the lock

// Closing takes a moment, during which the month is already locked. If it is cut off, the lock lapses.
const CLOSING_MS = 2 * 60_000;
const beingClosed = (row: any) =>
  row?.status === 'CLOSING' && Date.now() - parseUtc(row.closing_at) < CLOSING_MS;
const isLocked = (row: any) => row?.status === 'CLOSED' || beingClosed(row);

/**
 * Throws if a month between two dates is closed. Only finished months can be closed, so today's
 * check-ins cost nothing. Reads, so on Firestore it must come before the transaction's first write.
 */
export async function assertMonthOpen(ctx: Ctx, from: string, to = from) {
  const current = indiaDate().slice(0, 7);
  const first = String(from).slice(0, 10);
  const last = String(to).slice(0, 10);
  for (const month of monthsBetween(first, last < `${current}-01` ? last : `${current}-01`)) {
    if (month >= current) continue;
    const row = ctx.tx
      ? (await ctx.tx.get(firestore().collection('month_closings').doc(month))).data()
      : (
          await ctx.connection.execute(
            // A shared lock: closing waits for this change to finish, and the other way round.
            'SELECT status,closing_at FROM month_closings WHERE id=:month FOR SHARE',
            { month },
          )
        )[0][0];
    if (isLocked(row))
      throw fail(
        409,
        `${monthLabel(month)} is closed, so its attendance and leave cannot be changed. If something is wrong, a Super Admin can reopen it.`,
      );
  }
}

export async function getClosing(month: string): Promise<any | undefined> {
  if (fs()) return (await firestore().collection('month_closings').doc(month).get()).data();
  return (await query('SELECT * FROM month_closings WHERE id=:month', { month }))[0];
}

/** Changes a month's row in a transaction. `change` sees the row as it is and returns new values. */
async function changeClosing(month: string, change: (row: any) => Record<string, unknown>) {
  if (fs()) {
    const ref = firestore().collection('month_closings').doc(month);
    await firestore().runTransaction(async (tx) => {
      const row = (await tx.get(ref)).data() ?? { status: 'OPEN' };
      tx.set(ref, { id: month, status: row.status, ...change(row) }, { merge: true });
    });
    return;
  }
  await transaction(async (connection) => {
    await connection.execute('INSERT IGNORE INTO month_closings (id) VALUES (:month)', { month });
    const [rows] = await connection.execute(
      'SELECT * FROM month_closings WHERE id=:month FOR UPDATE',
      { month },
    );
    const fields = change(rows[0]);
    // Column names are constants from this module.
    await connection.execute(
      `UPDATE month_closings SET ${Object.keys(fields)
        .map((column) => `${column}=:${column}`)
        .join(',')} WHERE id=:month`,
      { ...fields, month },
    );
  });
}

/**
 * Closes a month. It is locked first and worked out second, so nothing can change in between.
 * `prepare` returns the payroll sheet, or throws to leave the month open.
 */
export async function closeMonth(month: string, actorId: string, prepare: () => Promise<string>) {
  const token = crypto.randomUUID();
  await changeClosing(month, (row) => {
    if (row.status === 'CLOSED') throw fail(409, `${monthLabel(month)} is already closed.`);
    if (beingClosed(row))
      throw fail(409, `Another administrator is closing ${monthLabel(month)} now.`);
    return { status: 'CLOSING', closing_token: token, closing_at: utcNow() };
  });
  try {
    const sheet = await prepare();
    await changeClosing(month, (row) => {
      if (row.closing_token !== token || !beingClosed(row))
        throw fail(409, 'Closing the month took too long. Please try again.');
      return {
        status: 'CLOSED',
        closing_token: null,
        closing_at: null,
        closed_by: actorId,
        closed_at: utcNow(),
        sheet_json: sheet,
        reopened_by: null,
        reopened_at: null,
        reopen_reason: null,
      };
    });
  } catch (error) {
    await changeClosing(month, (row) =>
      row.closing_token === token
        ? { status: 'OPEN', closing_token: null, closing_at: null }
        : { status: row.status },
    );
    throw error;
  }
}

export async function reopenMonth(month: string, actorId: string, reason: string) {
  await changeClosing(month, (row) => {
    if (row.status !== 'CLOSED') throw fail(409, `${monthLabel(month)} is not closed.`);
    return {
      status: 'OPEN',
      sheet_json: null,
      reopened_by: actorId,
      reopened_at: utcNow(),
      reopen_reason: reason,
    };
  });
}

/** Remembers that people were asked to check their month. */
export const markAsked = (month: string) => changeClosing(month, () => ({ asked_at: utcNow() }));

// ---------------------------------------------------------------- the month's data

/** Everything `buildMonth` needs, for one person or everyone. */
export async function getMonthData(month: string, employeeId: string | null): Promise<MonthData> {
  const { from, to } = monthRange(month);
  const settings = (rows: any[]) => {
    const value = (key: string) => rows.find((r) => r.setting_key === key)?.setting_value;
    const lunch = Number(value('fixed_lunch_minutes'));
    return {
      startsOn: value('attendance_starts_on') || null,
      lunchMinutes: value('fixed_lunch_minutes') && Number.isFinite(lunch) ? lunch : null,
    };
  };
  const lastDates = (rows: any[]) => {
    const last = new Map<string, string>();
    for (const c of rows) {
      const date = String(c.last_working_date ?? '').slice(0, 10);
      if (date && ['OPEN', 'IN_PROGRESS', 'COMPLETED'].includes(c.status))
        if (date > (last.get(c.employee_id) ?? '')) last.set(c.employee_id, date);
    }
    return last;
  };
  if (fs()) {
    const db = firestore();
    const own = (collection: string) =>
      db.collection(collection).where('employee_id', '==', employeeId).get().then(docs);
    const [people, records, leaves, corrections, holidays, cases, confirmations, settingRows] =
      await Promise.all([
        employeeId
          ? byId('employees', [employeeId]).then((m) => [...m.values()])
          : db.collection('employees').get().then(docs),
        attendanceBetween(from, to, employeeId),
        employeeId
          ? own('leave_requests')
          : db.collection('leave_requests').where('end_date', '>=', from).get().then(docs),
        employeeId
          ? own('attendance_correction_requests')
          : db
              .collection('attendance_correction_requests')
              .where('status', '==', 'PENDING')
              .get()
              .then(docs),
        db
          .collection('company_holidays')
          .where('holiday_date', '>=', from)
          .where('holiday_date', '<=', to)
          .get()
          .then(docs),
        employeeId ? own('separation_cases') : db.collection('separation_cases').get().then(docs),
        employeeId
          ? byId('month_confirmations', [`${month}_${employeeId}`]).then((m) => [...m.values()])
          : db.collection('month_confirmations').where('month', '==', month).get().then(docs),
        byId('system_settings', ['attendance_starts_on', 'fixed_lunch_minutes']).then((m) => [
          ...m.values(),
        ]),
      ]);
    return {
      people,
      records,
      leaves: leaves.filter(
        (l) =>
          ['PENDING', 'APPROVED'].includes(l.status) &&
          String(l.start_date) <= to &&
          String(l.end_date) >= from,
      ),
      corrections: corrections.filter(
        (c) =>
          c.status === 'PENDING' &&
          String(c.attendance_date) >= from &&
          String(c.attendance_date) <= to,
      ),
      holidays: holidays
        .filter((h) => h.holiday_kind === 'FIXED')
        .map((h) => String(h.holiday_date).slice(0, 10)),
      lastWorking: lastDates(cases),
      confirmations,
      ...settings(settingRows.map((s) => ({ setting_key: s.id, ...s }))),
    };
  }
  const mine = employeeId ? ' AND employee_id=:employeeId' : '';
  const scoped = (params: Record<string, unknown>) =>
    employeeId ? { ...params, employeeId } : params;
  const [people, records, leaves, corrections, holidays, cases, confirmations, settingRows] =
    await Promise.all([
      query(
        `SELECT id,employee_code,full_name,department,role,user_type,works_as,status,joined_on,created_at FROM employees${employeeId ? ' WHERE id=:employeeId' : ''}`,
        scoped({}),
      ),
      query(
        `SELECT employee_id,attendance_date,check_in_at,check_out_at,check_in_method,status,late_review FROM attendance_records WHERE attendance_date BETWEEN :from AND :to${mine}`,
        scoped({ from, to }),
      ),
      query(
        `SELECT employee_id,start_date,end_date,half_day,status FROM leave_requests WHERE status IN ('PENDING','APPROVED') AND start_date<=:to AND end_date>=:from${mine}`,
        scoped({ from, to }),
      ),
      query(
        `SELECT employee_id,attendance_date FROM attendance_correction_requests WHERE status='PENDING' AND attendance_date BETWEEN :from AND :to${mine}`,
        scoped({ from, to }),
      ),
      query(
        `SELECT holiday_date FROM company_holidays WHERE holiday_kind='FIXED' AND holiday_date BETWEEN :from AND :to`,
        { from, to },
      ),
      query(
        `SELECT employee_id,status,last_working_date FROM separation_cases WHERE 1=1${mine}`,
        scoped({}),
      ),
      query(`SELECT * FROM month_confirmations WHERE month=:month${mine}`, scoped({ month })),
      query(
        `SELECT setting_key,setting_value FROM system_settings WHERE setting_key IN ('attendance_starts_on','fixed_lunch_minutes')`,
      ),
    ]);
  return {
    people,
    records,
    leaves,
    corrections,
    holidays: holidays.map((h: any) => String(h.holiday_date).slice(0, 10)),
    lastWorking: lastDates(cases),
    confirmations,
    ...settings(settingRows),
  };
}

/** Records that someone agrees with their month as it stands. */
export async function confirmMonth(month: string, employeeId: string, totals: string) {
  const row = {
    id: `${month}_${employeeId}`,
    month,
    employee_id: employeeId,
    totals,
    confirmed_at: utcNow(),
  };
  if (fs()) {
    const db = firestore();
    await db.runTransaction(async (tx) => {
      await assertMonthOpen({ tx }, `${month}-01`);
      tx.set(db.collection('month_confirmations').doc(row.id), row);
    });
    return;
  }
  await transaction(async (connection) => {
    await assertMonthOpen({ connection }, `${month}-01`);
    await connection.execute(
      `INSERT INTO month_confirmations (id,month,employee_id,totals,confirmed_at) VALUES (:id,:month,:employee_id,:totals,:confirmed_at)
      ON DUPLICATE KEY UPDATE totals=VALUES(totals),confirmed_at=VALUES(confirmed_at)`,
      row,
    );
  });
}

// ---------------------------------------------------------------- payslips

export type Payslip = {
  id: string;
  month: string;
  employee_id: string;
  status: 'DRAFT' | 'PUBLISHED';
  /** New for every file, so publishing cannot release one nobody looked at. */
  version: string;
  object_key: string;
  original_filename: string;
  size_bytes: number;
  uploaded_by: string | null;
  uploaded_at: string;
  published_at: string | null;
};
export const payslipId = (month: string, employeeId: string) => `${month}_${employeeId}`;

/** Everyone a payslip can belong to, including people who have left. */
export async function listPayslipPeople(): Promise<any[]> {
  const people = fs()
    ? docs(
        await firestore()
          .collection('employees')
          .select('employee_code', 'full_name', 'status')
          .get(),
      )
    : await query('SELECT id,employee_code,full_name,status FROM employees');
  return people.sort((a: any, b: any) => String(a.full_name).localeCompare(String(b.full_name)));
}

export async function listPayslips(month: string): Promise<Payslip[]> {
  if (fs()) return docs(await firestore().collection('payslips').where('month', '==', month).get());
  return query('SELECT * FROM payslips WHERE month=:month', { month });
}

/** Someone's own published payslips, newest month first. */
export async function listOwnPayslips(employeeId: string): Promise<Payslip[]> {
  const rows: Payslip[] = fs()
    ? docs(await firestore().collection('payslips').where('employee_id', '==', employeeId).get())
    : await query('SELECT * FROM payslips WHERE employee_id=:employeeId', { employeeId });
  return rows
    .filter((p) => p.status === 'PUBLISHED')
    .sort((a, b) => b.month.localeCompare(a.month));
}

export async function getPayslip(id: string): Promise<Payslip | undefined> {
  if (fs()) return (await byId('payslips', [id])).get(id);
  return (await query('SELECT * FROM payslips WHERE id=:id', { id }))[0];
}

/**
 * Saves a payslip as a draft and returns the stored file it replaces, if any. Without `replace`, a
 * second file for the same person and month is refused.
 */
export async function savePayslip(row: Payslip, replace: boolean): Promise<string | null> {
  const verify = (existing: any) => {
    if (existing && !replace)
      throw fail(409, 'This person already has a payslip for this month. Replace it instead?');
    return existing?.object_key ?? null;
  };
  if (fs()) {
    const ref = firestore().collection('payslips').doc(row.id);
    return firestore().runTransaction(async (tx) => {
      const old = verify((await tx.get(ref)).data());
      tx.set(ref, row);
      return old;
    });
  }
  return transaction(async (connection) => {
    const [found] = await connection.execute('SELECT * FROM payslips WHERE id=:id FOR UPDATE', {
      id: row.id,
    });
    const old = verify(found[0]);
    const columns = Object.keys(row);
    await connection.execute(
      `INSERT INTO payslips (${columns.join(',')}) VALUES (${columns.map((c) => `:${c}`).join(',')})
      ON DUPLICATE KEY UPDATE ${columns
        .filter((c) => c !== 'id')
        .map((c) => `${c}=VALUES(${c})`)
        .join(',')}`,
      row,
    );
    return old;
  });
}

/** Removes a payslip and returns it, or undefined if there was none. */
export async function deletePayslip(id: string): Promise<Payslip | undefined> {
  if (fs()) {
    const ref = firestore().collection('payslips').doc(id);
    return firestore().runTransaction(async (tx) => {
      const row = (await tx.get(ref)).data() as Payslip | undefined;
      if (row) tx.delete(ref);
      return row;
    });
  }
  return transaction(async (connection) => {
    const [found] = await connection.execute('SELECT * FROM payslips WHERE id=:id FOR UPDATE', {
      id,
    });
    if (found[0]) await connection.execute('DELETE FROM payslips WHERE id=:id', { id });
    return found[0];
  });
}

/** Publishes the drafts that were on screen (same file, by version) and returns them. */
export async function publishPayslips(
  month: string,
  seen: { id: string; version: string }[],
): Promise<Payslip[]> {
  const versions = new Map(seen.map((s) => [s.id, s.version]));
  const ready = (rows: Payslip[]) =>
    rows.filter((p) => p.status === 'DRAFT' && versions.get(p.id) === p.version);
  const published_at = utcNow();
  if (fs()) {
    const collection = firestore().collection('payslips');
    return firestore().runTransaction(async (tx) => {
      const rows = ready(docs(await tx.get(collection.where('month', '==', month))));
      for (const p of rows) tx.update(collection.doc(p.id), { status: 'PUBLISHED', published_at });
      return rows;
    });
  }
  return transaction(async (connection) => {
    const [found] = await connection.execute(
      'SELECT * FROM payslips WHERE month=:month FOR UPDATE',
      { month },
    );
    const rows = ready(found);
    for (const p of rows)
      await connection.execute(
        `UPDATE payslips SET status='PUBLISHED',published_at=:published_at WHERE id=:id`,
        { id: p.id, published_at },
      );
    return rows;
  });
}
