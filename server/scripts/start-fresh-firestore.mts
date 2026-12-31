// Starts an empty HRMS on Firestore, for when there is no MySQL database to copy: the default
// settings, holidays and policies, and the people listed in a CSV file. Also adds more people later.
//
//   node --experimental-strip-types scripts/start-fresh-firestore.mts staff.csv                  (check only)
//   node --experimental-strip-types scripts/start-fresh-firestore.mts staff.csv --to-production  (write)
//
// --attendance-from=2026-12-23 is the first day that counts for attendance; it is today if left out.
//
// The columns are explained in docs/FIREBASE-FRESH-START.md. Nothing is written unless the whole file
// is valid. Running it again is safe: it adds what is missing and never changes what is there.
//
// firestore-defaults.json is what the MySQL migrations create in an empty database.
import crypto from 'node:crypto';
import fs from 'node:fs';

process.env.DATA_BACKEND = 'firestore';
const { firestore, utcNow } = await import('../src/store/firestore.mts');
const { createEmployee } = await import('../src/store/admin-store.mts');
const { audit } = await import('../src/security.mts');
const { indiaDate, probationAfter } = await import('../src/policy.mts');
const { STANDARD_RULES } = await import('../src/rules.mts');
const { company } = await import('../src/company.mts');
const { startingData } = await import('./starting-data.mts');

const stop = (...lines: string[]): never => {
  console.error(lines.join('\n'));
  process.exit(2);
};
const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const unknown = args.filter(
  (a) =>
    a.startsWith('--') &&
    a !== '--to-production' &&
    a !== '--write' &&
    !a.startsWith('--attendance-from='),
);
if (!file || unknown.length)
  stop('Usage: start-fresh-firestore.mts <staff.csv> [--to-production]', ...unknown);
// --write is for the emulator only, so that a real project always needs the longer flag.
const toProduction = args.includes('--to-production');
const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
if (toProduction && emulator)
  stop(
    'FIRESTORE_EMULATOR_HOST is set, so this would not reach the real project. Remove it first.',
  );
if (args.includes('--write') && !emulator)
  stop('To write to the real project, use --to-production.');
const write = toProduction || args.includes('--write');
// What is written here (policies, office) is not changed by running this again, so nothing is assumed.
if (toProduction && !process.env.COMPANY_KEY?.trim())
  stop('Set COMPANY_KEY first: falchion, or the key of the company this database is for.');

const startArg = args.find((a) => a.startsWith('--attendance-from='))?.split('=')[1];
const attendanceFrom = startArg === undefined ? indiaDate() : parseDate(startArg);
if (!attendanceFrom) stop(`"${startArg}" is not a date like 2026-12-23.`);

/** CSV as Excel saves it: quoted fields may hold commas, line breaks and doubled quotes. */
function parseCsv(text: string): string[][] {
  const lines: string[][] = [];
  let line: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      line.push(field.trim());
      field = '';
    } else if (c === '\n') {
      lines.push([...line, field.trim()]);
      line = [];
      field = '';
    } else field += c;
  }
  lines.push([...line, field.trim()]);
  return lines.filter((l) => l.some(Boolean));
}

