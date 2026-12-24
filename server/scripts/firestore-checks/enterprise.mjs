// The HR modules: onboarding, history, contacts, documents, assets, policies, separations, sessions,
// learning claims, birthday passes and grievances. How to run it is in harness.mjs.
import { rows, row, patchRow, check, login, call, statuses, finish } from './harness.mjs';

const run = Date.now().toString(36);
const E = '/enterprise';
const A = '/enterprise/admin';
const together = (n, f) => Promise.all(Array.from({ length: n }, (_, i) => f(i)));

const om = await login('om.admin@example.test');
const omId = (await row('employees', { email: 'om.admin@example.test' })).id;
const create = async (n) => {
  const email = `hr.${n}.${run}@check.test`;
  const r = await call(om, 'POST', '/admin/users', {
    employeeCode: `HR-${run}-${n}`,
    fullName: `Hr Person ${n}`,
    email,
    position: 'Analyst',
    joinedOn: '2024-01-15',
  });
  if (r.status !== 201) throw new Error(`create ${n}: ${r.status} ${JSON.stringify(r.body)}`);
  return { id: r.body.id, email, cookie: await login(email) };
};
const [p, q, leaver, plain] = [
  await create('p'),
  await create('q'),
  await create('leaver'),
  await create('plain'),
];
await patchRow('employees', plain.id, { role: 'ADMIN', user_type: 'ADMIN' });
const audits = (entity_id, action) => rows('audit_logs', { entity_id, action });

// ---- access
check(
  'an employee cannot reach the HR area',
  (await call(p.cookie, 'GET', `${A}/overview`)).status === 403,
);
check(
  'an unknown employee has no record',
  (await call(om, 'GET', `${A}/employees/none/lifecycle`)).status === 404,
);

// ---- onboarding
const task = await call(om, 'POST', `${A}/employees/${p.id}/onboarding`, {
  title: 'Collect laptop',
  dueDate: '2026-12-30',
});
let t = await row('onboarding_tasks', { id: task.body.id });
check(
  'an onboarding task is stored with its defaults and audited',
  task.status === 201 &&
    t.status === 'PENDING' &&
    t.category === 'GENERAL' &&
    t.due_date === '2026-12-30' &&
    (await audits(t.id, 'ONBOARDING_TASK_CREATED')).length === 1,
  t,
);
await call(om, 'PATCH', `${A}/onboarding/${t.id}`, { status: 'COMPLETED', notes: 'Done' });
t = await row('onboarding_tasks', { id: t.id });
check(
  'completing it records when and by whom',
  t.status === 'COMPLETED' && Boolean(t.completed_at) && t.completed_by === omId,
  t,
);
await call(om, 'PATCH', `${A}/onboarding/${t.id}`, { status: 'IN_PROGRESS' });
t = await row('onboarding_tasks', { id: t.id });
check(
  'reopening it clears that, and the notes',
  t.completed_at === null && t.completed_by === null && t.notes === null,
  t,
);
check(
  'unknown tasks and employees are 404',
  (await call(om, 'PATCH', `${A}/onboarding/none`, { status: 'PENDING' })).status === 404 &&
    (await call(om, 'POST', `${A}/employees/none/onboarding`, { title: 'Nobody' })).status === 404,
);

// ---- history and contacts
const h = await call(om, 'POST', `${A}/employees/${p.id}/history`, {
  eventType: 'PROMOTED',
  effectiveDate: '2026-04-01',
  title: 'Lead',
});
check(
  'employment history is added',
  h.status === 201 && (await row('employment_history', { id: h.body.id })).title === 'Lead',
);
const contact = (contactName, isPrimary) => ({
  contactName,
  relationship: 'Parent',
  phone: '+91 9999999999',
  isPrimary,
});
await call(om, 'POST', `${A}/employees/${p.id}/emergency-contacts`, contact('First', true));
await call(om, 'POST', `${A}/employees/${p.id}/emergency-contacts`, contact('Second', false));
let primaries = await rows('employee_emergency_contacts', { employee_id: p.id, is_primary: 1 });
check(
  'a secondary contact leaves the primary alone',
  primaries.length === 1 && primaries[0].contact_name === 'First',
);
await call(om, 'POST', `${A}/employees/${p.id}/emergency-contacts`, contact('Third', true));
primaries = await rows('employee_emergency_contacts', { employee_id: p.id, is_primary: 1 });
check(
  'a new primary replaces the old one',
  primaries.length === 1 && primaries[0].contact_name === 'Third',
);
const four = await together(4, (i) =>
  call(om, 'POST', `${A}/employees/${q.id}/emergency-contacts`, contact(`Same ${i}`, true)),
);
primaries = await rows('employee_emergency_contacts', { employee_id: q.id, is_primary: 1 });
check(
  'four primaries at once: all saved, one primary',
  four.every((r) => r.status === 201) && primaries.length === 1,
  [statuses(four), primaries.length],
);

