// A company with other hours, days off, leave and benefits: what its rules decide in the API. Runs
// against either backend; how to run it is in harness.mjs.
import { isDeepStrictEqual } from 'node:util';
import {
  call,
  check,
  finish,
  login,
  removeRules,
  row,
  rows,
  saveRules,
  useRules,
} from './harness.mjs';

const om = await login('om.admin@example.test');
const run = Date.now().toString(36);
const email = `rules.${run}@check.test`;
const made = await call(om, 'POST', '/admin/users', {
  employeeCode: `RU-${run}`.toUpperCase(),
  fullName: 'Rules Example',
  email,
  userType: 'EMPLOYEE',
  position: 'Tester',
  joinedOn: '2024-01-08',
  wfhEnabled: true,
});
if (made.status !== 201) throw new Error(`create: ${JSON.stringify(made.body)}`);
const me = await login(email);

const zone = 330 * 60000;
const today = new Date(Date.now() + zone).toISOString().slice(0, 10);
const add = (date, n) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const weekday = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();
const nextMonday = (date) => add(date, ((8 - weekday(date)) % 7) + 7);
/** Weeks far enough apart to stay clear of the national holidays below. */
const monday = nextMonday(add(today, 21));

const every = [1, 2, 3, 4, 5];
const other = {
  workStart: '10:00',
  workEnd: '19:00',
  lateFrom: '10:15',
  flexLatest: '12:00',
  reviewAfterMinutes: 60,
  nationalHolidays: [{ date: add(monday, 2).slice(5), name: 'Founders day' }],
  casualSickDays: 6,
  learningPerQuarter: 1,
  learningBudget: 10000,
  wfhPerMonth: 1,
  wfhNoticeHours: 48,
  sickNoteFromDays: 2,
  encashAfterMonths: 48,
};
await useRules(om, other);

const refused = (name, r, words, status = 400) =>
  check(name, r.status === status && words.test(r.body.error ?? r.body.message ?? ''), r);
const leave = (type, startDate, endDate = startDate, more = {}) =>
  call(me, 'POST', '/leave', { type, startDate, endDate, reason: 'Checking the rules', ...more });

// ---- leave
refused(
  'a doctor’s note from two days',
  await leave('SICK', monday, add(monday, 1)),
  /two or more consecutive days/,
);
const sick = await leave('SICK', monday);
check('one day without a note', sick.status === 201, sick);
refused(
  'the company’s own national holiday is no working day',
  await leave('CASUAL', add(monday, 2)),
  /do not include a scheduled workday/,
);
const learningFrom = add(monday, 7);
refused(
  'learning time off by the quarter',
  await leave('LEARNING', learningFrom, add(learningFrom, 1)),
  /capped at 1 day per calendar quarter/,
);
const casual = (await call(me, 'GET', '/leave/balances')).body.balances.find(
  (b) => b.type === 'CASUAL',
);
check('the yearly total', casual.entitlement === 6 && /6-day/.test(casual.note), casual);
const paid = (await call(me, 'GET', '/leave/encashment/eligibility')).body;
check('paid for unused leave after four years', paid.minimumTenureMonths === 48, paid);
refused(
  'and not before',
  await call(me, 'POST', '/leave/encashment', { days: 1 }),
  /minimum of 48 months/,
);

// ---- working from home and a later start
const wfh = (date) =>
  call(me, 'POST', '/wfh', { date, kind: 'PLANNED', reason: 'Checking the rules' });
const soon = [1, 2].map((n) => add(today, n)).find((date) => weekday(date) !== 0);
refused('notice for working from home', await wfh(soon), /at least 48 hours ahead/);
const home = add(monday, 14);
check('asked in time', (await wfh(home)).status === 201);
const sameMonth = [1, 2, 3, -1, -2, -3]
  .map((n) => add(home, n))
  .find((date) => date.slice(0, 7) === home.slice(0, 7) && weekday(date) !== 0);
const second = await wfh(sameMonth);
check('one day a month', second.status >= 400 && second.status < 500, second);
check('and the page says so', (await call(me, 'GET', '/wfh')).body.monthlyCap === 1);
const flex = (startTime) =>
  call(me, 'POST', '/attendance/flex-requests', {
    date: add(monday, 8),
    startTime,
    reason: 'Checking the rules',
  });
refused('a start after the latest one', await flex('12:01'), /between 10:00 AM and 12:00 PM/);
refused('a start before work', await flex('09:30'), /between 10:00 AM and 12:00 PM/);
check('the latest start itself', (await flex('12:00')).status === 201);

// ---- the learning budget
const claim = (amount_inr) =>
  call(me, 'POST', '/enterprise/learning/claims', {
    title: 'Course',
    provider: 'School',
    amount_inr,
  });
