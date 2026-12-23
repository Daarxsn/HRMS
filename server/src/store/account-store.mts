// Database operations behind routes/account.mts: the signed-in employee's own profile, profile
// photo and notifications. Each has a MySQL and a Firestore implementation; see auth-store.mts.
import crypto from 'node:crypto';
import { query, transaction } from '../db.mts';
import { dataBackend, firestore, utcNow, stamped } from './firestore.mts';

const fs = () => dataBackend === 'firestore';

type Photo = { key: string; contentType: string; filename: string };

export async function getProfilePhoto(employeeId: string) {
  if (fs()) {
    const snap = await firestore().collection('employees').doc(employeeId).get();
    const e: any = snap.data() || {};
    return {
      profile_photo_key: e.profile_photo_key ?? null,
      profile_photo_content_type: e.profile_photo_content_type ?? null,
      profile_photo_filename: e.profile_photo_filename ?? null,
    };
  }
  const rows = await query(
    'SELECT profile_photo_key, profile_photo_content_type, profile_photo_filename FROM employees WHERE id=:id LIMIT 1',
    { id: employeeId },
  );
  return rows[0] || null;
}

/**
 * Replaces (or, with null, clears) the employee's profile photo and returns the key it replaced,
 * so the caller can delete the old file. Atomic on both backends: two uploads at once cannot both
 * read the same "previous" key and leave one file orphaned. The MySQL route used to issue
 * SELECT ... FOR UPDATE outside a transaction, where the lock is released immediately.
 */
export async function swapProfilePhoto(employeeId: string, photo: Photo | null) {
  const fields = {
    profile_photo_key: photo?.key ?? null,
    profile_photo_content_type: photo?.contentType ?? null,
    profile_photo_filename: photo?.filename ?? null,
  };
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const ref = db.collection('employees').doc(employeeId);
      const previous = ((await tx.get(ref)).data() as any)?.profile_photo_key ?? null;
      tx.update(ref, stamped('employees', fields));
      return previous as string | null;
    });
  }
  return transaction(async (connection) => {
    const [rows]: any = await connection.execute(
      'SELECT profile_photo_key FROM employees WHERE id=:id FOR UPDATE',
      { id: employeeId },
    );
    await connection.execute(
      'UPDATE employees SET profile_photo_key=:key, profile_photo_content_type=:type, profile_photo_filename=:filename WHERE id=:id',
      {
        key: fields.profile_photo_key,
        type: fields.profile_photo_content_type,
        filename: fields.profile_photo_filename,
        id: employeeId,
      },
    );
    return (rows[0]?.profile_photo_key ?? null) as string | null;
  });
}

export async function getManagerName(employeeId: string): Promise<string | null> {
  if (fs()) {
    const db = firestore();
    const managerId = ((await db.collection('employees').doc(employeeId).get()).data() as any)
      ?.reporting_manager_id;
    if (!managerId) return null;
    return (
      ((await db.collection('employees').doc(String(managerId)).get()).data() as any)?.full_name ??
      null
    );
  }
  const rows = await query(
    `SELECT full_name FROM employees WHERE id=(SELECT reporting_manager_id FROM employees WHERE id=:id)`,
    { id: employeeId },
  );
  return rows[0]?.full_name || null;
}

/**
 * Records the details a person enters at first sign-in, with their joining record, all or nothing.
 * Returns false, changing nothing, if their joining date is already there. A probation end date or
 * Earned Leave balance that HR has already set is kept.
 */
