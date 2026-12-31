# Production operations runbook: Vercel + Firestore

The live HRMS runs on Vercel (Next.js client and Express API, two services in `vercel.json`) with
Cloud Firestore as its database. It went live on 23 December 2026 with a fresh start; the earlier Aiven
MySQL database is switched off and holds nothing the HRMS uses. Pushing to `main` deploys to real staff.

Real people use this system and attendance decides payroll. **Never run tests, seeds or scripts against the
live Firebase project.** Use the Firestore emulator (`firebase/README.md`) or a disposable MySQL database.

The old Google Cloud workflows (`deploy-production.yml`, `backup-production.yml`, `rollback-production.yml`,
`launch-production.yml`) and the two `aiven-*` workflows do not apply to this setup. Do not run them.
**Production Backup** was switched off in GitHub on 26 December 2026: it backed up a Cloud SQL database that
is no longer used.

## Settings in Vercel

Set these for Production under Project → Settings → Environment Variables. They take effect on the next
deployment. Enter secrets there directly, never in chat, email or a commit. The checks made at startup are in
`server/src/production-config.mts`.

| Variable                                                                                | Purpose                                                                                                               |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `DATA_BACKEND`                                                                          | `firestore`. Without it the server looks for MySQL                                                                    |
| `FIREBASE_PROJECT_ID`                                                                   | The Firebase project ID                                                                                               |
| `FIREBASE_SERVICE_ACCOUNT`                                                              | The whole service-account JSON file, marked Sensitive. It gives full access to the data                               |
| `APP_ORIGIN`                                                                            | The exact public address, scheme and host only                                                                        |
| `JWT_SECRET`                                                                            | Random, at least 32 bytes. Changing it signs everyone out                                                             |
| `GOOGLE_CLIENT_ID`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID`                                      | The same Google sign-in client ID, for the API and the browser                                                        |
| `NEXT_PUBLIC_API_URL`                                                                   | `/api`                                                                                                                |
| `OFFICE_NETWORK_IPS`                                                                    | The office's public internet addresses, separated by semicolons                                                       |
| `BLOB_STORE_ID` or `BLOB_READ_WRITE_TOKEN`                                              | Private file storage. Vercel adds it when the store is linked                                                         |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`      | Email delivery                                                                                                        |
| `EMAIL_OUTBOX_CRON_SECRET`                                                              | At least 32 characters. Must match the GitHub secret below                                                            |
| `CRON_SECRET`                                                                           | Random, at least 32 characters. Vercel sends it to the timer below                                                    |
| `PUSH_PUBLIC_KEY`, `PUSH_PRIVATE_KEY`                                                   | Phone alerts. Without them the switch is hidden. Make the pair once and keep it                                       |

Do not set `FIRESTORE_EMULATOR_HOST` or `DEMO_AUTH_ENABLED`. Any `DB_*` variables left over from Aiven are ignored
and can be removed.

## Putting a change live

1. Run the checks in `CLAUDE.md`, including the browser tests, on a disposable database.
2. If a query changed, compare it with `firebase/firestore.indexes.json`. The emulator does not enforce
   indexes; production does. Deploy new indexes first and wait until each says **Enabled**:
   `npx firebase-tools@15.40.0 deploy --only firestore --project <project-id>`, from `firebase/`.
3. Get the owner's go-ahead, then push to `main`. Vercel deploys it.
4. Open `/api/health/ready`. `status` and `database` should be `ok`, and `build` should be the commit you
   pushed.
5. Look in the deployment logs for `FAILED_PRECONDITION`. The message links to the index that is missing.

There are no migrations to run: the files in `server/migrations/` are for MySQL only.

## Going back

Use **Instant Rollback** in Vercel to return to the previous deployment. This changes the code, not the data, so
first check that the older version can read anything the newer one wrote. Setting `DATA_BACKEND` to `mysql` is no
longer a way back, because there is no MySQL database behind it.

