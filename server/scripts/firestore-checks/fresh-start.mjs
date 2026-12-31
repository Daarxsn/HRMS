// Starting an empty HRMS (scripts/start-fresh-firestore.mts). Needs an EMPTY emulator project and an
// API on it, with BACKEND=firestore; how to run them is in harness.mjs.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rows, row, patchRow, check, login, call, finish } from './harness.mjs';
import { leaveBalanceSummary } from '../../src/policy.mts';
import { STANDARD_RULES } from '../../src/rules.mts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fresh-start-'));
const HEAD =
  'employee_code,full_name,email,role,position,department,branch,phone,joined_on,probation_end_date,date_of_birth,wfh_enabled,earned_leave_balance';
const run = (lines, flags = [], env = {}) => {
  const file = path.join(dir, 'list.csv');
  fs.writeFileSync(file, Buffer.isBuffer(lines) ? lines : lines.join('\r\n'));
  const r = spawnSync(
    process.execPath,
    ['--experimental-strip-types', 'scripts/start-fresh-firestore.mts', file, ...flags],
    { encoding: 'utf8', env: { ...process.env, FIREBASE_PROJECT_ID: 'demo-hrms', ...env } },
  );
  return { status: r.status, text: r.stdout + r.stderr };
};
const people = async () => (await rows('employees', {})).length;

const good = [
  `\uFEFF${HEAD}`,
  'S-02,"Rao, Asha",Asha@Check.test,employee,Designer,Design,Pune,+91 98765 43210,02/06/2025,,14-03-1995,yes,7.5',
  'S-03,Ira Intern,ira@check.test,INTERN,,,,,2026-10-01,,,no,',
  'S-01,Meera Head,meera@check.test,Super Admin,Director,Management,Pune,,2023-04-01,,,,30',
  '',
];
check('the project starts empty', (await people()) === 0);

// ---- a bad list writes nothing and names every problem
const bad = run(
  [
    HEAD,
    'B-1,Bad Date,a@check.test,EMPLOYEE,,,,,31-02-2025,,,,',
    'B-1,Same Code,b@check.test,BOSS,,,,,2025-01-01,,,,',
    'B-3,Example,c@example.com,EMPLOYEE,,,,,2025-01-01,,,,99',
    'B-4,Phone,d@check.test,INTERN,,,,9.19877E+11,2025-01-01,2024-01-01,,maybe,3',
  ],
  ['--write'],
);
check(
  'a bad list is refused with every problem named',
  bad.status === 2 &&
    [
      'Row 2 (Bad Date): joined_on "31-02-2025"',
      'Row 3 (Same Code): has the same employee_code as row 2',
      'Row 3 (Same Code): role must be',
      'Row 4 (Example): is still an example row',
      'Row 4 (Example): earned_leave_balance',
      'Row 5 (Phone): phone "9.19877E+11"',
      'Row 5 (Phone): probation_end_date is before',
      'Row 5 (Phone): wfh_enabled',
      'Row 5 (Phone): interns have no',
    ].every((t) => bad.text.includes(t)),
  bad.text,
);
const template = fs.readFileSync('../docs/staff-list-template.csv');
check('the untouched template is refused', /still an example row/.test(run(template).text));
check('an unknown column is refused', /Unknown column "salary"/.test(run([`${HEAD},salary`]).text));
const latin = Buffer.concat([
  Buffer.from(`${HEAD}\nB-1,Jos`),
  Buffer.from([0xe9]),
  Buffer.from(',j@check.test,EMPLOYEE,,,,,2025-01-01,,,,\n'),
]);
check('a file that is not UTF-8 is refused', /not UTF-8/.test(run(latin).text));
const noAdmin = run([HEAD, 'B-1,No Admin,a@check.test,ADMIN,,,,,2025-01-01,,,,'], ['--write']);
check('a list with no super admin is refused', /Nobody is a SUPER_ADMIN/.test(noAdmin.text));
check(
  'the production flag is refused while the emulator is set',
  run(good, ['--to-production']).status === 2,
);
check(
  '--write is refused without the emulator',
  /use --to-production/.test(run(good, ['--write'], { FIRESTORE_EMULATOR_HOST: '' }).text),
);
const checked = run(good);
check(
  'checking a good list shows its dates in words and writes nothing',
  checked.status === 0 && checked.text.includes('2 Jun 2025') && (await people()) === 0,
  checked.text,
);
check('no settings were written either', (await rows('system_settings', {})).length === 0);

// ---- writing it
const wrote = run(good, ['--write']);
check('a good list is written', wrote.status === 0 && (await people()) === 3, wrote.text);
const asha = await row('employees', { email: 'asha@check.test' });
check(
  'a person has what the list says',
  asha.full_name === 'Rao, Asha' &&
    asha.joined_on === '2025-06-02' &&
    asha.probation_end_date === '2025-10-02' &&
    asha.date_of_birth === '1995-03-14' &&
    asha.wfh_enabled === 1 &&
    asha.el_opening_balance === '7.50' &&
    asha.phone === '+91 98765 43210',
  asha,
);
check('nobody gets onboarding tasks', (await rows('onboarding_tasks', {})).length === 0);
const meera = await row('employees', { email: 'meera@check.test' });
check(
  'everyone has a joining record made by the administrator',
  (await rows('employment_history', { created_by: meera.id })).length === 3,
);

// ---- administrators who also work as staff, and joining dates left for later
const WORKS = `${HEAD},works_as`;
check(
  'works_as is only for administrators, and only EMPLOYEE or INTERN',
  [
    ['B-1,Wrong Role,a@check.test,EMPLOYEE,,,,,,,,,,INTERN', /only for administrators/],
    ['B-1,Wrong Value,a@check.test,ADMIN,,,,,,,,,,BOSS', /must be EMPLOYEE, INTERN, NONE or empty/],
    ['B-1,Has Leave,a@check.test,ADMIN,,,,,,,,,4,INTERN', /interns have no Earned Leave/],
  ].every(([line, message]) => message.test(run([WORKS, line]).text)),
);

