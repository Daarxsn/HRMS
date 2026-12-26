# Moving production to Firebase

> **Historical.** The move is done. The live HRMS went to Firestore on 23 December 2026 through the fresh start, so the copy from Aiven was not used and there is no MySQL to go back to. The live HRMS runs on Vercel + Firestore: see [`VERCEL_FIRESTORE_OPERATIONS_RUNBOOK.md`](VERCEL_FIRESTORE_OPERATIONS_RUNBOOK.md).

The steps to switch the live HRMS from Aiven MySQL to Cloud Firestore, in order. Background and
design are in [`FIREBASE-MIGRATION.md`](FIREBASE-MIGRATION.md). Allow a quiet hour or two: from step 3
until step 6 nobody should be using the HRMS, because anything entered after the copy stays behind
in MySQL.

If the Aiven data cannot be recovered, follow [`FIREBASE-FRESH-START.md`](FIREBASE-FRESH-START.md) instead.

Credentials go into Vercel or a terminal, never into chat, an email or a commit.

## 1. Create the Firebase project (owner)

- [ ] In the [Firebase console](https://console.firebase.google.com), create a project. Note its
      **project ID**.
- [ ] Build → Firestore Database → Create database. Choose **Standard edition**, database ID
      **`(default)`**, location **`asia-south1` (Mumbai)**, and **production mode**. The location cannot be
      changed later.
- [ ] Project settings → Service accounts → Generate new private key. This downloads a JSON file
      that gives full access to the data. Keep it out of the project folder, and delete it once step 5 is done.

## 2. Deploy the rules and indexes

From the `firebase/` folder, signed in with `npx firebase-tools@15.40.0 login`:

```powershell
npx firebase-tools@15.40.0 deploy --only firestore --project <project-id>
```

- [ ] The rules refuse all direct access; only the HRMS server can read the data.
- [ ] Wait until every index says **Enabled** (Firestore Database → Indexes). Until then, some screens
      fail with `FAILED_PRECONDITION`.

## 3. Power Aiven on and bring its schema up to date

- [ ] Upgrade the Aiven service for the month and power it on. The live HRMS comes back with it, so
      tell people not to use it until the move is finished.
- [ ] Take a fresh backup, then follow steps 1 and 2 of
      [`GO_LIVE_DEPLOY_RUNBOOK.md`](GO_LIVE_DEPLOY_RUNBOOK.md) to apply migrations 017 and 018. The new
      code expects their columns and settings.

## 4. Copy the data

In PowerShell, in the `server` folder. `server/.env` must point at Aiven for this step (the old lines are commented out in it);
the copy only reads from it.

```powershell
$env:FIREBASE_PROJECT_ID = "<project-id>"
```

```powershell
$env:FIREBASE_SERVICE_ACCOUNT = Get-Content -Raw "<path to the JSON file>"
```

```powershell
node --env-file=.env --experimental-strip-types scripts/copy-mysql-to-firestore.mts --all --to-production
```

- [ ] Every line starts with `ok`, and the `mysql` and `firestore` counts match.
- [ ] It refuses a project that already has employees. If a first attempt stopped half way and nobody has
      used the new version yet, add `--overwrite`. **Never do that after step 6.**

The copy uses about as many writes as there are rows, plus one for each unique value and month
summary. The free quota has allowed 20,000 writes a day; if the database is larger, use the Blaze
plan for the day.

Emails still waiting in the outbox are copied too, and will be sent once the outbox runs.

## 5. Set the Vercel variables (owner)

Project → Settings → Environment Variables, for Production:

| Variable                   | Value                                                     |
| -------------------------- | --------------------------------------------------------- |
| `DATA_BACKEND`             | `firestore`                                               |
| `FIREBASE_PROJECT_ID`      | the project ID                                            |
| `FIREBASE_SERVICE_ACCOUNT` | the whole contents of the JSON file, marked **Sensitive** |

Leave everything else, including the `DB_*` variables: they are ignored on Firestore and make going
back possible. Do not set `FIRESTORE_EMULATOR_HOST`.

- [ ] Settings → Functions → region: choose Mumbai (`bom1`), next to the database. Each screen makes
      several database calls, so distance is felt.

The server refuses to start if a setting is missing, the JSON is incomplete, or it belongs to another
project. The reason is in the deployment's logs, without the credentials.

## 6. Deploy and check

- [ ] Merge `firebase-migration` into the production branch, or redeploy if it is already merged:
      variables only take effect on a new deployment.
- [ ] `https://<hrms address>/api/health/ready` answers `"database":"ok"`.
- [ ] Sign in as an administrator and an employee. Compare a few leave balances and last month's
      attendance report with the MySQL figures.
- [ ] Check in, request leave and approve it.
- [ ] Look at the deployment logs for `FAILED_PRECONDITION`: the message contains a link that creates the
      missing index.
- [ ] Tell people they can use it again.

## Going back

Set `DATA_BACKEND` to `mysql` and redeploy, while Aiven is still running. Everything entered since
step 6 stays in Firestore and is **not** copied back, so decide within the first day.

## Afterwards

- [ ] Watch reads per day in the Firebase console (Firestore Database → Usage) for the first weeks.
- [ ] Set up Firestore backups. Scheduled backups need the Blaze plan. **Until then there is no backup.**
- [ ] After a few weeks, take a last MySQL backup, stop the Aiven service and remove the `DB_*` variables.