// ---- documents
const file = (fields, bytes = '%PDF-1.4 test', type = 'application/pdf') => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  f.append('document', new Blob([bytes], { type }), 'letter.pdf');
  return f;
};
const documents = `${A}/employees/${p.id}/documents`;
const doc = await call(om, 'POST', documents, file({ documentType: 'LETTER', title: 'Offer' }));
const own = await call(p.cookie, 'GET', `${E}/employee/documents`);
check(
  'a document reaches its owner’s list, without its storage key',
  doc.status === 201 &&
    own.body.documents.length === 1 &&
    own.body.documents[0].status === 'ACTIVE' &&
    !('object_key' in own.body.documents[0]),
  own.body,
);
const download = (cookie) => call(cookie, 'GET', `${E}/employee/documents/${doc.body.id}`);
check(
  'its owner can download it, a colleague cannot',
  (await download(p.cookie)).status === 200 && (await download(q.cookie)).status === 404,
);
check(
  'HR can download it; an unknown one is 404',
  (await call(om, 'GET', `${A}/documents/${doc.body.id}`)).status === 200 &&
    (await call(om, 'GET', `${A}/documents/none`)).status === 404,
);
check(
  'a wrong signature and an expiry before issue are refused',
  (await call(om, 'POST', documents, file({ documentType: 'ID', title: 'Fake' }, 'not a pdf')))
    .status === 400 &&
    (
      await call(
        om,
        'POST',
        documents,
        file({ documentType: 'ID', title: 'Id', issuedOn: '2026-02-01', expiresOn: '2026-01-01' }),
      )
    ).status === 400,
);
await patchRow('employee_documents', doc.body.id, { status: 'ARCHIVED' });
check(
  'an archived document disappears for its owner',
  (await download(p.cookie)).status === 404 &&
    (await call(p.cookie, 'GET', `${E}/employee/documents`)).body.documents.length === 0,
);

// ---- assets
const tag = `TAG-${run}`;
const made = await together(4, (i) =>
  call(om, 'POST', `${A}/assets`, {
    assetTag: i % 2 ? tag : tag.toLowerCase(),
    name: 'Laptop',
    category: 'Computer',
  }),
);
check(
  'four assets with one tag at once, in either letter case: one is created',
  statuses(made).join() === '201,409,409,409',
  statuses(made),
);
const assetId = made.find((r) => r.status === 201).body.id;
const asset = () => row('company_assets', { id: assetId });
const setAsset = async (body) => (await call(om, 'PATCH', `${A}/assets/${assetId}`, body)).status;
const told = async (id) =>
  (await rows('notifications', { employee_id: id, title: 'Company asset assigned' })).length;
