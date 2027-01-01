import { addressesIn, companyFrom, isAddress, isFalchion } from './company.mts';

export function assertProductionConfiguration(env: NodeJS.ProcessEnv): void {
  if (env.NODE_ENV !== 'production') return;
  companyFrom(env);
  if (!env.JWT_SECRET || Buffer.byteLength(env.JWT_SECRET) < 32) {
    throw new Error('Set a private JWT_SECRET of at least 32 bytes in production.');
  }
  if (!env.APP_ORIGIN) {
    throw new Error('Set APP_ORIGIN to the exact production portal origin.');
  }
  if (!env.GOOGLE_CLIENT_ID) {
    throw new Error('Set GOOGLE_CLIENT_ID in production.');
  }
  // Without it, HR would get no emails and nobody would notice.
  const hrEmails = addressesIn(env.HR_NOTIFICATION_EMAIL);
  if (!isFalchion && !(hrEmails.length && hrEmails.every(isAddress)))
    throw new Error('Set HR_NOTIFICATION_EMAIL to the address that gets HR emails.');
  if (!isFalchion && env.DATA_BACKEND !== 'firestore')
    throw new Error(
      'Set DATA_BACKEND=firestore: the MySQL migrations write the policies and office of another company.',
    );
  // On MySQL, db.mts checks the DB_* settings.
  if (env.DATA_BACKEND === 'firestore') assertFirebaseConfiguration(env);
}

// The messages never quote the credentials: startup errors end up in the deployment logs.
function assertFirebaseConfiguration(env: NodeJS.ProcessEnv): void {
  if (env.FIRESTORE_EMULATOR_HOST)
    throw new Error('Remove FIRESTORE_EMULATOR_HOST in production: it is for local testing.');
  if (!env.FIREBASE_PROJECT_ID) throw new Error('Set FIREBASE_PROJECT_ID in production.');
  if (!env.FIREBASE_SERVICE_ACCOUNT) throw new Error('Set FIREBASE_SERVICE_ACCOUNT in production.');
  let account: any;
  try {
    account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  } catch {
    account = null;
  }
  if (!account?.project_id || !account.client_email || !account.private_key)
    throw new Error(
      'FIREBASE_SERVICE_ACCOUNT must be the whole service-account JSON file from the Firebase console.',
    );
  if (account.project_id !== env.FIREBASE_PROJECT_ID)
    throw new Error(
      'FIREBASE_SERVICE_ACCOUNT belongs to a different project than FIREBASE_PROJECT_ID.',
    );
}
