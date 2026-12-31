// Shared by admin.mjs and enterprise.mjs: runs the same assertions against either backend.
//   MySQL:     BACKEND=mysql API=http://127.0.0.1:3301/api DB_NAME=falchion_admin_check DB_PORT=3400 …
//   Firestore: BACKEND=firestore API=http://127.0.0.1:3201/api FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 …
// The checks create people and requests, so any MySQL database but a scratch copy is refused.
import { STANDARD_RULES } from '../../src/rules.mts';

export const BACKEND = process.env.BACKEND;
export const API = process.env.API;
const host = process.env.DB_HOST || '127.0.0.1';
export let db, sql;
if (BACKEND === 'firestore') {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Emulator only.');
  const { initializeApp } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  initializeApp({ projectId: 'demo-hrms' });
  db = getFirestore();
} else {
  if (!/admin_check/.test(process.env.DB_NAME || '') || !['127.0.0.1', 'localhost'].includes(host))
    throw new Error('Refusing: needs a local scratch database named *admin_check*.');
  const mysql = await import('mysql2/promise');
  sql = await mysql.createPool({
    host,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    dateStrings: true,
    timezone: 'Z',
  });
}
/** Changes a row directly, for states the API has no way to reach. */
export const patchRow = (table, id, fields) =>
  db
    ? db.collection(table).doc(id).update(fields)
    : sql.query(`UPDATE ${table} SET ? WHERE id=?`, [fields, id]);
/** Rows of a table where every given column equals its value. */
export async function rows(table, where) {
  if (db) {
    let q = db.collection(table);
    for (const [k, v] of Object.entries(where)) q = q.where(k, '==', v);
    return (await q.get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  }
  const keys = Object.keys(where);
  const [r] = await sql.query(
    `SELECT * FROM ${table} WHERE ${['1=1', ...keys.map((k) => `${k}=?`)].join(' AND ')}`,
    Object.values(where),
  );
  return r;
}
export const row = async (table, where) => (await rows(table, where))[0];

let pass = 0,
  fail = 0;
export const check = (name, ok, extra) => {
  ok ? pass++ : fail++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${name}${ok || extra === undefined ? '' : `  (${JSON.stringify(extra)?.slice(0, 260)})`}`,
  );
};
export const login = async (email) => {
  const r = await fetch(`${API}/auth/demo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  return r.ok ? (r.headers.get('set-cookie') || '').split(';')[0] : null;
};
export const call = async (cookie, method, path, body) => {
  const form = body instanceof FormData;
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { cookie, ...(form ? {} : { 'content-type': 'application/json' }) },
    body: form ? body : body ? JSON.stringify(body) : undefined,
  });
  const type = r.headers.get('content-type') || '';
  return {
    status: r.status,
    body: type.includes('json') ? await r.json().catch(() => ({})) : await r.arrayBuffer(),
  };
};
/** Saves or removes rules the way the page does: from the rules as they are now. */
const basis = async (who) => (await call(who, 'GET', '/rules')).body.basis;
export const saveRules = async (who, from, rules) =>
  call(who, 'PUT', '/rules', { from, rules, basis: await basis(who) });
export const removeRules = async (who, from) =>
  call(who, 'DELETE', `/rules/${from}?basis=${await basis(who)}`);
/**
 * Changes the company's rules at once, which the app itself refuses to do once anyone has checked in.
 * The calls at the end are there because saving a change makes the API read the rules again.
 */
export async function useRules(superAdmin, change) {
  const from = '2000-01-01';
  const rules = { ...STANDARD_RULES, ...change };
  const version = { effective_from: from, created_by: null, created_at: '2026-01-01 00:00:00' };
  if (db)
    await db
      .collection('company_rules')
      .doc(from)
      .set({ ...version, rules });
  else
    await sql.query('REPLACE INTO company_rules SET ?', {
      ...version,
      rules: JSON.stringify(rules),
    });
  if (!(await call(superAdmin, 'GET', '/rules')).body.begun) {
    const saved = await saveRules(superAdmin, from, rules);
    if (saved.status !== 200) throw new Error(`rules: ${JSON.stringify(saved.body)}`);
    return;
  }
  const later = await saveRules(superAdmin, '2099-01-01', STANDARD_RULES);
  const undone = await removeRules(superAdmin, '2099-01-01');
  if (later.status !== 200 || undone.status !== 200)
    throw new Error(`rules: ${later.status} ${undone.status} ${JSON.stringify(later.body)}`);
}
export const statuses = (list) => list.map((r) => r.status).sort();

export async function finish() {
  console.log(`\n${BACKEND}: ${pass} passed, ${fail} failed`);
  await sql?.end();
  process.exit(fail ? 1 : 0);
}