// ---- running it again
await patchRow('system_settings', 'geofence_meters', { setting_value: '120' });
await patchRow('employees', asha.id, { title: 'Lead' });
const again = run(
  [...good, 'S-04,Late Joiner,late@check.test,EMPLOYEE,,,,,2026-11-02,,,,'],
  ['--write'],
);
check(
  'a second run adds only the new person',
  again.status === 0 && again.text.includes('1 added, 3 already there') && (await people()) === 4,
  again.text,
);
check(
  'and changes nothing that was edited since',
  (await row('system_settings', { setting_key: 'geofence_meters' })).setting_value === '120' &&
    (await row('employees', { email: 'asha@check.test' })).title === 'Lead',
);
const clash = run([HEAD, 's-01,Other,other@check.test,EMPLOYEE,,,,,2026-11-02,,,,'], ['--write']);
check(
  'a code that belongs to someone else is refused',
  /already belongs to Meera Head/.test(clash.text) && (await people()) === 4,
);

const startsOn = (await row('system_settings', { setting_key: 'attendance_starts_on' }))
  ?.setting_value;
check(
  'attendance counts from today, in India, unless told otherwise',
  startsOn === new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10),
  startsOn,
);
check(
  'an administrator in the list is tracked as an employee',
  (await rows('employees', { role: 'SUPER_ADMIN' })).every((e) => e.works_as === 'EMPLOYEE'),
);

// ---- the HRMS works from there
const admin = await login('meera@check.test');
const employee = await login('asha@check.test');
for (const p of [
  '/admin/dashboard',
  '/admin/users',
  '/admin/settings',
  '/enterprise/admin/overview',
  '/calendar',
])
  check(`the administrator can open ${p}`, (await call(admin, 'GET', p)).status === 200);
for (const p of ['/auth/me', '/leave', '/leave/balances', '/wfh', '/calendar', '/attendance'])
  check(`an employee can open ${p}`, (await call(employee, 'GET', p)).status === 200);
check(
  'an administrator can add a person in the app',
  (
    await call(admin, 'POST', '/admin/users', {
      employeeCode: 'S-05',
      fullName: 'App Added',
      email: 'app@check.test',
      joinedOn: '2026-12-01',
    })
  ).status === 201,
);
const balances = await call(employee, 'GET', '/leave/balances');
check(
  'an employee sees the listed Earned Leave balance',
  balances.body.balances.find((b) => b.type === 'EARNED').remaining === 7.5,
);

// ---- Earned Leave: the listed balance on 31 December, one more day at the end of January
const earned = (asOfDate) =>
  leaveBalanceSummary({
    asOfDate,
    isIntern: false,
    joinedOn: asha.joined_on,
    probationEndDate: asha.probation_end_date,
    employmentStatus: 'ACTIVE',
    carryFromYear: Number(
      (settings.find((s) => s.setting_key === 'leave_el_carry_from_year') || {}).setting_value,
    ),
    openingBalance: Number(asha.el_opening_balance),
    book: [{ from: '2000-01-01', rules: STANDARD_RULES }],
    yearUsage: {},
    earnedUsed: 0,
    earnedPending: 0,
    encashed: 0,
    encashmentPending: 0,
  }).earned.remaining;
const settings = await rows('system_settings', {});
check(
  'Earned Leave continues from the listed balance',
  earned('2026-12-31') === 7.5 && earned('2027-01-01') === 7.5 && earned('2027-01-31') === 8.5,
  [earned('2026-12-31'), earned('2027-01-31')],
);

// ---- a list without joining dates: each person gives their own at first sign-in
const later = run(
  [
    WORKS,
    'S-06,Pat Both,pat@check.test,SUPER_ADMIN,Founders Intern,,,,,,,,,INTERN',
    'S-07,Lee Blank,lee@check.test,EMPLOYEE,,,,,,,,,,',
  ],
  ['--write'],
);
const lee = await row('employees', { email: 'lee@check.test' });
const pat = await row('employees', { email: 'pat@check.test' });
check(
  'people without a joining date are added',
  later.status === 0 &&
    later.text.includes('asked at sign-in') &&
    lee.joined_on === null &&
    lee.probation_end_date === null &&
    pat.works_as === 'INTERN',
  later.text,
);
const leeCookie = await login('lee@check.test');
const patCookie = await login('pat@check.test');
for (const [cookie, joinedOn] of [
  [leeCookie, '2025-06-02'],
  [patCookie, '2026-06-01'],
])
  check(
    'they can save their phone and joining date',
    (await call(cookie, 'PATCH', '/account/profile', { phone: '+91 98765 43210', joinedOn }))
      .status === 200,
  );
check(
  'an employee gets the Earned Leave of 2026: a day a month',
  Number((await row('employees', { email: 'lee@check.test' })).el_opening_balance) === 12,
);
const patMe = (await call(patCookie, 'GET', '/auth/me')).body.user;
check(
  'an intern gets none, and keeps super admin access',
  Number((await row('employees', { email: 'pat@check.test' })).el_opening_balance) === 0 &&
    patMe.isSuperAdmin &&
    patMe.worksAs === 'INTERN' &&
    (await call(patCookie, 'GET', '/leave/balances')).status === 200 &&
    (await call(patCookie, 'GET', '/admin/settings')).status === 200,
);

fs.rmSync(dir, { recursive: true });
finish();
