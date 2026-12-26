# Go-live deploy runbook — 21 December 2026

> **Historical.** This describes the earlier Aiven or Google Cloud setup, which is no longer used. The live HRMS runs on Vercel + Firestore: see [`VERCEL_FIRESTORE_OPERATIONS_RUNBOOK.md`](VERCEL_FIRESTORE_OPERATIONS_RUNBOOK.md).

The ordered sequence for putting this release on production. It covers the deploy
itself; `VERCEL_FIRESTORE_OPERATIONS_RUNBOOK.md` remains the reference for the platform
(Aiven procedures, backups, incident response) and is not repeated here.

Read the whole thing once before starting. Steps 1–3 happen **before** any deploy.

---

## The one thing most likely to go wrong

**Migrations do not run by themselves.** Boot applies nothing.

So on Vercel, where there is no boot step you control, the sequence is strictly:

> **migrate first → then deploy**

Deploy first and the new code queries `half_day`, `el_opening_balance` and
`leave_el_max_carry_forward` before those exist. Every leave and report screen 500s.

---

## 1. Before you touch production

- [ ] PR merged into `main`, CI green.
- [ ] **Take a fresh Aiven backup and confirm it exists.** Not the nightly one — a new
      one, now. This is the rollback for steps 2 and 3.
- [ ] Run the migration-017 cleanup check — see
      [`MIGRATION_017_ENCASHMENT_CLEANUP.md`](MIGRATION_017_ENCASHMENT_CLEANUP.md).
      Its final `UPDATE` cancels rows by free-text match and writes no audit row, so the
      `SELECT` must be eyeballed first. **Do not skip this because the migration runner
      will happily run it.**
- [x] ~~Decide the Earned Leave ceiling.~~ **Confirmed as 30 days by the owner on 19 December
      2026**, which is what migration 018 sets `leave_el_max_carry_forward` to, so nothing needs
      changing. It is twice the 15-day annual entitlement and above every current balance, so it
      affects nobody today and first binds in 2028. Changing it later is a settings update, not a
      migration.

## 2. Migrate

From `server/`, with the environment pointed at **production Aiven**:

```bash
npm run db:migrate
```

Use `db:migrate` (`migrate.ts`), not anything else. It preflights, records a SHA-256 per
file, and **refuses to run if an applied file's checksum changed** — which is exactly the
protection you want. Pending for this release:

| Migration | Adds |
|---|---|
| `017_leave_carry_forward_and_half_days.sql` | `half_day`, EL carry-forward columns, `leave_el_carry_from_year`, and the cancelling `UPDATE` from step 1 |
| `018_el_carry_forward_ceiling_and_encashment_index.sql` | `leave_el_max_carry_forward` (**30 days, confirmed policy**), and an index on `leave_encashments (status, created_at)` |

**Before migrating, check what production already recorded.** Until 22 December, migration files
were converted to CRLF line endings on Windows checkouts, so a migration applied from a Windows
machine was recorded with a different checksum than the committed file. That is fixed now
(`server/migrations/.gitattributes`), but a database migrated before the fix may hold the old
hash. Run this against production:

```sql
SELECT version, LEFT(checksum, 8) FROM schema_migrations WHERE version >= '017' ORDER BY version;
```

The committed files hash to `a09acb42…` (017) and `ab1d900a…` (018). No rows means neither is
applied yet, which is the expected case. A row with a different value means that migration was
applied from a Windows checkout: the schema is fine, but `migrate.ts` will refuse to continue.
Correct only that row's checksum to the committed file's full SHA-256, then migrate.

If it refuses with a checksum error, **stop**. Do not edit the file to make it pass; that
breaks every other environment. Work out why the file differs first.

## 3. Set environment variables

### Boot fails without these

`assertProductionConfiguration` throws on start when `NODE_ENV=production` and any are
missing, so a mistake here is a dead deployment, not a silent problem:

| Variable | Requirement |
|---|---|
| `JWT_SECRET` | **≥ 32 bytes.** Changing it signs everyone out. |
| `APP_ORIGIN` | The exact production portal origin. |
| `GOOGLE_CLIENT_ID` | Must match the client's `.env.local`, or nobody signs in. |

`db.mts` additionally throws without `DB_NAME`, `DB_USER` and `DB_PASSWORD`.

### Set these for this release

Not required to boot, but wrong-by-default on serverless:

| Variable | Set to | Why |
|---|---|---|
| `DB_CONNECTION_LIMIT` | `2` | Each serverless instance keeps its own pool. The default of 10 per instance will exhaust Aiven's connection cap under load. |
| `DB_MAX_IDLE` | `1` | Stops idle connections accumulating across warm instances. |
| `DB_SSL_CA` | Aiven's CA certificate | **Without it TLS falls back to `REQUIRED`** — encrypted but *unverified*, so the connection is not protected against an active attacker. The server logs `db_tls_unverified` when this happens. With it, TLS verifies the CA. |

### Check these are already right