/** Accepts 2025-06-01, and 01-06-2025 or 01/06/2025 (day first), which Excel turns it into. */
function parseDate(value: string): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  const indian = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(value);
  const [y, m, d] = iso ? iso.slice(1) : indian ? [indian[3], indian[2], indian[1]] : [];
  if (!y) return null;
  const date = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const parsed = new Date(`${date}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date
    ? date
    : null;
}
const spoken = (date: string | null) =>
  date
    ? new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : '-';

const COLUMNS = [
  'employee_code',
  'full_name',
  'email',
  'role',
  'position',
  'department',
  'branch',
  'phone',
  'joined_on',
  'probation_end_date',
  'date_of_birth',
  'wfh_enabled',
  'earned_leave_balance',
  'works_as',
];
const REQUIRED = ['employee_code', 'full_name', 'email', 'role'];
const ROLES = ['SUPER_ADMIN', 'ADMIN', 'EMPLOYEE', 'INTERN'];
const defaults = startingData(
  JSON.parse(fs.readFileSync(new URL('./firestore-defaults.json', import.meta.url), 'utf8')),
);
console.log(`Company: ${company.name}`);
const ceiling = Number(defaults.settings.leave_el_max_carry_forward);
const today = new Date().toISOString().slice(0, 10);

const bytes = fs.readFileSync(file!);
let text = '';
try {
  text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); // also drops Excel's BOM
} catch {
  stop('The file is not UTF-8. In Excel, save it as "CSV UTF-8 (Comma delimited)".');
}
const [head = [], ...lines] = parseCsv(text);
const header = head.map((h) => h.toLowerCase());
const problems: string[] = [];
for (const c of REQUIRED) if (!header.includes(c)) problems.push(`The ${c} column is missing.`);
for (const h of header) if (!COLUMNS.includes(h)) problems.push(`Unknown column "${h}".`);
if (new Set(header).size !== header.length) problems.push('A column appears twice.');
if (problems.length) stop('Nothing was written.', ...problems);

const seen = new Map<string, number>();
const people = lines.map((cells, index) => {
  const n = index + 2;
  const r = Object.fromEntries(header.map((h, i) => [h, cells[i] || '']));
  const bad = (message: string) =>
    problems.push(`Row ${n} (${r.full_name || 'no name'}): ${message}`);
  if (cells.length > header.length) bad('has more cells than there are columns.');
  for (const c of REQUIRED) if (!r[c]) bad(`${c} is empty.`);
  const text = (c: string, min: number, max: number, fallback = '') => {
    const value = r[c] || fallback;
    if (value && (value.length < min || value.length > max))
      bad(`${c} must be ${min} to ${max} characters.`);
    return value;
  };
  const date = (c: string) => {
    if (!r[c]) return null;
    const value = parseDate(r[c]);
    if (!value) bad(`${c} "${r[c]}" is not a date like 2025-06-01.`);
    return value;
  };
  const email = r.email.toLowerCase();
  if (email && (!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email) || email.length > 254))
    bad(`"${r.email}" is not an email address.`);
  if (/@example\.(test|com)$/.test(email)) bad('is still an example row. Replace or delete it.');
  for (const [c, value] of [
    ['email', email],
    ['employee_code', r.employee_code.toLowerCase()],
  ]) {
    if (!value) continue;
    const first = seen.get(`${c}:${value}`);
    if (first) bad(`has the same ${c} as row ${first}.`);
    else seen.set(`${c}:${value}`, n);
  }
  const role = r.role.toUpperCase().replace(/[\s-]+/g, '_');
  if (role && !ROLES.includes(role)) bad(`role must be one of ${ROLES.join(', ')}.`);
  // Empty means the person enters it themselves the first time they sign in.
  const joined = date('joined_on');
  const givenProbation = date('probation_end_date');
  const birth = date('date_of_birth');
  if (givenProbation && joined && givenProbation < joined)
    bad('probation_end_date is before joined_on.');
  if (birth && birth >= (joined || today)) bad('date_of_birth is not before joined_on.');
  // The same default as adding someone on the Team screen. Nobody has saved other rules yet.
  let probation = givenProbation;
  if (!probation && joined)
    probation = probationAfter(joined, [{ from: '2000-01-01', rules: STANDARD_RULES }]);
  const wfh = (r.wfh_enabled || 'no').toLowerCase();
  if (!['yes', 'no', 'true', 'false'].includes(wfh)) bad('wfh_enabled must be yes or no.');
  const phone = text('phone', 1, 32);
  if (/e\+/i.test(phone))
    bad(`phone "${phone}" was shortened by Excel. Format the column as Text.`);
  const leave = Number(r.earned_leave_balance || 0);
  if (!Number.isFinite(leave) || leave < 0 || leave > ceiling || !Number.isInteger(leave * 2))
    bad(`earned_leave_balance must be 0 to ${ceiling}, in whole or half days.`);
  if (role === 'INTERN' && leave > 0) bad('interns have no Earned Leave. Leave the balance empty.');
  // Administrators check in and take leave like everyone else, unless this says NONE.
  const isAdministrator = ['SUPER_ADMIN', 'ADMIN'].includes(role);
  const works = (r.works_as || '').toUpperCase() || (isAdministrator ? 'EMPLOYEE' : null);
  if (works && !['EMPLOYEE', 'INTERN', 'NONE'].includes(works))
    bad('works_as must be EMPLOYEE, INTERN, NONE or empty.');
  else if (works && !isAdministrator) bad('works_as is only for administrators. Leave it empty.');
  if (works === 'INTERN' && leave > 0)
    bad('interns have no Earned Leave. Leave the balance empty.');
  const position = text('position', 2, 120, 'Employee');
  return {
    code: text('employee_code', 2, 24),
    name: text('full_name', 2, 120),
    email,
    role,
    position,
    department: text('department', 2, 120, 'General'),
    branch: text('branch', 2, 100, company.city),
    phone: phone || null,
    joined,
    probation,
    birth,
    wfh: wfh === 'yes' || wfh === 'true',
    leave,
    worksAs: works === 'NONE' ? null : works,
  };
});
if (!people.length) problems.push('The file has no people in it.');
if (problems.length) stop('Nothing was written. Fix these and run it again:', ...problems);

console.table(
  people.map((p) => ({
    code: p.code,
    name: p.name,
    email: p.email,
    role: p.role,
    'attendance as':
      p.worksAs || (['EMPLOYEE', 'INTERN'].includes(p.role) ? p.role : 'not tracked'),
    joined: p.joined ? spoken(p.joined) : 'asked at sign-in',
    'probation ends': spoken(p.probation),
    born: spoken(p.birth),
    WFH: p.wfh ? 'yes' : 'no',
    EL: p.leave,
  })),
);
console.log(`Attendance counts from ${spoken(attendanceFrom)}.`);
if (!write) {
  if (!people.some((p) => p.role === 'SUPER_ADMIN'))
    console.log('Note: a new HRMS needs at least one SUPER_ADMIN in this list.');
  console.log(
    `The file is valid: ${people.length} people. Check the dates above. Nothing has been written.`,
  );
  process.exit(0);
}

const db = firestore();
const existing = (await db.collection('employees').get()).docs.map((d) => d.data());
const byEmail = new Map(existing.map((e) => [e.email_lower, e]));
const byCode = new Map(existing.map((e) => [String(e.employee_code).toLowerCase(), e]));
for (const p of people) {
  const sameCode = byCode.get(p.code.toLowerCase());
  if (sameCode && sameCode.email_lower !== p.email)
    problems.push(`${p.name}: employee code ${p.code} already belongs to ${sameCode.full_name}.`);
}
const waiting = people
  .filter((p) => !byEmail.has(p.email))
  .map((p) => ({ ...p, id: crypto.randomUUID() }));
const admin =
  existing.find((e) => e.role === 'SUPER_ADMIN' && e.status === 'ACTIVE') ||
  waiting.find((p) => p.role === 'SUPER_ADMIN');
if (!admin)
  problems.push(
    'Nobody is a SUPER_ADMIN, so no one could manage the HRMS. Give one person that role.',
  );
if (problems.length) stop('Nothing was written.', ...problems);

// Settings first: the leave rules must be in place before anyone can sign in. The transaction only
// creates what is missing, so settings that HR has changed since are left alone.
const now = utcNow();
const wanted: Array<[string, string, Record<string, unknown>]> = [
  ...Object.entries(defaults.settings).map(([key, value]): [string, string, any] => [
    'system_settings',
    key,
    { setting_key: key, setting_value: value, updated_by: null, updated_at: now },
  ]),
  ...defaults.holidays.map((h: any) => [
    'company_holidays',
    h.holiday_date,
    { ...h, created_by: null, created_at: now },
  ]),
  ...defaults.policies.map((p: any) => [
    'company_policies',
    p.id,
    { ...p, published_at: now, created_at: now, updated_at: now },
  ]),
];
// The leave taken in 2026 is not in the new database, so counting that year's Earned Leave would give
// everyone too much. It is counted from 2027, on top of the balances in the file (31 December 2026).
const from = wanted.find(([, key]) => key === 'leave_el_carry_from_year')!;
from[2].setting_value = '2027';
// Attendance before the HRMS went live is not in the database either, so those days are not absences.
wanted.push([
  'system_settings',
  'attendance_starts_on',
  {
    setting_key: 'attendance_starts_on',
    setting_value: attendanceFrom,
    updated_by: null,
    updated_at: now,
  },
]);
const added = await db.runTransaction(async (tx) => {
  const refs = wanted.map(([table, key]) => db.collection(table).doc(key));
  const found = await tx.getAll(...refs);
  const missing = refs.flatMap((ref, i) => (found[i].exists ? [] : [{ ref, doc: wanted[i][2] }]));
  for (const { ref, doc } of missing) tx.create(ref, doc);
  return missing.length;
});
console.log(`Defaults: ${added} added, ${wanted.length - added} already there.`);

// The administrator goes first, because every other record names them as its creator.
waiting.sort((a, b) => Number(b.id === admin!.id) - Number(a.id === admin!.id));
for (const p of waiting) {
  await createEmployee({
    ...p,
    title: p.position,
    history: { title: p.position, notes: 'Added from the staff list.' },
    tasks: [], // They already work here; onboarding tasks are for new joiners.
    actorId: admin!.id,
    dateOfBirth: p.birth,
    openingLeave: p.leave,
    worksAs: p.worksAs,
  });
  await audit({
    actorId: admin!.id,
    action: 'EMPLOYEE_CREATED',
    entityType: 'employee',
    entityId: p.id,
    details: { employee_code: p.code, role: p.role, source: 'staff list' },
  });
  console.log(`added  ${p.code}  ${p.name}`);
}
const total = (await db.collection('employees').count().get()).data().count;
console.log(
  `Done: ${waiting.length} added, ${people.length - waiting.length} already there. The HRMS now has ${total} people.`,
);
process.exit(0);