check(
  'an asset cannot be Assigned to nobody or to someone inactive',
  (await setAsset({ status: 'ASSIGNED' })) === 400 &&
    (await setAsset({ assignedEmployeeId: omId })) === 400,
);
await setAsset({ assignedEmployeeId: p.id, notes: 'With charger' });
let a = await asset();
check(
  'assigning sets the status and date and tells the holder',
  a.status === 'ASSIGNED' &&
    a.assigned_employee_id === p.id &&
    Boolean(a.assigned_at) &&
    (await told(p.id)) === 1,
  a,
);
check(
  'it must be unassigned before repair, retirement or Available',
  (await setAsset({ status: 'REPAIR' })) === 409 &&
    (await setAsset({ status: 'RETIRED' })) === 409 &&
    (await setAsset({ status: 'AVAILABLE' })) === 409,
);
await patchRow('company_assets', assetId, { assigned_at: '2020-01-01 00:00:00' });
await setAsset({ notes: 'Checked' });
a = await asset();
check(
  'a note alone keeps the holder and date and sends nothing',
  a.notes === 'Checked' &&
    a.assigned_at === '2020-01-01 00:00:00' &&
    a.assigned_employee_id === p.id &&
    (await told(p.id)) === 1,
  a,
);
await setAsset({ assignedEmployeeId: q.id });
a = await asset();
check(
  'handing it straight to someone else updates the date and tells them',
  a.assigned_employee_id === q.id &&
    a.assigned_at > '2026-01-01' &&
    a.returned_at === null &&
    a.notes === 'Checked' &&
    (await told(q.id)) === 1,
  a,
);
await setAsset({ status: 'REPAIR', assignedEmployeeId: null });
a = await asset();
check(
  'returning it for repair records the return',
  a.status === 'REPAIR' && a.assigned_employee_id === null && Boolean(a.returned_at),
  a,
);
check(
  'an unknown asset is 404',
  (await call(om, 'PATCH', `${A}/assets/none`, { status: 'REPAIR' })).status === 404,
);

// ---- policies
const policyBody = {
  title: `Policy ${run}`,
  category: 'HR',
  version: '1.0',
  body: 'A policy body that is long enough to be accepted.',
};
const policyId = (await call(om, 'POST', `${A}/policies`, policyBody)).body.id;
const setPolicy = (body, id = policyId) => call(om, 'PATCH', `${A}/policies/${id}`, body);
const acknowledge = (cookie, id = policyId) =>
  call(cookie, 'POST', `${E}/policies/${id}/acknowledge`);
const seenBy = async (cookie) =>
  (await call(cookie, 'GET', `${E}/policies`)).body.policies.find((x) => x.id === policyId);
check(
  'a draft is hidden from employees and cannot be acknowledged',
  !(await seenBy(p.cookie)) && (await acknowledge(p.cookie)).status === 404,
);
check(
  'a draft can be edited; no change at all is refused; unknown is 404',
  (await setPolicy({ version: '1.1' })).status === 200 &&
    (await setPolicy({})).status === 400 &&
    (await setPolicy({ version: '2' }, 'none')).status === 404,
);
await setPolicy({ status: 'PUBLISHED' });
const published = await row('company_policies', { id: policyId });
const news = (await rows('notifications', { employee_id: p.id, kind: 'ANNOUNCEMENT' })).filter(
  (n) => n.body.includes(policyBody.title),
);
check(
  'publishing dates it and announces the current version',
  Boolean(published.published_at) && news.length === 1 && news[0].body.endsWith('version 1.1'),
  news,
);
check('its content is now fixed', (await setPolicy({ body: policyBody.body })).status === 409);
const acks = await together(4, () => acknowledge(p.cookie));
check(
  'four acknowledgements at once are recorded once',
  acks.every((r) => r.status === 200) &&
    (await rows('policy_acknowledgements', { policy_id: policyId })).length === 1,
  statuses(acks),
);
check(
  'the acknowledgement shows for that person only, and to HR',
  (await seenBy(p.cookie)).acknowledged === 1 &&
    (await seenBy(q.cookie)).acknowledged === 0 &&
    (await call(om, 'GET', `${A}/policies/${policyId}/acknowledgements`)).body.acknowledgements[0]
      .employee_id === p.id,
);
await setPolicy({ status: 'DRAFT' });
check(
  'back in draft it loses its date, but acknowledged content stays fixed',
  (await row('company_policies', { id: policyId })).published_at === null &&
    (await setPolicy({ title: 'Something else' })).status === 409,
);
const listed = (await call(om, 'GET', `${A}/policies`)).body.policies.find(
  (x) => x.id === policyId,
);
check('HR sees the acknowledgement count', listed.acknowledgements === 1, listed);

// ---- separations
const separate = (cookie, employeeId, extra = {}) =>
  call(cookie, 'POST', `${A}/separations`, {
    employeeId,
    separationType: 'RESIGNATION',
    lastWorkingDate: '2026-12-31',
    ...extra,
  });
