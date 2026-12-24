import assert from '../../tests/support/tolerant-assert.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Resolve from this test file, not process.cwd(), so npm test works from the
// repository root, the server workspace, and CI runners.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const index = fs.readFileSync(path.join(root, 'src/index.mts'), 'utf8');
const docker = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8');
const db = fs.readFileSync(path.join(root, 'src/db.mts'), 'utf8');
const migrate = fs.readFileSync(path.join(root, 'src/migrate.ts'), 'utf8');
const attendance = fs.readFileSync(path.join(root, 'src/routes/attendance.mts'), 'utf8');
// attendance.mts's queries moved to the data layer when it gained a Firestore backend.
const attendanceStore = fs.readFileSync(path.join(root, 'src/store/attendance-store.mts'), 'utf8');
const leave = fs.readFileSync(path.join(root, 'src/routes/leave.mts'), 'utf8');
// leave.mts's queries moved to the data layer when it gained a Firestore backend.
const leaveStore = fs.readFileSync(path.join(root, 'src/store/leave-store.mts'), 'utf8');
const email = fs.readFileSync(path.join(root, 'src/mailer.mts'), 'utf8');
const emailOutbox = fs.readFileSync(path.join(root, 'src/email-outbox.mts'), 'utf8');
// The outbox's storage moved to the data layer when it gained a Firestore backend.
const emailStore = fs.readFileSync(path.join(root, 'src/store/email-store.mts'), 'utf8');
const adminStore = fs.readFileSync(path.join(root, 'src/store/admin-store.mts'), 'utf8');
const approvalStore = fs.readFileSync(path.join(root, 'src/store/approval-store.mts'), 'utf8');
const emailOutboxRoutes = fs.readFileSync(path.join(root, 'src/email-outbox-routes.mts'), 'utf8');
const emailOutboxWorker = fs.readFileSync(path.join(root, 'src/email-outbox-worker.mts'), 'utf8');
const emailOutboxMigration = fs.readFileSync(
  path.join(root, 'migrations/010_email_outbox.sql'),
  'utf8',
);
const emailOutboxWorkflow = fs.readFileSync(
  path.join(root, '../.github/workflows/email-outbox-worker.yml'),
  'utf8',
);

const workplace = fs.readFileSync(path.join(root, 'src/routes/workplace.mts'), 'utf8');
// workplace.mts's queries moved to the data layer when it gained a Firestore backend.
const workplaceStore = fs.readFileSync(path.join(root, 'src/store/workplace-store.mts'), 'utf8');
const admin = fs.readFileSync(path.join(root, 'src/routes/admin.mts'), 'utf8');
const enterprise = fs.readFileSync(path.join(root, 'src/routes/enterprise.mts'), 'utf8');
const hrStore = fs.readFileSync(path.join(root, 'src/store/hr-store.mts'), 'utf8');
const enterpriseMigration = fs.readFileSync(
  path.join(root, 'migrations/006_enterprise_hr.sql'),
  'utf8',
);
const wifiAttendanceMigration = fs.readFileSync(
  path.join(root, 'migrations/007_wifi_attendance_method.sql'),
  'utf8',
);
const validate = fs.readFileSync(path.join(root, 'src/validate.mts'), 'utf8');
const dbTest = fs.readFileSync(path.join(root, 'test/database-smoke.ts'), 'utf8');
const rollback = fs.readFileSync(
  path.join(root, '../.github/workflows/rollback-production.yml'),
  'utf8',
);
const security = fs.readFileSync(path.join(root, 'src/security.mts'), 'utf8');
// The signed-in employee's columns moved to the data layer when it gained a Firestore backend.
const authStore = fs.readFileSync(path.join(root, 'src/store/auth-store.mts'), 'utf8');
const auth = fs.readFileSync(path.join(root, 'src/routes/auth.mts'), 'utf8');
const sessionMigration = fs.readFileSync(
  path.join(root, 'migrations/002_session_revocation.sql'),
  'utf8',
);
const integration = fs.readFileSync(path.join(root, 'test/integration.ts'), 'utf8');
const seed = fs.readFileSync(path.join(root, 'src/seed.ts'), 'utf8');
const clientPkg = fs.readFileSync(path.join(root, '../client/package.json'), 'utf8');
const nextConfig = fs.readFileSync(path.join(root, '../client/next.config.mjs'), 'utf8');
const objectStorage = fs.readFileSync(path.join(root, 'src/object-storage.mts'), 'utf8');
const vercel = fs.readFileSync(path.join(root, '../vercel.json'), 'utf8');
const productionConfig = fs.readFileSync(path.join(root, 'src/production-config.mts'), 'utf8');
const playwright = fs.readFileSync(path.join(root, '../playwright.config.ts'), 'utf8');
const preflight = fs.readFileSync(
  path.join(root, '../.github/workflows/production-preflight.yml'),
  'utf8',
);
const productionSmoke = fs.readFileSync(
  path.join(root, '../.github/workflows/production-smoke.yml'),
  'utf8',
);
// Client UI lives in K2-style Next.js App Router modules under client/src/{app,components,lib}.
const readUiTree = (dir: string): string =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .reduce((acc: string, e: { name: string; isDirectory(): boolean }) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) return acc + readUiTree(p);
      return e.name.endsWith('.tsx') || e.name.endsWith('.ts')
        ? acc + '\n' + fs.readFileSync(p, 'utf8')
        : acc;
    }, '');