## Backups

**There is no backup of the live data yet.** Firestore's scheduled backups need the paid Blaze plan. Until the
owner turns that on, a deleted or damaged record cannot be recovered.

Once the plan is active: create a daily backup schedule for the `(default)` database, then restore one backup into a
**separate** database and check it before relying on it. Never restore over the live one.

## Email

Requests put emails in a queue; they are not sent straight away. The **Email Outbox Delivery** workflow in GitHub
calls the API to send them, and needs two repository secrets (Settings → Secrets and variables → Actions):

- `HRMS_EMAIL_OUTBOX_URL`: `https://<hrms address>/api/internal/email-outbox`
- `HRMS_EMAIL_OUTBOX_SECRET`: the same value as `EMAIL_OUTBOX_CRON_SECRET` in Vercel

If that workflow is failing, emails are waiting, not lost. Details are in
[`EMAIL_OUTBOX_OPERATIONS.md`](EMAIL_OUTBOX_OPERATIONS.md) and [`SMTP_SETUP.md`](SMTP_SETUP.md).

## The timer

`schedules` in `vercel.json` calls `/api/internal/timer` every 15 minutes. It sends waiting emails and reminds
anyone still checked in 15 minutes after their day ended, once a day. On the free plan Vercel may start a run up to
15 minutes late, so a reminder comes 15 to 45 minutes after the end of the day.

It needs `CRON_SECRET`, and only runs in production. After the first deployment with it, open the project in Vercel →
Observability → Schedules and press **Run Schedule**: the run should say 200. A 401 means the secret is missing or
too short; a 404 means the call did not reach the API. The GitHub workflow above can stay on as a second sender: an
email is never sent by both.

## Phone alerts

Each person turns them on per device, on the Notifications page. On an iPhone, HRMS has to be added to the Home
Screen first. An alert has fixed wording without names, leave types or reasons, and stops when the person signs out.

Make the two keys on your own computer with `npx web-push generate-vapid-keys` and enter them in Vercel. If they are
ever replaced, everyone has to turn alerts on again. An alert that could not be sent is logged as
`phone_alert_failed`; the notification itself is always in HRMS.

## Company rules

Hours, days off, national holidays, leave and benefits are on **Company rules** in the administrator menu.
Only a Super Admin can open it. Until someone saves a change there, the HRMS uses the standard rules in
`server/src/rules.mts`, and the database holds none.

- Until anyone has checked in, a new company's rules have no start date: they apply from the start, and
  default probation dates and opening earned leave already worked out are worked out again. Save them
  before the first check-in.
- Once anyone has checked in, a change can only start on a later day. Days already worked, and months
  already closed, keep the rules they were worked under.
- If days off or national holidays change, leave already asked for or approved from that day is counted
  again, and each person whose leave changes is told. Removing the change counts it back.
- If someone else saved a change after you opened the page, saving is refused once, and the list then shows
  what would really change.
- Everyone sees the new rules from that day. All servers use a saved change within a minute.
- A change that has not started yet can be removed on the same page. One that has started cannot: save the
  old numbers again with a new start date.
- Earned leave is added month by month under each month's rules. The yearly totals for casual, sick and
  floating leave are those in force today for the whole year, so 1 January is the cleanest day to change them.
- Every change is in the audit trail with the old and the new value.

## Once a year

Add the next year's holidays in the HRMS under **Holiday calendar** in the admin menu before 1 January. Republic Day,
Independence Day and Gandhi Jayanti are added automatically.

## When something is wrong

1. Note the time and the reference shown on the error page. It is the request ID in the Vercel logs.
2. Open `/api/health/ready` to see whether the database answers, and whether file storage and email are set up.
3. If the database is failing, check Firestore → Usage in the Firebase console. On the free plan, reads stop for the
   day once the daily quota is used.
4. If it began with a deployment, roll back as above.
5. Do not copy staff details or secrets into the incident notes.