const setCase = (cookie, id, status) => call(cookie, 'PATCH', `${A}/separations/${id}`, { status });
check(
  'nobody separates themselves; an admin cannot separate a super admin; unknown is 404',
  (await separate(om, omId)).status === 400 &&
    (await separate(plain.cookie, omId)).status === 403 &&
    (await separate(om, crypto.randomUUID())).status === 404,
);
const opened = await together(4, () => separate(om, leaver.id, { reason: 'Moving city' }));
check(
  'four separations at once for one person: one case opens',
  statuses(opened).join() === '201,409,409,409' &&
    (await rows('separation_cases', { employee_id: leaver.id })).length === 1,
  statuses(opened),
);
const caseId = opened.find((r) => r.status === 201).body.id;
await setCase(om, caseId, 'IN_PROGRESS');
check(
  'work in progress leaves the account active',
  (await row('employees', { id: leaver.id })).status === 'ACTIVE',
);
const done = await together(3, () => setCase(om, caseId, 'COMPLETED'));
const gone = await row('employees', { id: leaver.id });
const exits = await rows('employment_history', {
  employee_id: leaver.id,
  event_type: 'STATUS_CHANGED',
});
check(
  'completing it, even three times at once, deactivates once and records one exit',
  done.every((r) => r.status === 200) &&
    gone.status === 'INACTIVE' &&
    Number(gone.session_version) === 1 &&
    exits.length === 1,
  [statuses(done), gone.session_version, exits.length],
);
check(
  'the exit record says when and why',
  exits[0].effective_date === '2026-12-31' &&
    exits[0].notes === 'Left the company (resignation). Moving city' &&
    exits[0].title === 'Analyst',
  exits[0],
);
check(
  'their session ends at once and a completed case cannot reopen',
  (await call(leaver.cookie, 'GET', '/leave')).status === 401 &&
    (await setCase(om, caseId, 'OPEN')).status === 409 &&
    (await setCase(om, 'none', 'OPEN')).status === 404,
);

// ---- the last super administrator
const [s1, s2] = [await create('s1'), await create('s2')];
const asSuper = { role: 'SUPER_ADMIN', user_type: 'SUPER_ADMIN' };
await patchRow('employees', s1.id, asSuper);
await patchRow('employees', s2.id, asSuper);
const c1 = (await separate(s2.cookie, s1.id)).body.id;
const c2 = (await separate(s1.cookie, s2.id)).body.id;
await patchRow('employees', omId, { role: 'ADMIN', user_type: 'ADMIN' });
const duel = await Promise.all([
  setCase(s2.cookie, c1, 'COMPLETED'),
  setCase(s1.cookie, c2, 'COMPLETED'),
]);
const left = (await rows('employees', { role: 'SUPER_ADMIN' })).filter(
  (e) => e.status === 'ACTIVE',
);
await patchRow('employees', omId, asSuper);
check(
  'two super admins separating each other at once leave exactly one',
  left.length === 1 && duel.filter((r) => r.status === 200).length === 1,
  [statuses(duel), left.length],
);

// ---- sessions, security, readiness, overview
check(
  'ending someone’s sessions signs them out; your own or an inactive account is refused',
  (await call(om, 'POST', `${A}/security/revoke/${q.id}`)).status === 200 &&
    (await call(q.cookie, 'GET', '/leave')).status === 401 &&
    (await rows('employee_sessions', { employee_id: q.id })).every((s) => s.revoked_at) &&
    (await call(om, 'POST', `${A}/security/revoke/${omId}`)).status === 400 &&
    (await call(om, 'POST', `${A}/security/revoke/${leaver.id}`)).status === 404 &&
    (await call(om, 'POST', `${A}/security/revoke/none`)).status === 404,
);
q.cookie = await login(q.email);
// A sign-in answers just before its audit entry is stored; let that land before counting entries.
await new Promise((r) => setTimeout(r, 1000));
const people = await rows('employees', {});
const security = (await call(om, 'GET', `${A}/security`)).body;
const active = people.filter((e) => e.status === 'ACTIVE').length;
// A Super Admin is an administrator too.
const admins = people.filter(
  (e) => e.status === 'ACTIVE' && ['ADMIN', 'SUPER_ADMIN'].includes(e.role),
).length;
// The list holds the twelve most frequent, so compare the top one with the table itself.
const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 19).replace('T', ' ');
const top = security.recentActions[0];
const topTotal = (await rows('audit_logs', { action: top.action })).filter(
  (l) => l.created_at >= weekAgo,
).length;
check(
  'the security summary counts accounts and recent actions',
  security.accountSummary.total === people.length &&
    security.accountSummary.active === active &&
    security.accountSummary.inactive === people.length - active &&
    Number(security.accountSummary.activeAdmins) === admins &&
    security.recentActions.length <= 12 &&
    top.total === topTotal,
  security,
);
const ready = (await call(om, 'GET', `${A}/readiness`)).body;
check(
  'every readiness check on the database passes',
  ready.checks.length === 7 && ready.checks.slice(0, 6).every((x) => x.status === 'PASS'),
  ready,
);
const overview = (await call(om, 'GET', `${A}/overview`)).body;
check(
  'the overview agrees with the tables',
  overview.headcount.active === active &&
    Number(overview.headcount.admins) === admins &&
    overview.departments.reduce((n, d) => n + d.total, 0) === active &&
    overview.policies.find((x) => x.id === policyId).acknowledgements === 1 &&
    overview.assets.REPAIR >= 1,
  overview.headcount,
);

