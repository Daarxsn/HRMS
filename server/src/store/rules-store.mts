// Database operations behind routes/rules.mts: the versions of a company's rules. Everything that
// applies a rule reads them through `ruleBook`, which keeps them in memory for a short while.
import { query, transaction } from '../db.mts';
import {
  OLD_SETTING_KEYS,
  rulesFromSettings,
  STANDARD_RULES,
  startProblem,
  type CompanyRules,
  type RuleBook,
} from '../rules.mts';
import { byId } from './admin-store.mts';
import { dataBackend, firestore, utcNow } from './firestore.mts';
import { assertMonthOpen } from './month-store.mts';

const fs = () => dataBackend === 'firestore';
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
type Ctx = { tx?: FirebaseFirestore.Transaction; connection?: any };
const versionRef = (from: string) => firestore().collection('company_rules').doc(from);

/** Saved versions, oldest first. */
async function savedVersions(ctx: Ctx = {}): Promise<RuleBook> {
  let list: any[];
  if (fs()) {
    const all = firestore().collection('company_rules');
    list = (await (ctx.tx ? ctx.tx.get(all) : all.get())).docs.map((d) => d.data());
  } else {
    const sql = 'SELECT effective_from,rules FROM company_rules';
    list = ctx.connection
      ? (await ctx.connection.execute(`${sql} FOR UPDATE`))[0]
      : await query(sql);
  }
  return list
    .map((row) => ({
      from: String(row.effective_from).slice(0, 10),
      // A rule added to the app after a version was saved has its standard value.
      rules: {
        ...STANDARD_RULES,
        ...(typeof row.rules === 'string' ? JSON.parse(row.rules) : row.rules),
      } as CompanyRules,
    }))
    .sort((a, b) => a.from.localeCompare(b.from));
}

/** The rules from before any were saved. */
async function firstRules(): Promise<CompanyRules> {
  const rows: any[] = fs()
    ? [...(await byId('system_settings', OLD_SETTING_KEYS))].map(([key, row]) => ({
        setting_key: key,
        setting_value: row.setting_value,
      }))
    : await query('SELECT setting_key,setting_value FROM system_settings');
  return rulesFromSettings(Object.fromEntries(rows.map((r) => [r.setting_key, r.setting_value])));
}

/** Remembers an answer for a while, and shares one read between requests that ask together. */
function remembered<T>(read: () => Promise<T>, forMs: number) {
  let kept: { value: Promise<T>; until: number } | null = null;
  const get = () => {
    if (kept && kept.until > Date.now()) return kept.value;
    const mine = { value: read(), until: Date.now() + forMs };
    kept = mine;
    mine.value.catch(() => {
      if (kept === mine) kept = null;
    });
    return mine.value;
  };
  return { get, forget: () => (kept = null) };
}
// A change always starts on a later day, so a minute's delay on another server is harmless. The old
// settings can no longer be changed in the app.
const versions = remembered(() => savedVersions(), 60_000);
const first = remembered(firstRules, 10 * 60_000);

/** Every version of the rules, with those from before any was saved in front. */
export async function ruleBook(): Promise<RuleBook> {
  const [start, saved] = await Promise.all([first.get(), versions.get()]);
  return [{ from: '2000-01-01', rules: start }, ...saved];
}

async function hasAttendance(): Promise<boolean> {
  if (fs()) return !(await firestore().collection('attendance_records').limit(1).get()).empty;
  return Boolean((await query('SELECT 1 FROM attendance_records LIMIT 1'))[0]);
}

const inTransaction = <T,>(work: (ctx: Ctx) => Promise<T>): Promise<T> =>
  fs()
    ? firestore().runTransaction((tx) => work({ tx }))
    : transaction((connection) => work({ connection }));

/** Saves the rules that apply from a date, replacing any already saved for that date. */
export async function saveRules(from: string, rules: CompanyRules, today: string, actorId: string) {
  const attendance = await hasAttendance();
  await inTransaction(async (ctx) => {
    // A change in the past would reach every month from then until now.
    if (from <= today) await assertMonthOpen(ctx, from, today);
    const last = (await savedVersions(ctx)).at(-1)?.from ?? null;
    const problem = startProblem(from, { today, attendance, last });
    if (problem) throw fail(last && from < last ? 409 : 400, problem);
    const row = { effective_from: from, created_by: actorId, created_at: utcNow() };
    if (ctx.tx) ctx.tx.set(versionRef(from), { ...row, rules });
    else
      await ctx.connection.execute(
        `INSERT INTO company_rules (effective_from,rules,created_by,created_at) VALUES (:effective_from,:rules,:created_by,:created_at)
        ON DUPLICATE KEY UPDATE rules=VALUES(rules),created_by=VALUES(created_by),created_at=VALUES(created_at)`,
        { ...row, rules: JSON.stringify(rules) },
      );
  });
  versions.forget();
}

/** Removes a change that has not started. */
export async function removeRules(from: string, today: string) {
  await inTransaction(async (ctx) => {
    const saved = await savedVersions(ctx);
    if (!saved.some((version) => version.from === from))
      throw fail(404, 'There is no change on that date.');
    if (from <= today) throw fail(409, 'These rules have already started.');
    if (saved.at(-1)!.from !== from)
      throw fail(409, 'A later change builds on this one. Remove that one first.');
    if (ctx.tx) ctx.tx.delete(versionRef(from));
    else
      await ctx.connection.execute('DELETE FROM company_rules WHERE effective_from=:from', {
        from,
      });
  });
  versions.forget();
}
