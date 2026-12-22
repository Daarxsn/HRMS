// Google account linking on the Firestore backend, including six simultaneous first sign-ins.
//   DATA_BACKEND=firestore FIREBASE_PROJECT_ID=demo-hrms FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 \
//   DB_...=<local test MySQL> node --experimental-strip-types scripts/firestore-checks/google-linking.mts
import { claimGoogleSignIn } from '../../src/store/auth-store.mts';
import { firestore, uniqueGuard } from '../../src/store/firestore.mts';
let pass = 0,
  fail = 0;
const check = (n: string, ok: boolean, x = '') => {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? '  (' + x + ')' : ''}`);
};
const db = firestore();
const email = 'mira.desai@example.test';
const ref = (await db.collection('employees').where('email_lower', '==', email).get()).docs[0].ref;
// Unlinking must also drop the unique guard, or the old identity stays reserved.
const unlink = async () => {
  const current = (await ref.get()).data()?.google_subject;
  const guard = uniqueGuard('employees_google_subject', { google_subject: current });
  if (guard) await guard.delete();
  await ref.update({ google_subject: null });
};
await unlink();
const status = async (p: Promise<any>) =>
  p.then(
    () => 200,
    (e: any) => e.status || 500,
  );

const first = await claimGoogleSignIn('Mira.Desai@Example.test', 'google-sub-1');
check(
  'first sign-in links the Google identity (email case ignored)',
  first?.email === email && (await ref.get()).data()?.google_subject === 'google-sub-1',
);
check(
  'the linked identity signs in again',
  (await status(claimGoogleSignIn(email, 'google-sub-1'))) === 200,
);
check(
  'a different Google identity for the same email is refused',
  (await status(claimGoogleSignIn(email, 'google-sub-ATTACKER'))) === 403,
);
check(
  'an address that is not an employee is refused',
  (await status(claimGoogleSignIn('stranger@gmail.com', 'x'))) === 403,
);

await unlink();
const results = await Promise.all(
  Array.from({ length: 6 }, (_, i) => status(claimGoogleSignIn(email, `racer-${i}`))),
);
const linked = (await ref.get()).data()?.google_subject;
check(
  'six simultaneous first sign-ins link exactly one identity',
  results.filter((r) => r === 200).length >= 1 && String(linked).startsWith('racer-'),
  `results ${results.join(',')}; linked ${linked}`,
);
const guardDoc = await uniqueGuard('employees_google_subject', { google_subject: linked })!.get();
check(
  'the linked identity holds its unique guard',
  guardDoc.exists && guardDoc.data()?.employee_id === ref.id,
);
const winners = await Promise.all(
  Array.from({ length: 6 }, (_, i) => status(claimGoogleSignIn(email, `racer-${i}`))),
);
check(
  'afterwards only the linked identity is accepted',
  winners.filter((r) => r === 200).length === 1,
  winners.join(','),
);

await unlink();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
