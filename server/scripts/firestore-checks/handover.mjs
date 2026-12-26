// Leave handover (who the cover is, and what they may see), the leave planner and the early
// warnings. Runs against either backend; how to run it is in harness.mjs.
import { row, rows, patchRow, check, login, call, finish } from './harness.mjs';

const run = Date.now().toString(36);
const om = await login('om.admin@example.test');
const dayAt = (n) => new Date(Date.now() + 330 * 60000 + n * 86400000).toISOString().slice(0, 10);
const sunday = (d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 0;
const national = ['01-26', '08-15', '10-02'];
const today = dayAt(0);

const create = async (n) => {
  const email = `cover.${n}.${run}@check.test`;
  const r = await call(om, 'POST', '/admin/users', {
    employeeCode: `CV-${run}-${n}`.toUpperCase(),
    fullName: `Cover ${n}`,
    email,
    userType: 'EMPLOYEE',
    position: 'Tester',
    joinedOn: '2025-01-06',
  });
  if (r.status !== 201) throw new Error(`create ${n}: ${r.status} ${JSON.stringify(r.body)}`);
  return { id: r.body.id, name: `Cover ${n}`, cookie: await login(email) };
};
const asha = await create('asha');
const bob = await create('bob');
const cleo = await create('cleo');

// ---- who can cover
const options = (await call(asha.cookie, 'GET', '/leave/cover-options')).body.people;
check(
  'cover list has colleagues and not yourself',
  options.some((p) => p.id === bob.id) && !options.some((p) => p.id === asha.id),
);
check(
  'cover list gives names only',
  options.every((p) => Object.keys(p).sort().join() === 'full_name,id'),
);

const holidays = (
  await Promise.all(
    [today, dayAt(365)].map((d) => call(om, 'GET', `/calendar?year=${d.slice(0, 4)}`)),
  )
).flatMap((r) => r.body.holidays);
const fixed = new Set(holidays.filter((h) => h.kind === 'FIXED').map((h) => h.date));
const workday = (d) => !sunday(d) && !fixed.has(d) && !national.includes(d.slice(5));
const free = Array.from({ length: 60 }, (_, i) => dayAt(20 + i)).filter(workday);
const REASON = 'Private family matter';
const NOTE = 'The March invoices are open';
const ask = (who, date, more = {}) =>
  call(who.cookie, 'POST', '/leave', {
    type: 'CASUAL',
    startDate: date,
    endDate: date,
    reason: REASON,
    ...more,
  });

check(
  'a note needs someone to read it',
  (await ask(asha, free[0], { handoverNote: NOTE })).status === 400,
);
check(
  'you cannot cover for yourself',
  (await ask(asha, free[0], { coverId: asha.id })).status === 400,
);
check(
  'an unknown person cannot cover',
  (await ask(asha, free[0], { coverId: 'nobody' })).status === 400,
);
await patchRow('employees', cleo.id, { status: 'INACTIVE' });
check(
  'someone who has left cannot cover',
  (await ask(asha, free[0], { coverId: cleo.id })).status === 400,
);
check(
  'nothing was saved by the refusals',
  (await rows('leave_requests', { employee_id: asha.id })).length === 0,
);
check(
  'a very long note is refused',
  (await ask(asha, free[0], { coverId: bob.id, handoverNote: 'x'.repeat(701) })).status === 400,
);

const covering = async (who) => (await call(who.cookie, 'GET', '/leave')).body.covering;
const notes = async (who) =>
  (await rows('notifications', { employee_id: who.id })).filter((n) => /covering/i.test(n.title));
const asked = await ask(asha, free[0], { coverId: bob.id, handoverNote: `  ${NOTE}  ` });
check(
  'leave with a cover is accepted',
  asked.status === 201,
  JSON.stringify(asked.body).slice(0, 120),
);
const mine = (await call(asha.cookie, 'GET', '/leave')).body.requests[0];
check(
  'the person sees who covers and their note',
  mine.cover_name === bob.name && mine.handover_note === NOTE,
);
check(
  'the cover sees nothing while it waits',
  !(await covering(bob)).length && !(await notes(bob)).length,
);
const queued = (await call(om, 'GET', '/admin/approvals')).body.approvals.find(
  (r) => r.id === asked.body.id,
);
check(
  'the administrator sees who covers',
  queued?.cover_name === bob.name && queued?.handover_note === NOTE,
);

const decide = (id, decision) => call(om, 'POST', `/admin/approvals/leave/${id}`, { decision });
check('approved', (await decide(asked.body.id, 'APPROVED')).status === 200);
const seen = await covering(bob);
check(
  'the cover sees it once approved',
  seen.length === 1 &&
    seen[0].full_name === asha.name &&
    seen[0].note === NOTE &&
    String(seen[0].start_date).slice(0, 10) === free[0],
);
check(
  'and only the name, dates and note',
  Object.keys(seen[0]).sort().join() === 'end_date,full_name,half_day,note,start_date',
  Object.keys(seen[0]).join(),
);
const told = await notes(bob);
check('the cover is told once', told.length === 1 && told[0].body.includes(NOTE), told[0]?.body);
const everything = JSON.stringify([
  seen,
  told,
  (await call(bob.cookie, 'GET', '/account/notifications')).body,
]);
check('never the leave type or reason', !/casual|family/i.test(everything));
check('nobody else sees it', !(await covering(asha)).length);

// ---- a declined or withdrawn request never reaches the cover
const no = await ask(asha, free[1], { coverId: bob.id, handoverNote: 'Second note' });
await decide(no.body.id, 'REJECTED');
const gone = await ask(asha, free[2], { coverId: bob.id });
await call(asha.cookie, 'DELETE', `/leave/${gone.body.id}`);
check(
  'declined and withdrawn leave is never shown',
  (await covering(bob)).length === 1 && (await notes(bob)).length === 1,
);

// ---- half days, no note, and the longest note
const half = await ask(asha, free[3], { coverId: bob.id, halfDay: 'FIRST' });
await decide(half.body.id, 'APPROVED');
check(
  'a half day says which half',
  (await notes(bob)).some((n) => /first half of/.test(n.body)),
);
const long = await ask(asha, free[4], { coverId: bob.id, handoverNote: 'y'.repeat(700) });
check(
  'the longest note still reaches them',
  (await decide(long.body.id, 'APPROVED')).status === 200 && (await notes(bob)).length === 3,
);
await patchRow('leave_requests', asked.body.id, { start_date: dayAt(-3), end_date: dayAt(-1) });
check('leave that is over is no longer listed', (await covering(bob)).length === 2);
const plain = await ask(bob, free[5]);
check(
  'leave without a cover works as before',
  plain.status === 201 && (await row('leave_requests', { id: plain.body.id })).cover_id === null,
);

// ---- the planner
const planner = async (who) => (await call(who.cookie, 'GET', '/leave/planner')).body;
const plan = await planner(bob);
check(
  'the planner answers',
  Array.isArray(plan.short) && Array.isArray(plan.long) && plan.from === dayAt(1),
  JSON.stringify(plan).slice(0, 160),
);
const ideas = [...plan.short, ...plan.long];
check('it has ideas', ideas.length > 0, `${plan.short.length} short, ${plan.long.length} long`);
check(
  'each is longer than its leave',
  ideas.every((b) => b.daysOff > b.leaveDays && b.holidays.length),
);
const part = plan.short.flatMap((b) => b.parts).find((p) => !p.requested);
const used = await call(bob.cookie, 'POST', '/leave', {
  type: part.type,
  startDate: part.startDate,
  endDate: part.endDate,
  reason: 'Taking the suggested break',
});
check(
  'a suggestion can be asked for as it is',
  used.status === 201 && used.body.days === part.days,
  JSON.stringify({ part, answer: used.body }),
);
const again = await planner(bob);
check(
  'and is not suggested again',
  ![...again.short, ...again.long].some((b) =>
    b.parts.some((p) => !p.requested && p.startDate <= part.endDate && p.endDate >= part.startDate),
  ),
);
check(
  'an administrator without leave has no planner',
  [200, 403].includes((await call(om, 'GET', '/leave/planner')).status),
);

// ---- early warnings
const overview = async (query = '?warnings=1') =>
  (await call(om, 'GET', `/admin/dashboard${query}`)).body;
check('the overview leaves them out unless asked', !('warnings' in (await overview(''))));
const first = await overview();
check(
  'no warning about someone with no attendance',
  Array.isArray(first.warnings) && !first.warnings.some((w) => w.employeeId === asha.id),
);
check(
  'staff cannot read the overview',
  (await call(bob.cookie, 'GET', '/admin/dashboard?warnings=1')).status === 403,
);

// Five long days within two weeks, entered as corrections so the month summaries are kept too.
const dev = await create('dev');
const at = (date, time) => new Date(`${date}T${time}:00+05:30`).toISOString();
const past = Array.from({ length: 13 }, (_, i) => dayAt(-1 - i))
  .filter(workday)
  .slice(0, 5);
const longDay = async (date, until) => {
  const r = await call(dev.cookie, 'POST', '/attendance/corrections', {
    date,
    requestedCheckIn: at(date, '09:00'),
    requestedCheckOut: at(date, until),
    reason: 'Forgot to use the app that day',
  });
  const [waiting] = await rows('attendance_correction_requests', {
    employee_id: dev.id,
    status: 'PENDING',
  });
  const done = await call(om, 'POST', `/admin/approvals/correction/${waiting?.id}`, {
    decision: 'APPROVED',
  });
  if (r.status !== 201 || done.status !== 200)
    throw new Error(`long day ${date}: ${r.status} ${JSON.stringify([r.body, done.body])}`);
};
const warningFor = async (who) => (await overview()).warnings.find((w) => w.employeeId === who.id);
for (const d of past.slice(0, 4)) await longDay(d, '20:00');
check('four long days are not a warning', !(await warningFor(dev)));
await longDay(past[4], '20:00');
const warning = await warningFor(dev);
check(
  'the fifth is',
  warning?.longDays === 5 && warning.noDayOff === false && warning.name === dev.name,
  warning,
);

finish();
