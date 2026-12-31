import assert, { contains } from '../../tests/support/tolerant-assert.mjs';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

// Client UI lives in K2-style Next.js App Router modules under client/src/{app,components,lib}.
function readAllByExt(dir: string, exts: string[]): string {
  let out = '';
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out += readAllByExt(p, exts);
    else if (exts.some((ext) => entry.name.endsWith(ext))) out += '\n' + fs.readFileSync(p, 'utf8');
  }
  return out;
}
const app = readAllByExt(path.join(root, 'src'), ['.tsx', '.ts']);
const enterprise =
  readAllByExt(path.join(root, 'src/components/hr'), ['.tsx']) +
  readAllByExt(path.join(root, 'src/app/(admin)/admin/hr'), ['.tsx']) +
  readAllByExt(path.join(root, 'src/app/(portal)/documents'), ['.tsx']) +
  readAllByExt(path.join(root, 'src/app/(portal)/policies'), ['.tsx']) +
  readAllByExt(path.join(root, 'src/app/(portal)/grievance'), ['.tsx']);
const css =
  fs.readFileSync(path.join(root, 'src/app/globals.css'), 'utf8') +
  fs.readFileSync(path.join(root, 'src/app/system.css'), 'utf8') +
  readAllByExt(path.join(root, 'src'), ['.module.css']);

const api = fs.readFileSync(path.join(root, 'src/lib/api.ts'), 'utf8');
const layout = fs.readFileSync(path.join(root, 'src/app/layout.tsx'), 'utf8');
const vercel = fs.readFileSync(path.join(root, '../vercel.json'), 'utf8');
const manifest = fs.readFileSync(path.join(root, 'src/app/manifest.ts'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'src/sw.ts'), 'utf8');

const requiredRoutes = [
  'src/app/(portal)/attendance/page.tsx',
  'src/app/(portal)/leave/page.tsx',
  'src/app/(portal)/wfh/page.tsx',
  'src/app/(portal)/out/page.tsx',
  'src/app/(portal)/documents/page.tsx',
  'src/app/(portal)/calendar/page.tsx',
  'src/app/(portal)/profile/page.tsx',
  'src/app/(admin)/admin/team/page.tsx',
  'src/app/(admin)/admin/attendance/page.tsx',
  'src/app/(admin)/admin/approvals/page.tsx',
  'src/app/(admin)/admin/reports/page.tsx',
  'src/app/(admin)/admin/month-end/page.tsx',
  'src/app/(admin)/admin/settings/page.tsx',
  'src/app/(admin)/admin/rules/page.tsx',
  'src/app/(admin)/admin/audit/page.tsx',
];

for (const route of requiredRoutes) {
  assert.ok(fs.existsSync(path.join(root, route)), `Missing frontend route contract: ${route}`);
}