| Variable | Note |
|---|---|
| `BLOB_READ_WRITE_TOKEN` | Required in production for private file storage. `/api/health/ready` reports `not_configured` without it. |
| `EMAIL_OUTBOX_CRON_SECRET` | **≥ 32 characters**, or `/api/health/ready` reports the outbox runner `not_configured` and nothing drains the queue. |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` / `SMTP_FROM` | Mail is a durable outbox, so a misconfiguration retries rather than loses mail — but no notification reaches anyone until it is right. |
| `SMTP_REQUIRED` | Set `true` once SMTP is proven, so a broken mail path surfaces instead of passing quietly. |
| `HR_NOTIFICATION_EMAIL` | Where HR notifications land. |
| `TRUST_PROXY` | **Leave unset on Vercel.** `index.mts` already sets `trust proxy` to `1` when `VERCEL=1`. Setting it by hand can only make this worse. |
| `OFFICE_NETWORK_IPS` | **Exact IP literals only**, separated by `;` or `,`. CIDR ranges are silently discarded — see step 5. Empty or unparseable means nobody can check in at all. |
| `DEMO_AUTH_ENABLED` | **Must be unset or `false`.** Demo sign-in is hard-disabled in production regardless, but do not rely on that alone. |

## 4. Deploy, then verify before telling anyone

```bash
curl -s https://<production-origin>/api/health/ready
```

Treat this as the gate. It returns `status: "ok"` only when **all three** hold:

- `database: "ok"` — the pool can reach Aiven
- `private_object_storage: "configured"` — blob token present
- `email_outbox_runner: "configured"` — cron secret ≥ 32 chars

Anything else means a variable from step 3 is missing. `/api/health/live` only says the
process is up and will look healthy on a misconfigured deployment, so do not use it as
your check.

Then, signed in as a real account — not a demo one:

- [ ] Sign in with Google.
- [ ] Submit a leave request, including a **half-day** (new in 017).
- [ ] Approve it as an admin, and confirm the notification email actually arrives.
- [ ] Open the leave and attendance report; confirm the half-day reads as a half-day in
      both the absence column and the attendance split.
- [ ] Open a person in the admin drawer and check the Earned Leave figures.
- [ ] Switch to dark mode on one screen.

## 5. Confirm the office IP allow-list

Traced through `attendance.mts` and `policy.mts`; three things matter, and only one of
them is about trusting the proxy.

**`TRUST_PROXY` needs no attention on Vercel.** `index.mts` sets `trust proxy` to `1`
whenever `VERCEL=1`, and Vercel overwrites `X-Forwarded-For` at its edge, so `req.ip` is
already the real client address. Leave the variable unset.

**The allow-list takes exact IP literals, and nothing else.**
`parseOfficeNetworkIps` splits on `;` or `,` and then runs `net.isIP()` over each entry,
**discarding anything that is not a bare address**. So `203.0.113.0/24` is not a range — it
is silently dropped. Matching is exact string equality. There is no CIDR, mask or wildcard
support anywhere in this path. IPv4-mapped IPv6 (`::ffff:`) is normalised, and IPv6
literals work.

If a CIDR block is the only entry, every entry is discarded, `allowed.length` is `0`, and
you land in the next case.

**It fails closed, which is the right default and the wrong surprise on Monday.**
With `OFFICE_NETWORK_IPS` empty or unparseable in production, `verifyOfficeNetwork` throws
**503 — "Office network verification is not configured"** and *nobody can check in*. The
risk here is not that outsiders get in; it is a 09:00 outage on launch day affecting
everyone.

### Measured on 19 December 2026, from the office wifi

```
OFFICE_NETWORK_IPS=117.198.198.52
```

Sampled 20 times over two minutes on separate connections: `117.198.198.52` every time, so the
router is **not** load-balancing per connection. That rules out the worst case, where check-in
would fail on roughly every other attempt no matter what the list contained.

**But the egress changed once that morning**, from `152.58.17.50` to `117.198.198.52` — two
entirely different carrier ranges, both reported as being on office wifi. Either the router
failed over between two uplinks, or the laptop briefly preferred a tethered phone
(`152.58.x.x` looks like mobile carrier space, `117.198.x.x` like fixed broadband). **This was
not resolved**, and it decides whether one address is enough.

No public IPv6 egress, so an IPv4-only list is sufficient.

So before Monday:

- [ ] **Ask the ISP whether `117.198.198.52` is static or DHCP-assigned.** This is the single
      question whose wrong answer takes attendance down for the whole office.
- [ ] **Ask whether there is a second uplink or failover line.** If so, add its public address
      too — otherwise check-in dies the next time the router flips.
- [ ] Re-run `curl -4 ifconfig.me` from the office on Monday morning before go-live. If it has
      changed over the weekend, the address is dynamic and this control cannot be relied on.
- [ ] Set them as plain literals, semicolon-separated.
- [ ] Test **both directions**: check-in succeeds on office wifi, and is refused on mobile
      data. The success case alone cannot tell a correct allow-list from a broken one.

## 6. Rollback

| Situation | Action |
|---|---|
| App is broken, schema is fine | Roll back the Vercel deployment. 017/018 are additive, so the previous release runs against the new schema. |
| Schema is wrong, or 017's `UPDATE` cancelled real requests | Restore the step-1 backup. There is no down-migration. |
| Only a few requests were wrongly cancelled | Restore them by id from the step-1 `SELECT` output: `UPDATE leave_requests SET status='APPROVED' WHERE id=:id`, then tell those employees — the migration notified nobody. |

Keep the step-1 `SELECT` output with the deployment record. It is the only evidence of
what that statement touched.

## 7. First morning

Watch the 09:00–09:30 check-in window. It is the heaviest concurrent load the system sees
and it has not been load tested. Have the rollback to hand.

---

## Known issues shipping with this release

Deliberate, documented, not forgotten:

- The leave/attendance report loads the whole roster into memory and fans out seven
  queries on a pool of two. Fine at current headcount; the first thing to fix if reports
  slow down.
- Earned Leave overdraft clamps to zero rather than showing a negative balance.
- `leave_el_carry_from_year` is unvalidated — a wrong value silently shifts the whole
  accrual window.
- `npm audit` reports one moderate advisory (semver ReDoS via `jsonwebtoken`) with no fix
  published.
- The backup/restore rehearsal has never run locally: it shells out to `mysqldump`, which
  is not installed on the development host. **CI runs it — confirm that check passed
  before relying on it.**
