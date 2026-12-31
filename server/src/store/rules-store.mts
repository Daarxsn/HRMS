// Database operations behind routes/rules.mts: the versions of a company's rules. Everything that
// applies a rule reads them through `ruleBook`, which keeps them in memory for a short while.
import { query, transaction } from '../db.mts';
import { worksAsIntern } from '../people.mts';
import { recountedDays, startAgain } from '../policy.mts';
import {
  basisOf,
  OLD_SETTING_KEYS,
  OPENING,
  rulesFromSettings,
  rulesOn,
  STANDARD_RULES,
  startProblem,
  type CompanyRules,
  type RuleBook,
} from '../rules.mts';
import { byId } from './admin-store.mts';
import { dataBackend, firestore, stamped, utcNow } from './firestore.mts';
import { getCarryFromYear, getFixedHolidaysBetween } from './leave-store.mts';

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

const complete = (start: CompanyRules, saved: RuleBook): RuleBook =>
  saved[0]?.from === OPENING ? saved : [{ from: OPENING, rules: start }, ...saved];

/** Every version of the rules, with those from before any was saved in front. */
export async function ruleBook(): Promise<RuleBook> {
  const [start, saved] = await Promise.all([first.get(), versions.get()]);
  return complete(start, saved);
}

/** What the Company rules page edits: read from the database, never from memory. */
export async function rulesToEdit() {
  const [start, saved, begun] = await Promise.all([first.get(), savedVersions(), hasBegun()]);
  return { book: complete(start, saved), basis: basisOf(saved), begun };
}

/** Whether days have been worked, or a month closed, under the rules there are. */
async function hasBegun(): Promise<boolean> {
  for (const table of ['attendance_records', 'month_closings'] as const) {
    const found = fs()
      ? !(await firestore().collection(table).limit(1).get()).empty
      : Boolean((await query(`SELECT 1 FROM ${table} LIMIT 1`))[0]);
    if (found) return true;
  }
  return false;
}

const inTransaction = <T,>(work: (ctx: Ctx) => Promise<T>): Promise<T> =>
  fs()
    ? firestore().runTransaction((tx) => work({ tx }))
    : transaction((connection) => work({ connection }));

/** Every version holds all the rules, so an edit made from older ones would undo what came since. */
function assertBasis(saved: RuleBook, basis: string) {
  if (basisOf(saved) !== basis)
    throw fail(
      409,
      'The rules were changed after you opened this page. The list here now includes that change: check it, then save again.',
    );
}

/** Rows of a table inside the transaction. */
async function read(ctx: Ctx, q: () => FirebaseFirestore.Query, sql: string, values = {}) {
  return ctx.tx
    ? (await ctx.tx.get(q())).docs.map((d) => ({ id: d.id, ...d.data() }) as any)
    : ((await ctx.connection.execute(sql, values))[0] as any[]);
}
async function change(ctx: Ctx, table: string, id: string, values: Record<string, unknown>) {
  if (ctx.tx) ctx.tx.update(firestore().collection(table).doc(id), stamped(table, values));
  else
    await ctx.connection.execute(
      `UPDATE ${table} SET ${Object.keys(values)
        .map((column) => `${column}=:${column}`)
        .join(',')} WHERE id=:id`,
      { ...values, id },
    );
}

export type Recounted = {
  id: string;
  employee_id: string;
  name: string;
  start: string;
  end: string;
  before: number;
  after: number;
};
/** The leave from a date on that counts as a different number of days in another book. */
async function recounted(ctx: Ctx, from: string, before: RuleBook, after: RuleBook) {
  const list = (
    await read(
      ctx,
      () => firestore().collection('leave_requests').where('end_date', '>=', from),
      `SELECT r.id,r.employee_id,e.full_name,DATE_FORMAT(r.start_date,'%Y-%m-%d') AS start_date,DATE_FORMAT(r.end_date,'%Y-%m-%d') AS end_date,r.days,r.half_day,r.status
      FROM leave_requests r JOIN employees e ON e.id=r.employee_id WHERE r.end_date>=:from AND r.status IN ('PENDING','APPROVED') FOR UPDATE OF r`,
      { from },
    )
  ).filter((r) => ['PENDING', 'APPROVED'].includes(r.status));
  if (!list.length) return [];
  const dates = list.flatMap((r) => [r.start_date, r.end_date]).sort();
  const fixed = await getFixedHolidaysBetween(dates[0], dates.at(-1));
  const changed = list
    .map((r) => ({ r, days: recountedDays(r, before, after, fixed) }))
    .filter(({ r, days }) => days !== Number(r.days));
  const people = fs()
    ? await byId('employees', [...new Set(changed.map(({ r }) => r.employee_id))])
    : null;
  return changed.map(({ r, days }): Recounted => ({
    id: r.id,
    employee_id: r.employee_id,
    name: r.full_name || people?.get(r.employee_id)?.full_name || 'Someone who has left',
    start: r.start_date,
    end: r.end_date,
    before: Number(r.days),
    after: days,
  }));
}
async function writeRecounted(ctx: Ctx, list: Recounted[]) {
  for (const r of list) await change(ctx, 'leave_requests', r.id, { days: r.after.toFixed(2) });
}

