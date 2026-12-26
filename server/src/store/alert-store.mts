// Database operations behind phone alerts (phone-alerts.mts) and timed reminders (reminders.mts).
import { query } from '../db.mts';
import { dataBackend, firestore, utcNow } from './firestore.mts';

const fs = () => dataBackend === 'firestore';
/** More than anyone uses; turning alerts on somewhere else lets the oldest go. */
const MOST_DEVICES = 8;

export type PushDevice = {
  id: string;
  employee_id: string;
  session_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

const devices = () => firestore().collection('push_devices');

export async function listDeviceIds(employeeId: string): Promise<string[]> {
  if (fs())
    return (await devices().where('employee_id', '==', employeeId).get()).docs.map((d) => d.id);
  const rows = await query('SELECT id FROM push_devices WHERE employee_id=:employeeId', {
    employeeId,
  });
  return rows.map((r: any) => r.id);
}

/** Saves a device. The same browser used by someone else becomes theirs, so it never serves two people. */
export async function saveDevice(device: PushDevice) {
  let mine: { id: string; created_at: string }[];
  if (fs()) {
    await devices()
      .doc(device.id)
      .set({ ...device, created_at: utcNow() });
    mine = (await devices().where('employee_id', '==', device.employee_id).get()).docs.map((d) => ({
      id: d.id,
      created_at: String((d.data() as any).created_at),
    }));
  } else {
    await query(
      `INSERT INTO push_devices (id,employee_id,session_id,endpoint,p256dh,auth,created_at)
      VALUES (:id,:employee_id,:session_id,:endpoint,:p256dh,:auth,UTC_TIMESTAMP())
      ON DUPLICATE KEY UPDATE employee_id=VALUES(employee_id),session_id=VALUES(session_id),
        p256dh=VALUES(p256dh),auth=VALUES(auth),created_at=VALUES(created_at)`,
      device,
    );
    mine = await query('SELECT id,created_at FROM push_devices WHERE employee_id=:id', {
      id: device.employee_id,
    });
  }
  const old = mine
    .filter((d) => d.id !== device.id)
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    .slice(MOST_DEVICES - 1);
  await removeDevices(old.map((d) => d.id));
}

/** Removes one of this person's own devices. Does nothing if it is not theirs. */
export async function removeOwnDevice(id: string, employeeId: string) {
  if (fs()) {
    const ref = devices().doc(id);
    if (((await ref.get()).data() as any)?.employee_id === employeeId) await ref.delete();
    return;
  }
  await query('DELETE FROM push_devices WHERE id=:id AND employee_id=:employeeId', {
    id,
    employeeId,
  });
}

export async function removeDevices(ids: string[]) {
  for (const id of ids) {
    if (fs()) await devices().doc(id).delete();
    else await query('DELETE FROM push_devices WHERE id=:id', { id });
  }
}

/**
 * The devices of these people. `live` is false once the person has left or the sign-in the device
 * was added from was ended (signed out here or everywhere, or a changed role). A sign-in that
 * simply ran out still counts: alerts are for people who do not have HRMS open.
 */
export async function listDevices(
  employeeIds: string[],
): Promise<(PushDevice & { live: boolean })[]> {
  const ids = [...new Set(employeeIds)];
  const found: (PushDevice & { live: boolean })[] = [];
  for (let i = 0; i < ids.length; i += 30) {
    const chunk = ids.slice(i, i + 30);
    if (!fs()) {
      const rows = await query(
        `SELECT d.id,d.employee_id,d.session_id,d.endpoint,d.p256dh,d.auth,
          (e.status='ACTIVE' AND s.id IS NOT NULL AND s.revoked_at IS NULL) AS live
        FROM push_devices d JOIN employees e ON e.id=d.employee_id
        LEFT JOIN employee_sessions s ON s.id=d.session_id
        WHERE d.employee_id IN (${chunk.map(() => '?').join(',')})`,
        chunk,
      );
      found.push(...rows.map((r: any) => ({ ...r, live: Number(r.live) === 1 })));
      continue;
    }
    const rows = (await devices().where('employee_id', 'in', chunk).get()).docs.map(
      (d) => d.data() as PushDevice,
    );
    if (!rows.length) continue;
    const db = firestore();
    const read = async (collection: string, keys: string[]) =>
      new Map(
        (
          await db.getAll(...[...new Set(keys)].map((key) => db.collection(collection).doc(key)))
        ).map((snap) => [snap.id, snap.data() as any]),
      );
    const [people, sessions] = await Promise.all([
      read(
        'employees',
        rows.map((r) => r.employee_id),
      ),
      read(
        'employee_sessions',
        rows.map((r) => r.session_id),
      ),
    ]);
    for (const row of rows) {
      const session = sessions.get(row.session_id);
      found.push({
        ...row,
        live:
          people.get(row.employee_id)?.status === 'ACTIVE' &&
          Boolean(session) &&
          !session.revoked_at,
      });
    }
  }
  return found;
}

// ---------------------------------------------------------------- timed reminders

/** Everyone still checked in for `date`, with the later start HR approved for them, if any. */
export async function listOpenShifts(
  date: string,
): Promise<{ employee_id: string; approved_start: string | null }[]> {
  if (fs()) {
    const db = firestore();
    const open = (
      await db
        .collection('attendance_records')
        .where('attendance_date', '==', date)
        .where('check_out_at', '==', null)
        .get()
    ).docs.map((d) => String((d.data() as any).employee_id));
    if (!open.length) return [];
    const starts = new Map(
      (
        await db
          .collection('employee_schedule_exceptions')
          .where('exception_date', '==', date)
          .get()
      ).docs.map((d) => {
        const row = d.data() as any;
        return [row.employee_id, row.approved_start_time ?? null];
      }),
    );
    return open.map((id) => ({ employee_id: id, approved_start: starts.get(id) ?? null }));
  }
  return query(
    `SELECT a.employee_id,x.approved_start_time AS approved_start FROM attendance_records a
    LEFT JOIN employee_schedule_exceptions x
      ON x.employee_id=a.employee_id AND x.exception_date=a.attendance_date
    WHERE a.attendance_date=:date AND a.check_out_at IS NULL`,
    { date },
  );
}

/** True the first time it is asked about a reminder on a day, false after that, even at the same moment. */
export async function claimReminder(id: string, day: string): Promise<boolean> {
  if (fs()) {
    const db = firestore();
    const ref = db.collection('reminders').doc(id);
    return db.runTransaction(async (tx) => {
      if (String(((await tx.get(ref)).data() as any)?.last_day || '') >= day) return false;
      tx.set(ref, { id, last_day: day });
      return true;
    });
  }
  const moved: any = await query(
    'UPDATE reminders SET last_day=:day WHERE id=:id AND last_day<:day',
    { id, day },
  );
  if (moved.affectedRows) return true;
  const added: any = await query('INSERT IGNORE INTO reminders (id,last_day) VALUES (:id,:day)', {
    id,
    day,
  });
  return Boolean(added.affectedRows);
}

/** Lets a reminder that could not be sent be tried again on the next run. */
export async function releaseReminder(id: string) {
  if (fs()) await firestore().collection('reminders').doc(id).delete();
  else await query('DELETE FROM reminders WHERE id=:id', { id });
}
