# Firebase migration — inventory and plan

> **Done.** The live HRMS has run on Firestore since 23 December 2026, started fresh without the Aiven data. The design below (unique guards, `stamped()`, month summaries, read budget) still applies. To run it, see [`VERCEL_FIRESTORE_OPERATIONS_RUNBOOK.md`](VERCEL_FIRESTORE_OPERATIONS_RUNBOOK.md).

Decided by the owner on 22 December 2026, after Aiven retired its free MySQL plan and powered the
production database off. Work happens on the `firebase-migration` branch; `ui-declutter-home`
keeps the working MySQL version until the Firebase one passes the same tests.

**Status: database chosen — Cloud Firestore (owner, 22 December). Every area of the app is ported and
verified. All SQL the app runs is now in `server/src/store/`, beside its Firestore version, and the
reads are cut to fit the free quota (see Read budget). What remains is the data import and cutover: follow
[`FIREBASE-CUTOVER.md`](FIREBASE-CUTOVER.md).**

## Progress

| Area | SQL calls | State |
|---|---:|---|
| Sign-in, sessions, audit, notifications (`security.mts`, `routes/auth.mts`) | 23 | **Done, verified on the emulator** |
| routes/enterprise.mts | 83 | **Done, verified on both backends** |
| routes/admin.mts | 81 | **Done, verified on both backends** |
| routes/attendance.mts | 45 | **Done, verified on the emulator** |
| routes/leave.mts | 28 | **Done, verified on the emulator** |
| routes/workplace.mts | 22 | **Done, verified on the emulator** |
| email-outbox.mts | 13 | **Done, verified on both backends** |
| routes/account.mts | 10 | **Done, verified on the emulator** |
| index.mts, email-routing.mts | 4 | **Done, verified on both backends** |

The data copier (`server/scripts/copy-mysql-to-firestore.mts`) is done and copies all 29 tables.

---

## What has to move

**29 tables:**
attachments, attendance_correction_requests, attendance_records, audit_logs, birthday_passes,
company_assets, company_holidays, company_policies, confidential_grievances, email_outbox,
employee_documents, employee_emergency_contacts, employee_schedule_exceptions,
employee_sessions, employees, employment_history, flex_start_requests, learning_allowances,
leave_encashments, leave_requests, notifications, onboarding_tasks, policy_acknowledgements,
qr_challenge_uses, qr_challenges, separation_cases, system_settings, temporary_exits,
wfh_requests

**About 340 SQL call sites** in the server (an early count; the files below add up to 313, and the
seven in auto-migrate.mts and db.mts are not ported):

| File | Calls |
|---|---:|
| routes/enterprise.mts | 83 |
| routes/admin.mts | 81 |
| routes/attendance.mts | 45 |
| routes/leave.mts | 28 |
| routes/workplace.mts | 22 |
| email-outbox.mts | 13 |
| routes/auth.mts | 12 |
| routes/account.mts | 10 |
| security.mts | 8 |
| auto-migrate.mts | 6 (unused, now deleted) |
| index.mts, email-routing.mts, db.mts | 5 |

Plus 25 transactions, 36 row locks (`FOR UPDATE`), 29 joins and 83 aggregates
(`GROUP BY`, `SUM`, `COUNT`). Those four are where the real work is: they have no direct
Firestore equivalent and each needs redesigning, not translating.

---

## Decision needed first: which Firebase database

| | **Cloud Firestore** | **Firebase Data Connect** |
|---|---|---|
| What it is | NoSQL document database | SQL, on PostgreSQL via Google Cloud SQL |
| Cost | Free tier (Spark plan) within daily quotas | Needs the paid Blaze plan; Cloud SQL is billed after a trial |
| Rewrite size | All 340 call sites, every report redesigned | Port MySQL SQL to PostgreSQL; reports mostly survive |
| Risk | High: joins, aggregates and locking all change shape | Moderate: dialect differences, but the same relational model |

