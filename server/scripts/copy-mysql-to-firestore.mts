// Copies tables from the MySQL database configured by DB_* into Firestore, one document per row.
//
//   node --experimental-strip-types scripts/copy-mysql-to-firestore.mts employees employee_sessions
//   node --experimental-strip-types scripts/copy-mysql-to-firestore.mts --all
//
// Values are copied exactly as the app reads them from MySQL (dates as 'YYYY-MM-DD HH:MM:SS' strings),
// so routes behave identically on either backend. Re-running overwrites documents with the same id,
// so it is safe to repeat until
// people are using the Firestore version; after that it would undo their changes.
//
// Safety: refuses to write anywhere but the emulator unless --to-production is passed, because the
// target is whatever FIREBASE_PROJECT_ID names and a wrong project would be overwritten silently. Even
// then it refuses a project that already has employees, unless --overwrite is passed too.
import { query, pool } from '../src/db.mts';
import { firestore, UNIQUE_CONSTRAINTS, uniqueGuard } from '../src/store/firestore.mts';

const args = process.argv.slice(2);
const toProduction = args.includes('--to-production');
if (!process.env.FIRESTORE_EMULATOR_HOST && !toProduction) {
  console.error(
    'Refusing to write: FIRESTORE_EMULATOR_HOST is not set. Pass --to-production to write to the real project.',
  );
  process.exit(2);
}

// Each document id is the row's primary key, read from MySQL itself rather than assumed to be `id`
// (company_holidays is keyed by holiday_date, system_settings by setting_key). Composite keys join
// with '__'. A table with no primary key cannot be copied safely and stops the run.
const primaryKeys = new Map<string, string[]>();
for (const r of await query(
  `SELECT table_name AS t, column_name AS c FROM information_schema.key_column_usage
   WHERE table_schema = DATABASE() AND constraint_name = 'PRIMARY' ORDER BY table_name, ordinal_position`,
)) {
  primaryKeys.set(r.t, [...(primaryKeys.get(r.t) || []), r.c]);
}

const all = args.includes('--all');
const tables = all
  ? (
      await query(
        `SELECT table_name AS name FROM information_schema.tables
         WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' AND table_name <> 'schema_migrations'
         ORDER BY table_name`,
      )
    ).map((r: any) => r.name)
  : args.filter((a) => !a.startsWith('--'));

if (!tables.length) {
  console.error('Name the tables to copy, or pass --all.');
  process.exit(2);
}

const db = firestore();
if (
  toProduction &&
  !args.includes('--overwrite') &&
  !(await db.collection('employees').limit(1).get()).empty
) {
  console.error(
    'Refusing to write: this project already has employees, and copying would undo changes made since. If nobody is using it yet, pass --overwrite.',
  );
  process.exit(2);
}
if (toProduction && args.includes('--overwrite')) {
  const known = new Set((await query('SELECT id FROM employees')).map((r: any) => r.id));
  const others = (await db.collection('employees').select().get()).docs.filter(
    (d) => !known.has(d.id),
  );
  if (others.length) {
    console.error(
      `Refusing to write: ${others.length} employees in this project are not in the MySQL database, so people would end up in it twice. See "If the old data turns up" in docs/FIREBASE-FRESH-START.md.`,
    );
    process.exit(2);
  }
}
let failed = false;

for (const table of tables) {
  if (!/^[a-z_]+$/.test(table)) throw new Error(`Bad table name: ${table}`);
  const rows: any[] = await query(`SELECT * FROM \`${table}\``);
  const pk = primaryKeys.get(table);
  if (!pk?.length)
    throw new Error(`${table}: no primary key, so rows cannot be matched to documents`);
  const keyOf = (r: any) => pk.map((c) => String(r[c] ?? '')).join('__');
  let written = 0;
  for (let i = 0; i < rows.length; i += 400) {
    const batch = db.batch();
    for (const row of rows.slice(i, i + 400)) {
      const doc: any = {};
      for (const [k, v] of Object.entries(row)) {
        doc[k] = Buffer.isBuffer(v) ? v.toString('base64') : v === undefined ? null : v;
      }
      if (table === 'employees' && doc.email)
        doc.email_lower = String(doc.email).trim().toLowerCase();
      const key = keyOf(row);
      if (!key || key.split('__').some((part) => part === '' || part.includes('/')))
        throw new Error(`${table}: a row has an unusable key: ${key}`);
      batch.set(db.collection(table).doc(key), doc);
    }
    await batch.commit();
    written += Math.min(400, rows.length - i);
  }
  // Recreate the unique guard documents for this table, so the copy carries MySQL's constraints.
  let guards = 0;
  for (const [name, spec] of Object.entries(UNIQUE_CONSTRAINTS)) {
    if (spec.table !== table) continue;
    for (let i = 0; i < rows.length; i += 400) {
      const batch = db.batch();
      for (const row of rows.slice(i, i + 400)) {
        const ref = uniqueGuard(name, row);
        if (ref) {
          batch.set(ref, { table, id: keyOf(row) });
          guards += 1;
        }
      }
      await batch.commit();
    }
  }
  const count = (await db.collection(table).count().get()).data().count;
  const ok = count >= rows.length;
  if (!ok) failed = true;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${table.padEnd(32)} mysql=${rows.length} copied=${written} firestore=${count}${guards ? ` guards=${guards}` : ''}`,
  );
}

// The month summaries the reports read (store/attendance-months.mts) have no MySQL table: build them
// from the records and exits they summarise.
if (tables.includes('attendance_records')) {
  const rows: any[] = await query(
    `SELECT a.*, (SELECT COUNT(*) FROM temporary_exits x WHERE x.attendance_id = a.id) AS exit_count FROM attendance_records a`,
  );
  const months = new Map<string, any>();
  for (const row of rows) {
    const month = row.attendance_date.slice(0, 7);
    const id = `${row.employee_id}__${month}`;
    if (!months.has(id)) months.set(id, { employee_id: row.employee_id, month, days: {} });
    months.get(id).days[row.attendance_date] = row;
  }
  const entries = [...months];
  for (let i = 0; i < entries.length; i += 100) {
    const batch = db.batch();
    for (const [id, doc] of entries.slice(i, i + 100))
      batch.set(db.collection('attendance_months').doc(id), doc);
    await batch.commit();
  }
  console.log(`ok   attendance_months: ${rows.length} days in ${entries.length} summaries`);
}

await pool.end();
process.exit(failed ? 1 : 0);