// ---- learning claims
const claim = (cookie, amount_inr, extra = {}) =>
  call(cookie, 'POST', `${E}/learning/claims`, {
    title: 'Course',
    provider: 'School',
    amount_inr,
    ...extra,
  });
const claims = await together(4, () => claim(p.cookie, 10000));
check(
  'four claims of 10,000 at once: only two fit the 24,000 budget',
  statuses(claims).join() === '201,201,400,400',
  statuses(claims),
);
const budget = async () => (await call(p.cookie, 'GET', `${E}/learning/budget`)).body;
let b = await budget();
check(
  'the budget shows them as pending',
  b.pending_amount === 20000 &&
    b.remaining_balance === 4000 &&
    b.claims[0].amount_inr === '10000.00',
  b,
);
const [claim1, claim2] = claims.filter((r) => r.status === 201).map((r) => r.body.id);
const review = (id, status, extra = {}) =>
  call(om, 'POST', `${A}/learning/claims/${id}/review`, { status, ...extra });
const verdicts = await Promise.all([
  review(claim1, 'APPROVED'),
  review(claim1, 'REJECTED'),
  review(claim1, 'APPROVED'),
]);
check(
  'three reviews at once: one decides, and the claimant hears once',
  statuses(verdicts).join() === '200,409,409' &&
    (await rows('notifications', { employee_id: p.id })).filter((n) => /^L&D claim/.test(n.title))
      .length === 1,
  statuses(verdicts),
);
await review(claim2, 'REJECTED', { rejection_reason: 'Not relevant' });
const rejected = await row('learning_allowances', { id: claim2 });
b = await budget();
check(
  'a rejection keeps its reason and gives the money back',
  rejected.rejection_reason === 'Not relevant' && b.pending_amount === 0,
  b,
);
check(
  'someone else’s receipt is refused; an unknown claim is 404',
  (await claim(p.cookie, 100, { invoice_attachment_id: crypto.randomUUID() })).status === 403 &&
    (await review('none', 'APPROVED')).status === 404,
);
await claim(q.cookie, 1500.5);
const waiting = (await call(om, 'GET', `${A}/learning/claims?status=PENDING`)).body.claims;
check(
  'HR can list only the pending claims',
  waiting.every((c) => c.status === 'PENDING') &&
    waiting.some((c) => c.employee_id === q.id && c.amount_inr === '1500.50'),
);

// ---- birthday pass
const pass = (cookie) => call(cookie, 'GET', `${E}/birthday-pass`);
const claimPass = (cookie) => call(cookie, 'POST', `${E}/birthday-pass/claim`);
check(
  'no pass on an ordinary day',
  (await pass(p.cookie)).body.isBirthday === false && (await claimPass(p.cookie)).status === 400,
);
const todayInIndia = new Date(Date.now() + 330 * 60000).toISOString().slice(5, 10);
await patchRow('employees', p.id, { date_of_birth: `1996-${todayInIndia}` });
await patchRow('employees', q.id, { date_of_birth: `1996-${todayInIndia}` });
const views = await together(3, () => pass(p.cookie));
const stored = await rows('birthday_passes', { employee_id: p.id });
check(
  'on a birthday three visits at once share one pass',
  stored.length === 1 && views.every((v) => v.body.pass?.id === stored[0].id),
  [stored.length, views.map((v) => v.body)],
);
await claimPass(p.cookie);
await patchRow('birthday_passes', stored[0].id, { claimed_at: '2026-01-01 00:00:00' });
await claimPass(p.cookie);
const claimed = (await pass(p.cookie)).body.pass;
check(
  'claiming twice keeps the first time, and the audit names the stored pass',
  claimed.status === 'CLAIMED' &&
    claimed.claimed_at === '2026-01-01 00:00:00' &&
    (await audits(stored[0].id, 'BIRTHDAY_PASS_CLAIMED')).length === 2,
  claimed,
);
const direct = await together(3, () => claimPass(q.cookie));
check(
  'claiming at once without visiting first makes one claimed pass',
  direct.every((r) => r.status === 200) &&
    (await rows('birthday_passes', { employee_id: q.id })).map((x) => x.status).join() ===
      'CLAIMED',
  statuses(direct),
);