refused('a claim over the budget', await claim(10001), /₹10,000/);
check('a claim within it', (await claim(7000)).status === 201);
refused('a second one over what is left', await claim(4000), /₹3,000 available/);
const budget = (await call(me, 'GET', '/enterprise/learning/budget')).body;
check('the budget page', budget.annual_allowance === 10000 && budget.remaining_balance === 3000);

// ---- lateness, through corrections to days already worked
const worked = [];
for (let n = 1; worked.length < 3; n++)
  if (weekday(add(today, -n)) !== 0) worked.push(add(today, -n));
const at = (date, time) => new Date(Date.parse(`${date}T${time}:00Z`) - zone).toISOString();
for (const [i, [time, status, review]] of [
  ['10:14', 'ON_TIME', null],
  ['10:15', 'LATE_ENTRY', null],
  ['11:01', 'LATE_ENTRY', 'PENDING'],
].entries()) {
  const date = worked[i];
  const asked = await call(me, 'POST', '/attendance/corrections', {
    date,
    requestedCheckIn: at(date, time),
    requestedCheckOut: at(date, '19:00'),
    reason: 'Checking the rules',
  });
  const decided = await call(om, 'POST', `/admin/approvals/correction/${asked.body.id}`, {
    decision: 'APPROVED',
  });
  const saved = await row('attendance_records', {
    employee_id: made.body.id,
    attendance_date: date,
  });
  check(
    `a check-in at ${time} is ${status}${review ? ' and waits for HR' : ''}`,
    saved?.status === status && (saved.late_review ?? null) === review,
    { asked, decided, saved },
  );
}

// ---- a change that starts in the middle of a request
const next = `${add(`${add(monday, 30).slice(0, 7)}-28`, 7).slice(0, 7)}-01`;
const saturday = [1, 2, 3, 4, 5, 6, 7].map((n) => add(next, -n)).find((d) => weekday(d) === 6);
const lastDay = add(saturday, 14);
const count = async () => {
  const r = await leave('EARNED', saturday, lastDay);
  if (r.status === 201) await call(me, 'DELETE', `/leave/${r.body.id}`);
  return r.body.days ?? r;
};
await call(om, 'PUT', `/admin/employees/${made.body.id}/el-opening-balance`, { days: 20 });
const { rules } = (await call(om, 'GET', '/rules')).body.next.at(-1) ?? {};
check('no change is waiting', !rules);
const before = await count();
const waits = await leave('EARNED', saturday, lastDay);
const days = async () => Number((await row('leave_requests', { id: waits.body.id })).days);
const asked = await days();
const saved = await saveRules(om, next, {
  ...(await call(om, 'GET', '/rules')).body.today,
  daysOff: [
    { weekday: 0, weeks: every },
    { weekday: 6, weeks: every },
  ],
});
check('Saturdays off from the first of a month', saved.status === 200, saved);
check('leave already asked for is counted again', asked - (await days()) === 2, await days());
const told = async () =>
  (await rows('notifications', { employee_id: made.body.id })).filter(
    (n) => n.title === 'Your leave was counted again',
  );
check(
  'and the person is told',
  (await told()).length === 1 &&
    new RegExp(`now counts as ${asked - 2} days instead of ${asked}\\b`).test(
      (await told())[0].body,
    ),
  await told(),
);
const trail = (await rows('audit_logs', { action: 'COMPANY_RULES_CHANGED' })).map((r) =>
  typeof r.details_json === 'string' ? JSON.parse(r.details_json) : r.details_json,
);
check(
  'it is in the audit trail, without the kind of leave',
  trail.some((d) =>
    isDeepStrictEqual(d.recounted, [
      { name: 'Rules Example', start: saturday, end: lastDay, before: asked, after: asked - 2 },
    ]),
  ),
  trail.at(-1),
);
await call(me, 'DELETE', `/leave/${waits.body.id}`);
const after = await count();
check('the Saturday before it still counts, the two after it do not', before - after === 2, {
  before,
  after,
});
const again = await leave('EARNED', saturday, lastDay);
check('the change is taken back', (await removeRules(om, next)).status === 200);
const back = Number((await row('leave_requests', { id: again.body.id })).days);
check('and the leave counts as it did', back === before, { back, before });
await call(me, 'DELETE', `/leave/${again.body.id}`);

// ---- Ask HR
const { answers } = (await call(me, 'GET', '/ask')).body;
check(
  'Ask HR says the hours of the company',
  /^10:00 am to 7:00 pm/.test(answers.find((a) => a.id === 'hours').text[0]),
);
await useRules(om, {});
await finish();