/** What a new company's first rules change in the records of the people already added. */
async function startedAgain(ctx: Ctx, before: RuleBook, after: RuleBook) {
  const carryFrom = await getCarryFromYear();
  const people = await read(
    ctx,
    () => firestore().collection('employees'),
    `SELECT id,role,user_type,works_as,el_opening_balance,DATE_FORMAT(joined_on,'%Y-%m-%d') AS joined_on,
      DATE_FORMAT(probation_end_date,'%Y-%m-%d') AS probation_end_date FROM employees FOR UPDATE`,
  );
  const joined = await read(
    ctx,
    () => firestore().collection('employment_history').where('event_type', '==', 'JOINED'),
    "SELECT employee_id,created_by FROM employment_history WHERE event_type='JOINED'",
  );
  const entered = new Set(
    joined.filter((h) => h.created_by === h.employee_id).map((h) => h.employee_id),
  );
  return people.flatMap((person) => {
    const { el_opening_balance: opening, ...dates } = startAgain(
      person,
      entered.has(person.id) && !worksAsIntern(person),
      carryFrom,
      before,
      after,
    );
    const values = {
      ...dates,
      ...(opening === undefined ? {} : { el_opening_balance: opening.toFixed(2) }),
    };
    return Object.keys(values).length ? [{ id: person.id, values }] : [];
  });
}

/**
 * Saves the rules that apply from a date, replacing any already saved for that date. `basis` is what
 * the edit was made from. Returns the rules they replace and the leave that was counted again.
 */
export async function saveRules(
  from: string,
  rules: CompanyRules,
  basis: string,
  today: string,
  actorId: string,
) {
  const [start, begun] = await Promise.all([first.get(), hasBegun()]);
  const result = await inTransaction(async (ctx) => {
    const saved = await savedVersions(ctx);
    assertBasis(saved, basis);
    const last = saved.at(-1)?.from ?? null;
    const problem = startProblem(from, { today, begun, last });
    if (problem) throw fail(last && from < last ? 409 : 400, problem);
    const others = saved.filter((version) => version.from !== from);
    const before = complete(start, saved);
    const after = complete(start, [...others, { from, rules }]);
    // Firestore reads everything before it writes anything.
    const leave = await recounted(ctx, from, before, after);
    const people = from === OPENING ? await startedAgain(ctx, before, after) : [];
    const row = { effective_from: from, created_by: actorId, created_at: utcNow() };
    if (ctx.tx) ctx.tx.set(versionRef(from), { ...row, rules });
    else
      await ctx.connection.execute(
        `INSERT INTO company_rules (effective_from,rules,created_by,created_at) VALUES (:effective_from,:rules,:created_by,:created_at)
        ON DUPLICATE KEY UPDATE rules=VALUES(rules),created_by=VALUES(created_by),created_at=VALUES(created_at)`,
        { ...row, rules: JSON.stringify(rules) },
      );
    await writeRecounted(ctx, leave);
    for (const person of people) await change(ctx, 'employees', person.id, person.values);
    return {
      replaced: from === OPENING ? before[0].rules : rulesOn(complete(start, others), from),
      recounted: leave,
    };
  });
  versions.forget();
  return result;
}

/** Removes a change that has not started. Returns it, the rules that stay and the leave recounted. */
export async function removeRules(from: string, basis: string, today: string) {
  const start = await first.get();
  const result = await inTransaction(async (ctx) => {
    const saved = await savedVersions(ctx);
    const removed = saved.find((version) => version.from === from);
    if (!removed) throw fail(404, 'There is no change on that date.');
    if (from <= today) throw fail(409, 'These rules have already started.');
    if (saved.at(-1)!.from !== from)
      throw fail(409, 'A later change builds on this one. Remove that one first.');
    assertBasis(saved, basis);
    const after = complete(
      start,
      saved.filter((version) => version.from !== from),
    );
    const leave = await recounted(ctx, from, complete(start, saved), after);
    if (ctx.tx) ctx.tx.delete(versionRef(from));
    else
      await ctx.connection.execute('DELETE FROM company_rules WHERE effective_from=:from', {
        from,
      });
    await writeRecounted(ctx, leave);
    return { removed: removed.rules, stays: rulesOn(after, from), recounted: leave };
  });
  versions.forget();
  return result;
}
