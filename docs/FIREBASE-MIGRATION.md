# Firebase migration — inventory and plan

Decided by the owner on 22 December 2026, after Aiven retired its free MySQL plan and powered the
production database off. Work happens on the `firebase-migration` branch; `ui-declutter-home`
keeps the working MySQL version until the Firebase one passes the same tests.

**Status: planning. No application code has changed yet.**

---

## What has to move

**28 tables:**
attachments, attendance_correction_requests, attendance_records, audit_logs, birthday_passes,
company_assets, company_holidays, company_policies, confidential_grievances, email_outbox,
employee_documents, employee_emergency_contacts, employee_schedule_exceptions,
employee_sessions, employees, employment_history, flex_start_requests, learning_allowances,
leave_encashments, leave_requests, notifications, onboarding_tasks, policy_acknowledgements,
qr_challenge_uses, qr_challenges, separation_cases, system_settings, temporary_exits,
wfh_requests

**340 SQL call sites** in the server:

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
| auto-migrate.mts | 6 (unused; deleted, not ported) |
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
2. **Schema design.** Map 28 tables to collections (Firestore) or PostgreSQL tables (Data Connect),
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

## What this does not do

It does not bring the HRMS back today. Until step 8, sign-in stays down unless the Aiven service is
upgraded and powered on in the meantime.

## Needed from the owner

- The choice of Firestore or Data Connect.
- A Firebase project, created in the Firebase console, and its service-account credentials entered
  as environment variables. Never paste credentials into chat.