export async function saveOwnDetails(
  employeeId: string,
  d: {
    phone: string | null | undefined;
    joined: string;
    probation: string;
    openingLeave: (probation: string) => number;
  },
): Promise<boolean> {
  const decide = (e: any) => {
    const probation = e.probation_end_date
      ? String(e.probation_end_date).slice(0, 10)
      : d.probation;
    return {
      joined_on: d.joined,
      probation_end_date: probation,
      el_opening_balance: (Number(e.el_opening_balance || 0) || d.openingLeave(probation)).toFixed(
        2,
      ),
      ...(d.phone === undefined ? {} : { phone: d.phone }),
    };
  };
  const history = (e: any) => ({
    id: crypto.randomUUID(),
    employee_id: employeeId,
    event_type: 'JOINED',
    effective_date: d.joined,
    title: e.title ?? null,
    department: e.department ?? null,
    branch: e.branch ?? null,
    notes: 'Joining date entered by the employee.',
    created_by: employeeId,
  });
  if (fs()) {
    const db = firestore();
    return db.runTransaction(async (tx) => {
      const ref = db.collection('employees').doc(employeeId);
      const e: any = (await tx.get(ref)).data();
      if (!e || e.joined_on) return false;
      const record = history(e);
      tx.update(ref, stamped('employees', decide(e)));
      tx.create(db.collection('employment_history').doc(record.id), {
        ...record,
        created_at: utcNow(),
      });
      return true;
    });
  }
  return transaction(async (connection) => {
    const [rows]: any = await connection.execute(
      'SELECT joined_on,probation_end_date,el_opening_balance,title,department,branch FROM employees WHERE id=? FOR UPDATE',
      [employeeId],
    );
    if (!rows[0] || rows[0].joined_on) return false;
    const update = decide(rows[0]);
    await connection.execute(
      `UPDATE employees SET ${Object.keys(update)
        .map((column) => `${column}=?`)
        .join(',')} WHERE id=?`,
      [...Object.values(update), employeeId],
    );
    const record = history(rows[0]);
    await connection.execute(
      `INSERT INTO employment_history (${Object.keys(record).join(',')}) VALUES (?,?,?,?,?,?,?,?,?)`,
      Object.values(record),
    );
    return true;
  });
}

export async function updatePhone(employeeId: string, phone: string | null) {
  if (fs()) {
    await firestore()
      .collection('employees')
      .doc(employeeId)
      .update(stamped('employees', { phone }));
    return;
  }
  await query('UPDATE employees SET phone=:phone WHERE id=:id', { phone, id: employeeId });
}

/** The 50 most recent notifications, newest first. Needs the (employee_id, created_at desc) index. */
export async function listNotifications(employeeId: string) {
  if (fs()) {
    const snap = await firestore()
      .collection('notifications')
      .where('employee_id', '==', employeeId)
      .orderBy('created_at', 'desc')
      .limit(50)
      .get();
    return snap.docs.map((d) => {
      const n: any = d.data();
      return {
        id: d.id,
        title: n.title,
        body: n.body,
        kind: n.kind,
        entity_json: n.entity_json ?? null,
        read_at: n.read_at ?? null,
        created_at: n.created_at,
      };
    });
  }
  return query(
    `SELECT id,title,body,kind,entity_json,read_at,created_at FROM notifications WHERE employee_id=:employee ORDER BY created_at DESC, id DESC LIMIT 50`,
    { employee: employeeId },
  );
}

/** How many unread notifications someone has. One read on Firestore, so the bell can poll it. */
export async function countUnreadNotifications(employeeId: string): Promise<number> {
  if (fs())
    return (
      await firestore()
        .collection('notifications')
        .where('employee_id', '==', employeeId)
        .where('read_at', '==', null)
        .count()
        .get()
    ).data().count;
  const rows = await query(
    'SELECT COUNT(*) AS unread FROM notifications WHERE employee_id=:employee AND read_at IS NULL',
    { employee: employeeId },
  );
  return Number(rows[0].unread);
}

/** Marks one notification read, only if it belongs to this employee. Keeps the first read time. */
export async function markNotificationRead(id: string, employeeId: string) {
  if (fs()) {
    const db = firestore();
    await db.runTransaction(async (tx) => {
      const ref = db.collection('notifications').doc(String(id));
      const snap = await tx.get(ref);
      const n: any = snap.data();
      if (!snap.exists || n.employee_id !== employeeId || n.read_at) return;
      tx.update(ref, { read_at: utcNow() });
    });
    return;
  }
  await query(
    'UPDATE notifications SET read_at=COALESCE(read_at,UTC_TIMESTAMP()) WHERE id=:id AND employee_id=:employee',
    { id, employee: employeeId },
  );
}

export async function markAllNotificationsRead(employeeId: string) {
  if (fs()) {
    const db = firestore();
    const snap = await db
      .collection('notifications')
      .where('employee_id', '==', employeeId)
      .where('read_at', '==', null)
      .get();
    const now = utcNow();
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = db.batch();
      for (const doc of snap.docs.slice(i, i + 400)) batch.update(doc.ref, { read_at: now });
      await batch.commit();
    }
    return;
  }
  await query(
    'UPDATE notifications SET read_at=UTC_TIMESTAMP() WHERE employee_id=:employee AND read_at IS NULL',
    { employee: employeeId },
  );
}
