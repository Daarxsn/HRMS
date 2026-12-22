// Firestore connection, used only when DATA_BACKEND=firestore.
//
// Locally, set FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 and FIREBASE_PROJECT_ID=demo-hrms: the Admin
// SDK then talks to the emulator and needs no credentials. In production, set FIREBASE_PROJECT_ID
// and FIREBASE_SERVICE_ACCOUNT to the service-account JSON (one line, as Vercel stores it).
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

// A misspelt value must not quietly fall back to MySQL.
if (!['', 'mysql', 'firestore'].includes(process.env.DATA_BACKEND || ''))
  throw new Error('DATA_BACKEND must be mysql or firestore.');
export const dataBackend: 'mysql' | 'firestore' =
  process.env.DATA_BACKEND === 'firestore' ? 'firestore' : 'mysql';

let instance: Firestore | null = null;

export function firestore(): Firestore {
  if (instance) return instance;
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error('FIREBASE_PROJECT_ID is required when DATA_BACKEND=firestore.');
  if (!getApps().length) {
    const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!serviceAccount && !process.env.FIRESTORE_EMULATOR_HOST)
      throw new Error(
        'FIREBASE_SERVICE_ACCOUNT is required when DATA_BACKEND=firestore outside the emulator.',
      );
    initializeApp(
      serviceAccount ? { projectId, credential: cert(JSON.parse(serviceAccount)) } : { projectId },
    );
  }
  instance = getFirestore();
  instance.settings({ ignoreUndefinedProperties: true });
  return instance;
}

/**
 * Timestamps are stored exactly as MySQL returns them today ('YYYY-MM-DD HH:MM:SS', UTC), so every
 * route and the frontend see identical values whichever backend is active. The format also sorts
 * correctly as a string, which keeps range queries simple.
 */
export function utcNow(offsetMs = 0): string {
  return new Date(Date.now() + offsetMs).toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * MySQL refreshes `updated_at` itself (ON UPDATE CURRENT_TIMESTAMP) on 13 tables; Firestore does
 * nothing automatically. Every Firestore update to one of those tables must go through this, or
 * the column silently stops moving.
 */
const TABLES_WITH_UPDATED_AT = new Set([
  // Read from information_schema (extra LIKE '%on update%'), not guessed.
  'attendance_records',
  'company_assets',
  'company_policies',
  'confidential_grievances',
  'email_outbox',
  'employee_documents',
  'employee_emergency_contacts',
  'employees',
  'learning_allowances',
  'leave_encashments',
  'onboarding_tasks',
  'separation_cases',
  'system_settings',
]);
export function stamped<T extends Record<string, unknown>>(table: string, update: T): T {
  return TABLES_WITH_UPDATED_AT.has(table) ? { ...update, updated_at: utcNow() } : update;
}

/** A moment as MySQL stores it in a DATETIME column: UTC, rounded (not cut) to the nearest second. */
export function toUtcDateTime(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const ms = Math.round(new Date(value).getTime() / 1000) * 1000;
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

export function parseUtc(value: unknown): number {
  return Date.parse(String(value || '').replace(' ', 'T') + 'Z');
}

/**
 * MySQL's unique constraints, which Firestore does not have. Read from information_schema
 * (non_unique = 0, excluding primary keys). Each becomes a guard document in `_unique`, created in
 * the same transaction as the row it protects; Firestore's `create` fails if the guard already
 * exists, which is what makes a duplicate impossible rather than merely unlikely.
 *
 * As in MySQL, a NULL in any column means the row is not constrained (that is how
 * wfh_requests.active_request_date limits only PENDING and APPROVED requests).
 *
 * Every code path that writes one of these tables must keep its guard in step: create it on
 * insert, and move or delete it when a constrained column changes or the row is deleted.
 */
export const UNIQUE_CONSTRAINTS: Record<string, { table: string; columns: string[] }> = {
  uq_attendance_employee_date: {
    table: 'attendance_records',
    columns: ['employee_id', 'attendance_date'],
  },
  uq_birthday_pass: { table: 'birthday_passes', columns: ['employee_id', 'pass_date'] },
  company_assets_asset_tag: { table: 'company_assets', columns: ['asset_tag'] },
  confidential_grievances_reference_code: {
    table: 'confidential_grievances',
    columns: ['reference_code'],
  },
  uq_email_outbox_dedupe_key: { table: 'email_outbox', columns: ['dedupe_key'] },
  uq_schedule_exception: {
    table: 'employee_schedule_exceptions',
    columns: ['employee_id', 'exception_date'],
  },
  // employee_sessions.session_token_hash is deliberately not guarded: it is a SHA-256 of a random
  // UUID, so a collision is not a realistic failure, and a guard would cost a write per sign-in.
  employees_email: { table: 'employees', columns: ['email'] },
  employees_employee_code: { table: 'employees', columns: ['employee_code'] },
  employees_google_subject: { table: 'employees', columns: ['google_subject'] },
  uq_policy_employee_ack: {
    table: 'policy_acknowledgements',
    columns: ['policy_id', 'employee_id'],
  },
  uq_qr_employee_event: {
    table: 'qr_challenge_uses',
    columns: ['challenge_id', 'employee_id', 'event_type'],
  },
  qr_challenges_token_hash: { table: 'qr_challenges', columns: ['token_hash'] },
  uq_wfh_active_employee_day: {
    table: 'wfh_requests',
    columns: ['employee_id', 'active_request_date'],
  },
};

/** The guard document for a constraint and a row, or null when the row is unconstrained (a NULL). */
export function uniqueGuard(constraint: string, row: Record<string, unknown>) {
  const spec = UNIQUE_CONSTRAINTS[constraint];
  if (!spec) throw new Error(`Unknown unique constraint ${constraint}`);
  const values = spec.columns.map((c) => row[c]);
  if (values.some((v) => v === null || v === undefined)) return null;
  // MySQL compares these columns case-insensitively (utf8mb4_0900_ai_ci), so the guard does too.
  const key = values.map((v) => encodeURIComponent(String(v).toLowerCase())).join('__');
  return firestore().collection('_unique').doc(`${constraint}__${key}`);
}

/**
 * A lock document that serialises a group of transactions, standing in for MySQL's
 * SELECT ... FOR UPDATE on a parent row. Every transaction in the group reads it first and writes
 * it last; Firestore then guarantees two of them cannot both commit from the same snapshot.
 */
export function lockRef(name: string) {
  return firestore().collection('_locks').doc(name);
}

/**
 * One cheap read, for the health endpoints. The SDK retries an unreachable server for a minute, so
 * this gives up after `timeoutMs`: a health check must answer, not hang.
 */
export async function pingFirestore(timeoutMs = 5000): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      firestore().collection('_health').doc('ping').get(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Firestore did not respond.')), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