const app = readUiTree(path.join(root, '../client/src'));
const main = fs.readFileSync(path.join(root, '../client/src/app/providers.tsx'), 'utf8');
const e2e = fs.readFileSync(path.join(root, '../e2e/smoke.spec.ts'), 'utf8');

assert.match(index, /health\/live/);
assert.match(index, /health\/ready/);
assert.match(index, /APP_VERSION/);
assert.match(index, /BUILD_SHA/);
assert.match(index, /VERCEL_GIT_COMMIT_SHA/);
assert.match(admin, /VERCEL_GIT_COMMIT_SHA/);
assert.match(index, /production-unversioned/);
assert.match(admin, /production-unversioned/);
assert.match(index, /X-Request-ID/);

// HR operations loads ~6 reads per visit; a per-admin cap on reads locked admins out with 429 after ~26 loads.
assert.doesNotMatch(
  enterprise,
  /router\.get\('\/admin\/(overview|assets|policies|separations|security|readiness|learning\/claims|grievances)',\s*adminLimiter/,
  'HR read endpoints must not use the per-admin write limiter',
);
assert.match(
  enterprise,
  /router\.get\('\/admin\/documents\/:id',adminLimiter/,
  'HR document download stays limited',
);
assert.match(enterprise, /router\.post\('\/admin\/assets',adminLimiter/, 'HR writes stay limited');
assert.match(objectStorage, /@vercel/);
assert.match(objectStorage, /access: 'private'/);
assert.match(workplace, /saveObject/);
assert.match(workplace, /readObject/);
assert.match(index, /APP_ORIGIN/);
assert.match(index, /process\.env\.VERCEL === '1' \? 1 : false/);
assert.match(index, /overwrites X-Forwarded-For at its edge/);
assert.match(docker, /USER node/);
assert.match(docker, /STOPSIGNAL SIGTERM/);
assert.match(db, /connectTimeout: 10000/);
// The queue must scale with the pool rather than being a small constant: mysql2 rejects
// past the limit, so a short queue turned any concurrency burst into hard 500s.
assert.match(db, /queueLimit: Math\.max\(100, connectionLimit \* 20\)/);
// Each warm serverless instance keeps its own pool, so the per-instance default stays small.
assert.match(db, /serverless \? 2 : 10/);
assert.match(db, /DB_TRANSACTION_RETRIES/);
assert.match(db, /ER_LOCK_DEADLOCK/);
assert.match(db, /ER_LOCK_WAIT_TIMEOUT/);
assert.match(migrate, /GET_LOCK/);
assert.match(index, /requestTimeout=30000/);
assert.match(index, /headersTimeout=35000/);
assert.match(workplace, /uploadLimiter/);
assert.match(attendance, /attendanceMutationLimiter/);
assert.match(attendance, /verifyOfficeNetwork/);
assert.match(attendance, /method = 'WIFI'/);
assert.match(
  wifiAttendanceMigration,
  /MODIFY COLUMN check_in_method ENUM\('GPS','WIFI','QR','WFH','ADMIN'\)/,
);
assert.match(
  wifiAttendanceMigration,
  /MODIFY COLUMN check_out_method ENUM\('GPS','WIFI','QR','WFH','ADMIN'\)/,
);
assert.match(attendance, /GPS accuracy is too low/);
assert.match(attendance, /z\.enum\(\['GPS','WIFI','WFH'\]\)/);
assert.match(attendance, /OFFICE_NETWORK_IPS/);
assert.doesNotMatch(attendance, /verifyQr|qrToken|'QR'/);
assert.match(leave, /leaveMutationLimiter/);
assert.match(leave, /emailLeaveRequestToAdmin/);
assert.match(leave, /dispatchWorkflowRequestEmails|enqueueHrNotificationEmail/);
assert.match(leave, /replyTo:request\.employeeEmail|dispatchWorkflowRequestEmails/);
assert.doesNotMatch(leave, /gmailAccessToken|sendEmployeeHrEmail/);
assert.match(attendance, /dispatchWorkflowRequestEmails|enqueueHrNotificationEmail/);
assert.match(attendance, /replyTo:employee\.email|dispatchWorkflowRequestEmails/);
assert.doesNotMatch(attendance, /gmailAccessToken|sendEmployeeHrEmail/);
assert.match(attendance, /Attendance correction request/);
assert.match(attendance, /Flexible start request/);
assert.match(workplace, /dispatchWorkflowRequestEmails|enqueueHrNotificationEmail/);
assert.match(workplace, /replyTo:req\.user\.email|dispatchWorkflowRequestEmails/);
assert.doesNotMatch(workplace, /gmailAccessToken|sendEmployeeHrEmail/);
assert.match(workplace, /New WFH request/);
assert.match(workplaceStore, /DATE_FORMAT\(request_date,'%Y-%m-%d'\) AS request_date/);
assert.match(workplaceStore, /request_date: String\(w\.request_date\)\.slice\(0, 10\)/);
assert.match(workplace, /const approvedToday = await hasApprovedWfh\(employee, today\)/);
assert.match(workplaceStore, /request_date=:date AND status='APPROVED'/);
assert.match(workplace, /res\.setHeader\('Cache-Control', 'private, no-store'\)/);
assert.match(
  workplace,
  /req\.user\.wfh_enabled === true \|\| Number\(req\.user\.wfh_enabled\) === 1/,
);
assert.match(
  attendance,
  /req\.user\.wfh_enabled === true \|\| Number\(req\.user\.wfh_enabled\) === 1/,
);
assert.doesNotMatch(attendance, /An approved WFH request is required for today/);
assert.match(
  attendance,
  /const wfhEnabled = req\.user\.wfh_enabled === true \|\| Number\(req\.user\.wfh_enabled\) === 1/,
);
// The approved WFH request for today is the source of truth for a remote check-in.
assert.match(
  attendance,
  /const approvedWfhToday = \(await hasApprovedWfh\(req\.user\.id, date\)\)/,
);
assert.match(
  attendance,
  /let method = input\.workLocation !== 'OFFICE' && \(approvedWfhToday\[0\] \|\| wfhEnabled\) \? 'WFH' : input\.method/,
);
assert.match(attendance, /workLocation: z\.enum\(\['OFFICE'\]\)\.optional\(\)/);
assert.match(
  attendance,
  /const priorAttendance = await getLatestOpenShift\(req\.user\.id, today\)/,
);
assert.match(
  attendanceStore,
  /attendance_date<=:today AND check_out_at IS NULL ORDER BY attendance_date DESC/,
);
assert.match(attendance, /priorAttendance\?\.check_in_method === 'WFH' \? 'WFH' : input\.method/);
assert.match(integration, /A stale GPS-mode client must be promoted to remote check-in/);
assert.match(integration, /WFH eligibility alone must be sufficient for a remote punch/);
assert.match(
  e2e,
  /WFH-enabled employee can check in from the overview without a daily approval or GPS/,
);
assert.match(
  e2e,
  /WFH-enabled employee can check in from Attendance without a daily approval or GPS/,
);
assert.match(integration, /WFH check-out must not require office geolocation/);
assert.match(app, /wfhData\.approvedToday===true/);
assert.match(app, /Your WFH is approved for today/);
assert.match(email, /SMTP_HOST/);
assert.match(email, /SMTP_PASSWORD/);
assert.match(email, /STARTTLS/);
assert.match(email, /AUTH PLAIN/);
assert.match(email, /SMTP_REQUIRED/);
assert.match(email, /HR_NOTIFICATION_EMAIL/);
assert.match(email, /sendHrNotificationEmail/);
assert.match(email, /socket\.destroyed/);
assert.match(email, /responsePromise = this\.readResponse\(\)/);
assert.match(email, /greetingPromise = client\.readResponse\(\)/);
assert.match(admin, /adminMutationLimiter/);
assert.match(admin, /emailTestLimiter/);
assert.match(admin, /sendHrNotificationEmail/);
assert.match(admin, /getHrNotificationEmail/);
assert.match(admin, /system-health/);
assert.match(index, /enterpriseRoutes/);
assert.match(enterprise, /router\.get\('\/policies'/);
assert.match(enterprise, /router\.post\('\/admin\/employees\/:id\/documents'/);
assert.match(enterprise, /Document expiry date cannot be earlier than its issue date/);
assert.match(enterprise, /Unassign this asset before moving it to repair or retiring it/);
assert.match(enterprise, /Published or acknowledged policy content is immutable/);
assert.match(enterprise, /SESSION_REVOKED/);
assert.match(enterprise, /SESSION_REVOKED/);
assert.match(enterprise, /SEPARATION_STARTED/);
assert.match(enterprise, /completed separation cannot be reopened or cancelled/);
assert.match(hrStore, /const result=await transaction\(async\(connection\)=>/);
assert.match(enterpriseMigration, /CREATE TABLE IF NOT EXISTS employee_documents/);
assert.match(enterpriseMigration, /CREATE TABLE IF NOT EXISTS onboarding_tasks/);
assert.match(enterpriseMigration, /CREATE TABLE IF NOT EXISTS company_assets/);
assert.match(enterpriseMigration, /CREATE TABLE IF NOT EXISTS company_policies/);
assert.match(admin, /officeNetwork/);
assert.match(admin, /mysql_version/);
assert.match(validate, /request_id:req.requestId/);
assert.match(validate, /requestId: req.requestId/);
assert.match(dbTest, /schema_migrations/);
assert.match(rollback, /workflow_dispatch/);
assert.match(rollback, /gcloud artifacts docker images describe/);
assert.match(rollback, /gcloud run deploy/);
assert.match(rollback, /Database migrations: not run during rollback/);
assert.match(security, /session_version/);
assert.match(authStore, /'profile_photo_key',\s*'wfh_enabled',\s*'joined_on'/);
assert.match(authStore, /'session_version'/);
assert.match(security, /getEmployeeById\(payload\.sub\)/);
assert.match(security, /Your session has been revoked/);
assert.match(security, /platformFor/);
assert.match(security, /requirePeople/);
assert.match(security, /Administrator access is required/);
assert.match(security, /algorithms: \['HS256'\]/);
// Google identity linking must be atomic on both backends: a MySQL row lock, and a Firestore
// transaction that re-reads the employee inside it. The route delegates to claimGoogleSignIn.
assert.match(auth, /claimGoogleSignIn\(email, claims\.sub\)/);
assert.match(
  authStore,
  /SELECT \$\{userSelect\}, google_subject FROM employees WHERE LOWER\(email\)=:email AND status='ACTIVE' LIMIT 1 FOR UPDATE/,
);
assert.match(authStore, /transaction\(async \(connection\) =>/);
assert.match(authStore, /db\.runTransaction\(async \(tx\) =>\s*\{\s*const snap = await tx\.get\(/);
assert.match(authStore, /session_version/);
assert.match(auth, /publicUser/);
assert.match(auth, /AUTH_LOGOUT/);
assert.match(sessionMigration, /ADD COLUMN session_version/);
assert.match(integration, /API integration smoke verification: PASS/);
assert.match(seed, /NODE_ENV === 'production'/);
assert.match(seed, /Database seeding is disabled in production/);
assert.match(clientPkg, /--port 3000/);
assert.match(nextConfig, /127\.0\.0\.1:3001/);
assert.match(playwright, /127\.0\.0\.1:3000/);
assert.match(preflight, /Verify Secret Manager versions/);
assert.match(preflight, /Verify private attachment bucket/);
assert.match(preflight, /Verify production demo authentication is disabled/);
assert.match(productionSmoke, /Check protected routes/);
assert.match(productionSmoke, /Production Smoke Test/);
assert.match(app, /GoogleLogin/);
assert.match(app, /Use the Google account your administrator added/);
assert.doesNotMatch(app, /Choose an account|Continue to preview|demoEmail|demo\.enabled/);
assert.match(e2e, /signInDev/);
assert.doesNotMatch(e2e, /Choose an account|Continue to preview/);
assert.match(app, /post\('\/admin\/email-test'\)/);
assert.match(app, /Send a test email/);
assert.match(app, /<dt>HR mailbox<\/dt>/);
assert.doesNotMatch(app, /requestGmailAccess\(\)\s*;?\s*await api\('\/leave/);
assert.doesNotMatch(app, /requestGmailAccess\(\)\s*;?\s*await api\('\/workplace\/wfh/);
assert.doesNotMatch(
  app,
  /requestGmailAccess\(\)\s*;?\s*await post\('\/attendance\/(corrections|flex-requests)/,
);
assert.doesNotMatch(main, /gmail\.send|GmailAccessBridge|useGoogleLogin/);
assert.match(index, /Permissions-Policy/);
assert.match(index, /assertProductionConfiguration\(process\.env\)/);
assert.match(productionConfig, /Set a private JWT_SECRET of at least 32 bytes in production/);
assert.match(index, /private_object_storage/);
assert.match(objectStorage, /getObjectStorageReadiness/);
assert.match(objectStorage, /BLOB_READ_WRITE_TOKEN/);
assert.match(objectStorage, /access:'private'|access: 'private'/);
assert.match(enterprise, /router\.use\('\/admin', requireAdmin\)/);
assert.match(enterprise, /add\('private_object_storage'/);
assert.match(hrStore, /employee_documents WHERE id=:id AND employee_id=:employee/);
assert.match(enterprise, /getOwnDocument\(req\.params\.id, req\.user\.id\)/);
assert.match(validate, /LIMIT_FILE_SIZE/);
assert.match(auth, /googleLoginLimiter/);
assert.match(auth, /claims\.email_verified !== true/);
assert.match(emailOutboxMigration, /uq_email_outbox_dedupe_key/);
// A message must never be leased to two workers: row locks on MySQL; on Firestore a transaction per
// message that re-checks it is still pending.
assert.match(emailStore, /FOR UPDATE SKIP LOCKED/);
assert.match(emailStore, /if \(!claimable\(row\)\) return null;/);
assert.match(emailStore, /lease_until/);
assert.match(emailStore, /row\?\.status !== 'PROCESSING' \|\| row\.lock_token !== token/);
assert.match(emailOutbox, /EMAIL_OUTBOX_MAX_ATTEMPTS/);
assert.match(emailOutbox, /retryBackoffMs/);
assert.match(emailOutbox, /SMTP delivery is not configured/);
assert.match(emailOutbox, /messageIdFor/);
assert.match(emailOutboxRoutes, /EMAIL_OUTBOX_CRON_SECRET/);
assert.match(emailOutboxMigration, /CREATE TABLE IF NOT EXISTS email_outbox/);
assert.match(emailOutboxMigration, /UNIQUE KEY uq_email_outbox_dedupe_key/);
assert.match(emailOutboxWorker, /processEmailOutboxBatch/);
assert.match(emailOutboxWorkflow, /cron: '.*\/5 \* \* \* \*'/);
assert.match(leave, /outboxId/);
assert.match(workplace, /outboxId/);
assert.match(attendance, /outboxId/);
assert.doesNotMatch(app, /https:\/\/www\.googleapis\.com\/auth\/gmail\.send/i);
assert.doesNotMatch(main, /scope=[^\n]*gmail\.send/i);
assert.match(security, /httpOnly: true/);
assert.match(security, /secure: process\.env\.NODE_ENV === 'production'/);
assert.match(security, /sameSite: 'lax'/);
assert.match(
  security,
  /Number\(payload\.session_version\) !== Number\(rows\[0\]\.session_version\)/,
);
assert.match(vercel, /img-src 'self' data: blob: https:\/\/\*\.googleusercontent\.com/);

assert.match(workplace, /router\.post\('\/calendar', requireAdmin/);
assert.match(enterprise, /router\.get\('\/employee\/documents'/);
assert.match(hrStore, /employee_documents WHERE id=:id AND employee_id=:employee/);
assert.match(enterprise, /getOwnDocument\(req\.params\.id, req\.user\.id\)/);

assert.match(admin, /router\.get\('\/reports\.csv'/);
assert.match(admin, /Content-Type','text\/csv; charset=utf-8/);
assert.match(admin, /Cache-Control','private, no-store/);
assert.match(admin, /\^\[=\+\\-@\\t\\r\]/);
assert.match(admin, /work_minutes_after_fixed_lunch/);
assert.match(admin, /late_threshold/);
assert.match(admin, /fixed_lunch_minutes/);
assert.match(admin, /getSetting\('fixed_lunch_minutes'\)/);
assert.match(admin, /netWorkedMinutes\(r\.check_in_at,r\.check_out_at,lunch\)/);
assert.match(admin, /leave_casual_sl_entitlement/);
assert.match(admin, /leave_earned_entitlement/);
assert.match(admin, /leave_floating_entitlement/);
assert.match(attendance, /late_threshold/);
assert.match(admin, /attendanceStatus\(checkIn, approvedStart, String\(lateThreshold/);

const filesSeedForAudit = fs.readFileSync(path.join(root, 'src/seed.ts'), 'utf8');
const workflowMigration = fs.readFileSync(
  path.join(root, 'migrations/008_attendance_workflow_integrity.sql'),
  'utf8',
);

// Regression checks for the October 2026 forensic audit fixes.
assert.match(filesSeedForAudit, /setting_value=VALUES\(setting_value\)/);
assert.match(leave, /leaveBalanceSummary/);
assert.match(leave, /input\.type === 'SICK' \? 'Sick leave'/);
// Leave submission must refuse days that overlap a pending or approved WFH request, on both backends.
assert.match(
  leaveStore,
  /FROM wfh_requests WHERE employee_id=:employee AND status IN \('PENDING','APPROVED'\) AND request_date BETWEEN :start AND :end/,
);
assert.match(leaveStore, /mine\('wfh_requests'\)\.where\('status', 'in', ACTIVE\)/);
assert.match(leaveStore, /A pending or approved WFH request already exists during those dates/);
assert.match(attendanceStore, /pending attendance correction already exists/);
assert.match(attendance, /OFF_PREMISES/);
assert.match(attendance, /Browser coordinates are client-controlled/);
assert.match(attendance, /verifyOfficeNetwork\(req\);\s*method = 'GPS'/);
assert.match(attendance, /approvedStartByDate/);
assert.match(admin, /approvedStartByEmployeeDate/);
// Admin SQL lives in the data layer, where each function has a MySQL and a Firestore version.
assert.doesNotMatch(admin, /from '\.\.\/db\.mts'/);
assert.match(adminStore, /uniqueGuard\('employees_email'/);
assert.match(adminStore, /email_lower/);
// Approvals take the same lock as the employee's own submissions, and declining WFH frees the day.
assert.match(approvalStore, /SELECT id FROM employees WHERE id=:employee FOR UPDATE/);
assert.match(approvalStore, /lockRef\(`employee-requests__\$\{item\.employee_id\}`\)/);
assert.match(approvalStore, /uniqueGuard\('uq_wfh_active_employee_day', item\)/);
assert.match(workplaceStore, /A pending or approved WFH request already exists for this date/);
assert.match(workplaceStore, /uniqueGuard\('uq_wfh_active_employee_day'/);
assert.match(workflowMigration, /uq_wfh_active_employee_day/);
assert.match(workflowMigration, /OFF_PREMISES/);

// Phase 3: Workflow Robustness & Database Concurrency contracts
assert.match(db, /ER_LOCK_DEADLOCK/);
assert.match(db, /PROTOCOL_CONNECTION_LOST/);
assert.match(db, /Math\.random\(\) \* 30/); // Jittered backoff
assert.match(workplace, /The file contents do not match the selected document type/);
assert.match(workplace, /Readable\.from\(object\.buffer\)\.pipe\(res\)/);
assert.match(workplace, /router\.delete\('\/calendar\/:date'/);
assert.match(workplace, /National statutory holidays cannot be deleted/);

const clientApp = readUiTree(path.join(root, '../client/src'));
assert.match(clientApp, /function DeactivateConfirmModal/);
assert.match(clientApp, /function DeleteHolidayModal/);
assert.doesNotMatch(clientApp, /window\.confirm\('Deactivate/);

// Phase 4: Persistent Session Authentication ("Remember Me" & 30-Day Cookie)
const employeeSessionsMigration = fs.readFileSync(
  path.join(root, 'migrations/012_employee_sessions.sql'),
  'utf8',
);
assert.match(employeeSessionsMigration, /CREATE TABLE IF NOT EXISTS employee_sessions/);
assert.match(employeeSessionsMigration, /session_token_hash CHAR\(64\) NOT NULL UNIQUE/);
assert.match(employeeSessionsMigration, /is_remember_me BOOLEAN NOT NULL DEFAULT FALSE/);

const authRoutes = fs.readFileSync(path.join(root, 'src/routes/auth.mts'), 'utf8');
assert.match(authRoutes, /router\.get\('\/sessions'/);
assert.match(authRoutes, /router\.delete\('\/sessions\/:id'/);
assert.match(authRoutes, /router\.delete\('\/sessions'/);
assert.match(authRoutes, /createAndPersistSession/);

assert.match(security, /parseDeviceName/);
assert.match(security, /30 \* 24 \* 60 \* 60 \* 1000/);

assert.match(clientApp, /Keep me signed in on this device for 30 days/);
assert.match(clientApp, /function ActiveDevicesCard/);

console.log('Production API contracts: PASS');

assert.match(index, /uncaughtException/);
assert.match(index, /unhandledRejection/);
assert.match(index, /X-Request-ID/);

assert.match(
  index,
  /app\.use\('\/api\/auth',rateLimit\([^)]*skip:\(req\)=>req\.method==='GET'&&req\.path==='\/me'/,
  'GET /auth/me must not count against the 40/15min /api/auth limiter',
);