assert.ok(contains(app, 'AppErrorBoundary'), 'React error boundary contract missing');
assert.ok(contains(app, 'System health'), 'Administrator system-health view contract missing');
assert.ok(
  contains(app, 'Report time · {timeSpan(rules.today.workStart, rules.today.lateFrom)}'),
  'Attendance reporting-window UX contract missing',
);
assert.ok(
  contains(app, 'employee-attendance-hero'),
  'Overview attendance action module contract missing',
);
assert.ok(
  contains(app, 'navigator.geolocation'),
  'Browser geolocation attendance contract missing',
);
assert.ok(
  contains(app, "get('/admin/system-health')"),
  'Administrator system-health API integration contract missing',
);
assert.ok(contains(app, 'hrms:session-expired'), 'Session-expiry recovery contract missing');
assert.ok(contains(app, 'What needs your attention'), 'Employee action-center contract missing');
assert.ok(
  app.includes('approved this month') || app.includes('approvedWfhThisMonth'),
  'Employee WFH usage visibility contract missing',
);
assert.ok(contains(app, 'Next company holiday'), 'Employee next-holiday contract missing');
assert.ok(
  contains(app, 'Promise.allSettled(['),
  'Employee overview must tolerate partial data outages',
);
assert.ok(
  contains(app, 'attendance action was recorded, but the latest status could not be refreshed'),
  'Attendance success must not be reported as failed when only its refresh fails',
);
assert.ok(
  !contains(app, 'document.querySelector(\'[aria-label="Notifications"]\')?.click()'),
  'Overview notifications action must use a real navigation link',
);
assert.ok(
  contains(app, 'We couldn’t verify WFH access.'),
  'WFH API outage must not be mistaken for disabled eligibility',
);
assert.ok(
  contains(app, 'Retry notifications'),
  'Notification loading failures must offer recovery',
);
assert.ok(
  contains(app, 'outRequest.current+=1'),
  'Out-of-office fetches must be invalidated on unmount',
);
assert.ok(
  contains(
    app,
    'if (requiresDoctorNote && !file) {setError(`Attach a doctor’s note for sick leave',
  ),
  'Sick leave doctor-note validation contract missing',
);
assert.ok(
  contains(app, 'The last day cannot be before the first day.'),
  'Leave date range validation contract missing',
);
assert.ok(
  fs.existsSync(path.join(root, 'src/app/(portal)/notifications/page.tsx')),
  'Employee notifications route contract missing',
);
assert.ok(
  contains(app, "get('/account/notifications')"),
  'Employee notifications API integration contract missing',
);
assert.ok(contains(app, 'Workplace pulse'), 'Administrator workplace pulse contract missing');
assert.ok(contains(app, 'Next to review'), 'Administrator review preview contract missing');
assert.ok(
  contains(app, "get('/admin/approvals')"),
  'Administrator approval queue integration contract missing',
);
assert.ok(contains(api, 'AbortController'), 'API timeout contract missing');
assert.ok(contains(api, 'Z|[+-]'), 'Timezone-aware timestamp parsing contract missing');
assert.ok(contains(api, "credentials: 'include'"), 'HTTP-only session credential contract missing');
assert.ok(!/\balert\s*\(/.test(app), 'Browser alert() should not be used in the production UI');
assert.ok(
  !/\balert\s*\(/.test(enterprise),
  'Enterprise HR actions must not use blocking browser alerts',
);
assert.ok(
  contains(sw, "url.pathname.startsWith('/api/')"),
  'Service worker must exclude API responses',
);
assert.ok(
  contains(sw, "addEventListener('push'") && contains(sw, "addEventListener('notificationclick'"),
  'Phone alerts need a push and a click handler in the service worker',
);
assert.ok(contains(manifest, "display: 'standalone'"), 'PWA standalone display contract missing');
for (const icon of ['icon-192.png', 'icon-512.png'])
  assert.ok(contains(manifest, `src: '/brand/${icon}'`), `App icon ${icon} is missing`);
assert.ok(
  contains(layout, 'rel="apple-touch-icon" href="/brand/apple-touch-icon.png"'),
  'iPhones need a PNG icon for the Home Screen',
);
assert.ok(
  !contains(layout, 'http-equiv="Permissions-Policy"'),
  'Permissions-Policy must be delivered as an HTTP response header, not an HTML meta tag',
);
assert.ok(contains(vercel, 'strict-origin-when-cross-origin'), 'Referrer policy contract missing');

for (const secretName of ['JWT_SECRET', 'DB_PASSWORD', 'GCS_PRIVATE_KEY']) {
  assert.ok(
    !app.includes(secretName) && !api.includes(secretName),
    `Frontend must not contain server secret name: ${secretName}`,
  );
}

assert.ok(
  contains(app, "const attended=rows.filter((r)=>r.status==='ON_TIME'||r.status==='LATE_ENTRY')"),
  'Reports present-day metric contract missing',
);
assert.ok(
  contains(app, 'const open=attended.filter((r)=>!r.check_out_at).length'),
  'Reports open-shift metric contract missing',
);
assert.ok(
  contains(app, "'Present days', presentDays"),
  'Reports present-days label contract missing',
);
assert.ok(contains(app, "'Open shifts', open"), 'Reports open-shifts label contract missing');
assert.ok(contains(app, "'Absent', absent"), 'Reports absent summary contract missing');
assert.ok(contains(app, "'On leave', onLeave"), 'Reports leave summary contract missing');
assert.ok(contains(app, 'WFH'), 'Reports WFH summary contract missing');

assert.ok(
  contains(enterprise, 'lifecycleRequest.current'),
  'Employee lifecycle requests must ignore stale responses',
);
assert.ok(
  contains(enterprise, 'setLifecycle(null)'),
  'Employee lifecycle panel must clear stale employee details',
);
assert.ok(
  contains(enterprise, 'Could not load onboarding tasks.'),
  'Onboarding load failures must be surfaced',
);
assert.ok(contains(enterprise, 'Retrying…'), 'Onboarding task loading must provide retry feedback');

assert.ok(
  contains(enterprise, 'We couldn’t load your policies'),
  'Employee policy errors must offer a clear recovery state',
);
assert.ok(contains(enterprise, 'Try again'), 'Employee policy loading must provide retry feedback');
assert.ok(
  contains(app, "localStorage.getItem('hrms-theme')"),
  'Appearance preference must persist across reloads',
);
assert.ok(
  contains(app, 'document.documentElement.dataset.theme=theme'),
  'Appearance preference must update the document theme',
);
assert.ok(
  contains(css, '--ui-surface: var(--fx-white)'),
  'Light mode must define a semantic white surface',
);
assert.ok(
  contains(css, '--ui-text: var(--fx-charcoal)'),
  'Light mode must define readable brand foreground text',
);
assert.ok(
  contains(css, '--ui-bg: var(--fx-charcoal)'),
  'Dark mode must use the approved charcoal canvas',
);
assert.ok(
  contains(css, '--ui-text: var(--fx-white)'),
  'Dark mode must use readable white foreground text',
);
// These screens once had fixed light colours that dark mode had to override rule by rule. Their
// stylesheets now take every colour from the theme, so a fixed colour is itself the fault.
for (const [name, file] of [
  ['Profile', 'src/app/(portal)/profile/profile.module.css'],
  ['Calendar', 'src/app/(portal)/calendar/calendar.module.css'],
  ['Attendance', 'src/app/(portal)/attendance/attendance.module.css'],
  ['Employee home', 'src/app/(portal)/home.module.css'],
  ['Admin overview', 'src/app/(admin)/admin/admin-home.module.css'],
]) {
  const styles = fs.readFileSync(path.join(root, file), 'utf8');
  assert.ok(contains(styles, 'var(--ui-'), `${name} must follow the active theme`);
  const fixed = styles
    .split('\n')
    .filter((line) => /#[0-9a-f]{3,8}\b/i.test(line) && !/#(?:fff|daaf51|16161a)\b/i.test(line));
  assert.deepEqual(fixed, [], `${name} must not use fixed colours`);
}
assert.ok(
  !contains(css, 'HRMS appearance system — contrast and cross-surface consistency'),
  'Duplicate legacy theme layer must be removed',
);

assert.ok(
  contains(app, 'export function Card(') && contains(app, '...props'),
  'Shared cards must forward ids and accessibility attributes',
);
assert.ok(
  app.includes('profileLoadError') === false,
  'Profile load recovery should use the current explicit loadError state',
);
assert.ok(contains(app, 'setProfileRetry((v)=>v+1)'), 'Profile fetch failure must offer retry');
assert.ok(
  contains(app, 'disabled={!phoneChanged||profileLoading}'),
  'Profile save must be disabled when no phone change is pending',
);
assert.ok(
  contains(app, 'return ()=>{active=false;}'),
  'Calendar fetch must ignore stale responses after year changes',
);
assert.ok(
  contains(app, 'calendar-empty-error'),
  'Calendar API failure must not masquerade as an empty holiday list',
);
assert.ok(
  contains(enterprise, 'const policyRequest=useRef(0)'),
  'Policy fetches must reject stale responses',
);
assert.ok(
  contains(
    enterprise,
    'setPolicies((current)=>current.map((policy)=>(policy.id===id?{...policy,acknowledged:1}:policy)))',
  ),
  'Policy acknowledgements should update locally without reloading the entire page',
);
assert.ok(
  contains(enterprise, 'share the error reference with your HR administrator'),
  'Policy failures must explain the support recovery path',
);
assert.ok(contains(css, '.profile-load-error'), 'Profile load failure needs a styled retry state');
assert.ok(
  contains(css, '.calendar-load-error'),
  'Calendar load failure needs a styled retry state',
);
assert.ok(
  contains(css, '.employee-policy-error'),
  'Policy errors must remain visible in both themes',
);

console.log('Frontend smoke contracts: PASS');

assert.ok(
  contains(
    app,
    'GPS check-in requires both an in-office GPS fix and a matching approved office public egress IP',
  ),
  'Attendance settings must explain the dual-signal anti-spoof policy',
);
assert.ok(
  contains(app, 'office public egress IP'),
  'Office network diagnostics must explain the public IP used for network fallback',
);
assert.ok(
  contains(app, 'if the office public IP changes'),
  'Office network diagnostics must explain how to recover from a changed public IP',
);

assert.ok(
  contains(app, 'export function locationFailureMessage('),
  'Geolocation errors need a shared, code-specific explanation',
);
assert.ok(
  contains(app, 'Chrome could not determine your Mac’s location'),
  'Unavailable position must not be misreported as denied permission',
);
assert.ok(
  contains(app, 'The location request timed out'),
  'Geolocation timeout must show recovery instructions distinct from permission denial',
);
assert.ok(
  contains(app, 'Location permission was denied'),
  'Permission denial must provide Chrome and macOS location settings instructions',
);

assert.ok(
  contains(app, 'locationFailureMessage({code:3}'),
  'A geolocation wait timeout must produce explicit timeout guidance',
);

assert.ok(
  contains(app, 'Promise.allSettled(['),
  'Admin overview and report loaders must tolerate partial API failures',
);
assert.ok(
  contains(app, 'adminDashboardLoaded.current'),
  'Admin dashboard polling must retain loaded data between refreshes',
);
assert.ok(
  contains(app, 'Review queue could not be loaded.'),
  'Admin dashboard must not show a false clear queue on an API failure',
);
assert.ok(
  contains(app, "localStorage.getItem('hrms-people-view')") &&
    contains(app, "if (saved === 'cards' || saved === 'table') setView(saved); } catch {}"),
  'People view must work when local storage is unavailable',
);
assert.ok(
  contains(app, 'peopleRequest.current+=1'),
  'People requests must be invalidated on unmount',
);
assert.ok(
  contains(app, 'attendanceAdminRequest.current+=1'),
  'Admin attendance refreshes must not race',
);
assert.ok(contains(app, 'approvalsRequest.current+=1'), 'Approval queue refreshes must not race');
assert.ok(
  contains(app, 'Review queue unavailable'),
  'Failed approval queue loads must be distinct from an empty queue',
);
assert.ok(
  contains(app, 'attendanceReportLoaded'),
  'Report metrics must distinguish unavailable data from zero records',
);
assert.ok(
  contains(app, 'settingsAvailable'),
  'Settings must not display an editable blank form after a failed settings fetch',
);
assert.ok(
  contains(app, 'auditLoaded.current'),
  'Audit trail fetches must be protected against stale responses',
);
assert.ok(
  contains(css, '.admin-page-error'),
  'Admin error states must be styled with semantic theme tokens',
);
assert.ok(
  contains(css, '.admin-empty-recovery'),
  'Failed admin data panels must remain distinct from empty results',
);

// A company's hours, days off and allowances come from its rules (lib/rules.ts), never from a page.
const screens =
  readAllByExt(path.join(root, 'src/app/(portal)'), ['.tsx']) +
  readAllByExt(path.join(root, 'src/app/(admin)'), ['.tsx']) +
  readAllByExt(path.join(root, 'src/components'), ['.tsx']);
for (const fixed of [
  /\b9:00|\b9:30|\b10:30|\b09:00|9 AM|6 PM/,
  /Monday to|and Sundays|Sundays and (fixed )?holidays/,
  /30-minute|30 min\b/,
  /24,000|24000/,
  /\b(24 hours|12 months|15 days|8-day|8 days|2 days a|4 days a|1 day (a|for))\b/,
])
  assert.equal(screens.match(fixed)?.[0], undefined, `Take this from the rules: ${fixed}`);

// The logos and icons of whichever company a copy belongs to are served from /brand/.
const brandFiles = [
  'mark.svg',
  'horizontal.svg',
  'icon-192.png',
  'icon-512.png',
  'apple-touch-icon.png',
  'report.jpg',
];
for (const company of fs.readdirSync(path.join(root, 'public/brands')))
  for (const file of brandFiles)
    assert.ok(
      fs.existsSync(path.join(root, 'public/brands', company, file)),
      `Add client/public/brands/${company}/${file}`,
    );
const swPublic = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');
for (const worker of [sw, swPublic]) {
  assert.ok(contains(worker, "const CACHE='hrms-shell-v5'"), 'The app shell cache needs its name');
  assert.ok(contains(worker, "'/brand/mark.svg'"), 'The app shell must keep the company mark');
}
