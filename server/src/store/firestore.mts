// Firestore connection, used only when DATA_BACKEND=firestore.
//
// Locally, set FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 and FIREBASE_PROJECT_ID=demo-hrms: the Admin
// SDK then talks to the emulator and needs no credentials. In production, set FIREBASE_PROJECT_ID
// and FIREBASE_SERVICE_ACCOUNT to the service-account JSON (one line, as Vercel stores it).
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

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

export function parseUtc(value: unknown): number {
  return Date.parse(String(value || '').replace(' ', 'T') + 'Z');
}