**The free-tier trap with Firestore.** Firestore bills per document read, and the free tier caps
reads per day (check Firebase's current quotas; historically 50,000 a day). Today the
leave-and-attendance report loads roughly 78,000–91,000 rows for one run, and the admin overview
polls four endpoints every 30 seconds for every admin with the page open. Ported as they are,
**a single report run could exhaust the day's free reads**, after which every read fails until
the quota resets, including sign-in. On Firestore those screens must be rebuilt on precomputed
counters, maintained on every write, rather than recalculated on every load.

---

## Plan (applies to either choice; detail depends on the decision)

1. **Data access layer.** Put every query behind one repository module per area, so routes stop
   containing SQL. This is the safe first step either way, and it can be tested against MySQL
   before Firebase is involved.
2. **Schema design.** Map 29 tables to collections (Firestore) or PostgreSQL tables (Data Connect),
   designed around how each screen reads, not around the old tables.
3. **Concurrency.** Rebuild the 25 transactions and 36 row locks: double approval, duplicate
   check-in, leave-balance overdraw. Each gets a test that runs two requests at once.
4. **Reports.** Rebuild the aggregates. On Firestore, as precomputed counters.
5. **Auth and sessions.** Keep Google sign-in. Optionally move to Firebase Authentication.
6. **Data import.** Convert the Aiven export into the new store. **This still needs the Aiven
   data**, which is locked in the powered-off service: one paid month on developer-1 to export it.
7. **Verification.** The existing 79 server tests, 15 policy tests and the e2e suites must pass
   against Firebase before anything switches.
8. **Cutover.** Point Vercel at Firebase, keep the MySQL version deployable as a rollback.

## How it is built

- **One switch.** `DATA_BACKEND=firestore` moves an area onto Firestore; anything else keeps
  MySQL. Each ported area lives in `server/src/store/`, with a MySQL and a Firestore version of
  every function, so the app keeps working while areas move one at a time. **Do not set
  `DATA_BACKEND=firestore` in production until every area is ported**: unported routes would still
  read MySQL while signed-in users came from Firestore.
- **Same values on both backends.** Dates are stored as the exact strings MySQL returns today
  (`YYYY-MM-DD HH:MM:SS`, UTC), and numeric flags stay numbers, so routes and the frontend see
  identical data either way. The strings sort correctly, so range queries still work.
- **Document ids are the MySQL primary keys**, read from MySQL itself rather than assumed
  (`company_holidays` is keyed by `holiday_date`, `system_settings` by `setting_key`).
- **Sessions are looked up by the id inside the signed token**, so the check on every request is
  one direct document read, not a query.
- **`updated_at` is set by hand.** MySQL refreshes it automatically on 13 tables
  (`ON UPDATE CURRENT_TIMESTAMP`); Firestore does not. Every Firestore update to those tables goes
  through `stamped()` in `store/firestore.mts`. The table list was read from `information_schema`.
- **Composite indexes are declared in `firebase/firestore.indexes.json`.** The emulator does not
  enforce them, production does: a query that filters and sorts fails there without its index.
- **Unique constraints become guard documents.** MySQL enforces 14 unique constraints (one
  attendance record per employee per day, one active WFH request per day, unique emails, employee
  codes and Google identities, and more); Firestore has none. Each becomes a document in `_unique`,
  created in the same transaction as the row with `create`, which fails if it already exists and
  turns into the same 409 "That record already exists." the API returned for MySQL's duplicate key.
  The list lives in `UNIQUE_CONSTRAINTS` in `store/firestore.mts`, read from `information_schema`,
  and the copier recreates the guards for existing rows. `employee_sessions.session_token_hash` is
  left out on purpose: it is a hash of a random UUID.
- **Parent-row locks become lock documents.** MySQL serialises an employee's request submissions
  with `SELECT ... FOR UPDATE` on the employee row; Firestore uses a document in `_locks` that every
  such transaction reads first and writes last (`lockRef`).
- **Decimals keep MySQL's string form.** mysql2 returns `DECIMAL(5,2)` as a string such as
  `"2.00"`, and the API passes it through. Firestore stores the same string, so responses match.
- **Every sorted list has a tiebreaker.** Firestore breaks ties by document id in the sort
  direction; MySQL left ties undefined. Every ported MySQL list now ends `, id DESC`, so both
  backends return the same order. Found by the parity check, on WFH requests sharing a date and
  notifications created in the same second.
- **Policy stays put.** `policy.mts` and the balance logic in the route are unchanged; only the
  data loading moved. Balance checks read through the same transaction as the insert they guard.
- **Employees carry `email_lower`** for case-insensitive sign-in lookup. Anything that creates or
  edits an employee must set it.

## Obligations on new code

These follow from the guards. Missing one leaves a guard behind, which then
blocks a legitimate action with a 409.

- **Employee records:** any other code that edits an employee must keep `email_lower` and the
  `employees_email` and `employees_employee_code` guards in step, as `updateEmployee` in
  `admin-store.mts` does; unlinking a Google identity must delete its `employees_google_subject`
  guard.
- **Startup:** production checks only the chosen database. On Firestore, `production-config.mts`
  requires the Firebase settings and `db.mts` ignores the MySQL ones; a misspelt `DATA_BACKEND` stops
  the server instead of falling back to MySQL.
- **Every other table in `UNIQUE_CONSTRAINTS`:** create the guard on insert, move it when a
  constrained column changes, delete it on delete.

## Read budget

Firestore's free tier has allowed 50,000 document reads a day (check the current quota). These are
**measured**, for 30 people with a year of history: `count-reads.mjs` counts what Firestore would
bill, `measure-reads.mjs` prints it per request, and `seed-scale.sql` makes the data. Every request
also pays two reads to check the session, which are included.

| What | Before | Now |
|---|---:|---:|
| Employee's Attendance page, left open | 379 every 30 s: 45,000 an hour | 109 every 15 min: 440 an hour |
| Admin Overview, left open | 144 every 30 s: 17,000 an hour | about 630 an hour when nothing changes, up to about 3,900 when something does every 2 min |
| Notification bell, per signed-in person | 52 every 60 s: 3,100 an hour | 3 every 5 min: 36 an hour |
| Attendance report, one year | 10,753 | 1,577 |
| Leave-and-attendance summary, one year | 8,910 | 822 |
| HR page, on opening | 1,898, and again after every change | 682 for the overview, 105 to 1,109 for other tabs, only the open tab after a change |

The Attendance page was not on the original list and was the worst: one person leaving it open for an
hour would have used the day's quota.

How it works:

- **Month summaries.** `attendance_months` holds one document per employee per month, with a copy of
  each day's record and its number of temporary exits. Any range longer than a day reads those.
  `attendance_records` stays the source of truth: every write goes through `createAttendance` or
  `updateAttendance` in `store/attendance-months.mts`, which change both in one transaction. **Never
  write `attendance_records` any other way.** The copier builds the summaries for imported data, and
  `months.mjs` checks that they match.
- **Notifications.** The bell polls an unread count. The list loads when the bell or the
  Notifications page is opened, on the home page, and when the count changes after that.
- **Overview.** Every 2 minutes it asks `/admin/latest-change` whether the audit log has grown today,
  and reloads only if so, plus once every 15 minutes because lateness and absence move with the clock.
- **HR page.** A tab loads its data when first opened. A change reloads that tab and drops the rest.

What this costs in freshness: a new notification shows within 5 minutes (or on returning to the
tab after a minute away) instead of 1, and the Overview is up to 2 minutes behind instead of 30 seconds.

What is still expensive: the HR Security tab (998, it reads a week of audit entries), the HR overview
(674) and year-long reports. A normal day fits the free quota, but a day of many year-long reports
could still exceed it, after which every read fails until it resets, including sign-in. The paid
Blaze plan removes that risk by billing reads beyond the free quota. Watch the usage page in the
Firebase console for the first weeks.

## Parity: the main correctness check

`server/scripts/firestore-checks/parity.mjs` sends the same read-only requests to a MySQL-backed
API (port 3101) and a Firestore-backed API (port 3201) holding identical data, and requires
identical responses. Load the data with a reseed, `seed-leave-history.sql`,
`seed-attendance-history.sql`, `seed-admin-today.sql`, `seed-hr.sql` and the copier. (`leave.mjs` instead needs a plain reseed: the history uses up the balance it encashes.) It
catches what scenario tests miss, because it compares every field of every response.

## Testing locally

The Firestore emulator runs offline with any project id starting with `demo-`. firebase-tools 16
needs Java 25; 15.40.0 works with Java 21:

```bash
npx -y firebase-tools@15.40.0 emulators:start --only firestore --project demo-hrms
```

with a `firebase.json` setting the Firestore port to 8085. Then copy the test data and run the
checks in `server/scripts/firestore-checks/`.

To reset the emulator between runs, wipe it rather than re-copying (the copier overwrites but does
not delete documents a test created):

```bash
curl -X DELETE "http://127.0.0.1:8085/emulator/v1/projects/demo-hrms/databases/(default)/documents"
```

A reseed does not undo everything the history fixtures change: encashments and an Earned Leave
opening balance stay behind, which makes `leave.mjs` and `test:integration` fail. Run
`clear-leave-history.sql` first. `test:integration` also trips over requests from its own earlier
runs, so give it a new database (create, `db:migrate`, `db:seed`), as CI does.

The leave routes rate-limit each person to 20 changes per 15 minutes, in memory; restart the test
API if a run uses up the allowance.

**Verified on 22 December:**
- `sign-in-flow.mjs`: 22 of 22 — sign-in, session listing, revoking one device, revoking all
  others, logout, sign-out everywhere (`session_version` bump), deactivated accounts, unknown
  emails, forged and missing cookies, and audit entries written during the run.
- `google-linking.mts`: 6 of 6 — including six simultaneous first sign-ins with different Google
  identities, of which exactly one is linked.
- `account.mjs`: 25 of 25 — profile and manager lookup, phone updates (and `updated_at` moving),
  notifications listed newest-first and only your own, marking read without touching another
  employee's, read-all, and profile photos: upload, the same bytes back, replace, a fake image
  refused, delete, and four simultaneous uploads leaving no orphaned files on disk.
- `workplace.mjs`: 40 of 40 — the holiday calendar (add, rename keeping `created_at`, delete,
  national holidays protected), WFH validation, the active-day guard, conflicts with leave
  (half-day leave correctly not blocking), attendance and other requests, cancellation releasing the
  guard, and private attachments visible only to their owner, admins and the employee whose leave
  uses them. Under concurrency: five simultaneous requests let exactly the two remaining
  monthly-cap slots through, and five simultaneous requests for one day created exactly one.
- `parity.mjs`: 25 of 25 identical — balances, history, encashments and eligibility for five
  employees (including an intern, carried-forward Earned Leave, an open separation and every
  leave type and status across two years), the admin encashment list, WFH, the calendar, the
  profile and notifications.
- `leave.mjs`: 33 of 33 — balances shown per year, overlap and conflict rules, half-day leave
  alongside WFH, the Learning cap per quarter, intern rules, withdrawal, encashment tenure and
  balance, and under concurrency: six simultaneous requests taking exactly what the pool holds,
  three simultaneous full-balance encashments accepting one, and two simultaneous reviews
  accepting one with one notification.
- `attendance.mjs`: 56 of 56 — check-in on and off the office network (Wi-Fi, GPS inside and
  outside the geofence, GPS still needing the office network), standing-WFH promotion and WFH
  refused without permission, leave covering the day, earlier open shifts reported but untouched,
  values stored in MySQL's DECIMAL, TIME and DATETIME formats, the audit entry written in the same
  transaction, check-out (OFF_PREMISES fallback, short-shift flag, birthday pass claimed, WFH shifts,
  today's shift closed before an older one), corrections, flex starts and temporary exits. Under
  concurrency: five simultaneous check-ins make one record; four simultaneous check-outs,
  exits, corrections and flex requests each succeed exactly once.
- `email-outbox.mts`: 34 of 34 on MySQL and 34 of 34 on Firestore, the same assertions against
  both — one message per deduplication key even for six simultaneous requests, oldest-first batches
  capped at ten, backoff, the eighth failure being final, administrator retry, leases (renewal,
  loss, expiry, recovery), manager and HR addressing, and four simultaneous workers sending each
  message exactly once. A fake sender is used; nothing is emailed.
- `admin.mjs`: 79 of 79 on MySQL and 79 of 79 on Firestore, the same assertions against both —
  creating and editing people (duplicate emails and codes refused in any letter case, a changed
  email freeing the old one), every role guard, sessions ended by a role change, opening balances,
  settings, all four kinds of approval with every conflict, WFH days released when declined,
  corrections creating or amending a day, leavers, photos, announcements, the audit log and failed
  emails. Under concurrency: four simultaneous creations with one email make one employee, four
  simultaneous decisions on a request count once, and two super admins stepping down together
  leave one.
- `month-close.mjs` (added 26 December): 87 of 87 on both — closing, the lock on corrections,
  leave, late decisions and holidays, requests arriving while the month closes, reopening, and
  who can upload, publish and open payslips.
- `phone-alerts.mjs` (added 26 December): 39 of 39 on both — turning alerts on and off, what an alert
  may say, devices that are gone, the timer's secret, the check-out reminder and Ask HR. Start the
  API with `push-stub.mjs` (its first lines say how), so nothing is sent to a real phone.
- `handover.mjs` (added 26 December): 34 of 34 on both — who can cover for leave and what they may
  see, the leave planner, and the early warnings.
- `enterprise.mjs`: 60 of 60 on MySQL and 60 of 60 on Firestore, the same assertions against both —
  onboarding tasks, employment history, emergency contacts, HR documents (only their owner and HR
  can open them, archived ones vanish), assets, policy publishing and the rule that acknowledged
  content cannot change, separations and the exit record, ending sessions, the overview and
  readiness checks, learning claims, birthday passes, and grievances, where an anonymous report is
  checked to leave no trace of its sender in the report, the audit log or the email. Under
  concurrency: four separations for one person open one case, four claims take only what the budget
  holds, three reviews decide once, four assets with one tag create one, and two super admins
  separating each other leave one.
- The Firestore suites above were rerun with **no MySQL reachable** from the API: nothing ported
  still depends on it. The readiness check reports 503 within 5 seconds if Firestore is unreachable.
- `parity.mjs`: now 35 of 35, adding attendance history (one month and one year, for four
  employees, with stored and synthesised days and approved late starts) and the current exit.
- `parity.mjs`: now 61 of 61, adding every admin list and report over a day, a month and a year,
  the CSV export and per-employee summaries.
- `parity.mjs`: now 88 of 88, adding every HR list, the overview, employee records, and the policy,
  document, learning and birthday screens employees see.
- `google-linking.mts` now 7 of 7, including the Google-identity guard.
- `parity.mjs`: now 89 of 89, adding the unread count. Also 20 of 20 identical on `seed-scale.sql`
  data: every attendance report and export over a day, a month, a year and a range starting mid-month.
- `months.mjs`: after each suite that writes attendance, and after the browser tests, every month
  summary matches its records and exits.
- The desktop browser tests on the Firestore backend: 32 passed, 3 skipped, as on MySQL.
- MySQL mode unchanged: typecheck, lint, 79 server tests, 15 policy tests, e2e 32 desktop and 33 mobile.
- The copier: all 29 tables, document counts matching row counts.

**Running the email worker on Firestore:** the persistent worker (`worker:email`) polls every 5
seconds and each poll costs at least two reads, about 35,000 a day against the free 50,000. Use the
5-minute cron that production already uses, or raise `EMAIL_OUTBOX_POLL_MS`.

**Fixed in the MySQL version along the way:**
- Two super admins demoting themselves at the same moment could leave the company with none. The
  check now locks the super admin rows it counts.
- Creating an employee was two separate writes, so a failure between them left a person with no
  joining record or onboarding tasks. It is now all or nothing.
- Approving a flex start whose reason was over 500 characters would have failed: requests allow
  1,000, the approved exception holds 500. The reason is now shortened.
- Starting a separation several times at once (a double click is enough) opened several cases for the
  same person. Only one now opens.
- Several primary emergency contacts saved at once could all stay primary.
- Handing an asset straight from one person to another kept the first person's assignment date and
  never notified the new holder.
- Opening the home page in several tabs on a birthday could return a pass id that was never stored,
  and claiming a pass wrote a wrong id to the audit log.
- Two super admins completing each other's separation at the same moment could leave the company with
  none; the check now locks the rows it counts, as for demotion.

## What this does not do

It does not bring the HRMS back today. Until step 8, sign-in stays down unless the Aiven service is
upgraded and powered on in the meantime.

## Needed from the owner

- A Firebase project, created in the Firebase console, and its service-account credentials entered
  as environment variables. Never paste credentials into chat.