// ---- grievances
const report = (extra) =>
  call(p.cookie, 'POST', `${E}/grievances`, {
    category: 'POSH',
    subject: `Subject ${run}`,
    description: 'A description that is long enough.',
    ...extra,
  });
const code = (await report({})).body.reference_code;
const g = await row('confidential_grievances', { reference_code: code });
const trail = (await audits(g.id, 'CONFIDENTIAL_GRIEVANCE_SUBMITTED'))[0];
const mail = JSON.stringify(await rows('email_outbox', { dedupe_key: `grievance:${g.id}` }));
check(
  'an anonymous report stores nothing about who sent it, in any table',
  g.is_anonymous === 1 &&
    !JSON.stringify([g, trail]).includes(p.id) &&
    !JSON.stringify([g, trail]).includes(p.email) &&
    !mail.includes(p.email) &&
    trail.actor_id === null &&
    trail.ip_address === 'REDACTED',
  [g, trail],
);
const track = async (c) => call(q.cookie, 'GET', `${E}/grievances/track/${c}`);
const progress = (await track(code.toLowerCase())).body.grievance;
check(
  'the reference code shows progress but not the description',
  progress.status === 'OPEN' && progress.assigned_to_icc === 1 && !('description' in progress),
  progress,
);
check('a wrong code is 404', (await track('FX-GRIEV-000000')).status === 404);
const named = (await report({ category: 'GENERAL_GRIEVANCE', is_anonymous: false })).body;
const inbox = (await call(om, 'GET', `${A}/grievances`)).body.grievances;
check(
  'HR sees the name only on a named report',
  inbox.find((x) => x.reference_code === named.reference_code).reporter_email === p.email &&
    inbox.find((x) => x.reference_code === code).reporter_email === null,
);
const setGrievance = (body, id = g.id) => call(om, 'PATCH', `${A}/grievances/${id}`, body);
await setGrievance({ status: 'RESOLVED', resolution_notes: 'Handled' });
const first = await row('confidential_grievances', { id: g.id });
await patchRow('confidential_grievances', g.id, { resolved_at: '2026-01-01 00:00:00' });
await setGrievance({ status: 'CLOSED', assigned_to_icc: false });
const last = await row('confidential_grievances', { id: g.id });
check(
  'resolving dates it once, and later edits keep the date and notes',
  Boolean(first.resolved_at) &&
    last.status === 'CLOSED' &&
    last.resolved_at === '2026-01-01 00:00:00' &&
    last.resolution_notes === 'Handled' &&
    last.assigned_to_icc === 0,
  last,
);
check(
  'an unknown grievance is 404',
  (await setGrievance({ status: 'OPEN' }, 'none')).status === 404,
);

// ---- the whole record
const record = (await call(om, 'GET', `${A}/employees/${p.id}/lifecycle`)).body;
check(
  'the employee record brings it all together',
  record.employee.id === p.id &&
    !('google_subject' in record.employee) &&
    record.contacts[0].contact_name === 'Third' &&
    record.history.some((x) => x.event_type === 'JOINED') &&
    record.documents.length === 1 &&
    record.tasks.length === record.onboardingProgress.total &&
    record.separation === null,
  record,
);
const left2 = (await call(om, 'GET', `${A}/employees/${leaver.id}/lifecycle`)).body;
check(
  'a leaver’s record shows the completed case',
  left2.separation.status === 'COMPLETED' && Boolean(left2.separation.completed_at),
  left2.separation,
);

await finish();
