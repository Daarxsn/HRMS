# SMTP setup and proof — go-live blocker

Email is the last unconfigured dependency. Nothing is lost while it is broken — requests
enqueue into a durable outbox and retry with backoff — but **no employee or HR notification
reaches anyone** until this is done.

There are **two** independent things to get right. SMTP credentials alone are not enough.

---

## Part 1 — SMTP credentials

`smtpConfigured()` in `mailer.mts` returns true only when all of these are set. If any is
missing, mail silently never sends:

| Variable | Notes |
|---|---|
| `SMTP_HOST` | e.g. `smtp.gmail.com` |
| `SMTP_PORT` | Defaults to `587`. Must be 1–65535. |
| `SMTP_USER` | The authenticating account. |
| `SMTP_PASSWORD` | For Gmail/Google Workspace this must be an **app password**, not the account password. |
| `SMTP_FROM` | Falls back to `SMTP_USER` if unset. |
| `SMTP_SECURE` | `false` for port 587 (STARTTLS), `true` for port 465 (implicit TLS). |
| `SMTP_REQUIRED` | Set **`true`** in production, so a broken mail path surfaces instead of passing quietly. |
| `HR_NOTIFICATION_EMAIL` | Who is emailed when a request needs approval. Separate several addresses with commas. Confidential grievances go to the first one only. |

### What to ask for, if someone else controls the mail domain

This is the part with external turnaround, so send the request before configuring anything:

1. A sending account or relay credential for the production domain.
2. If Google Workspace: an **app password** (needs 2FA enabled on that account first).
3. **SPF/DKIM** covering whatever host will send. Without these, mail authenticates fine
   and still lands in spam — which looks identical to "email is broken" from the inside.
4. Confirmation the relay accepts connections from Vercel's egress addresses, if it
   allow-lists by IP.

## Part 2 — the outbox has to be drained

On serverless nothing sends mail inline. Rows sit in the outbox until something calls
`POST /api/internal/email-outbox`. That is a GitHub Actions cron, and it needs **three**
values that must agree:

| Where | Name | Must be |
|---|---|---|
| Vercel env | `EMAIL_OUTBOX_CRON_SECRET` | **≥ 32 characters** |
| GitHub Actions secret | `HRMS_EMAIL_OUTBOX_SECRET` | **byte-identical** to the above |
| GitHub Actions secret | `HRMS_EMAIL_OUTBOX_URL` | `https://<production-api-host>/api/internal/email-outbox` |

The endpoint compares the `Bearer` token with a timing-safe comparison and **rejects any
secret under 32 characters outright**, so a short secret fails closed with no useful error.

`/api/health/ready` reports `email_outbox_runner: "configured"` based only on that secret's
length — it proves the secret is long enough, **not** that the cron is reaching you.

### Two scheduling facts worth knowing

- The cron runs **every 5 minutes** (`*/5 * * * *`). Mail taking a few minutes is expected
  behaviour, not a fault. Don't go debugging a 90-second delay.
- GitHub's scheduled workflows run only from the **default branch**. The workflow is already
  on `main`, so this is fine — but it means the cron does **not** run from a feature branch.
  Scheduled runs are also frequently delayed under load, and GitHub disables them after
  60 days of repository inactivity.

---

## Proving it works — before deploying

Do this against the **throwaway test database**, never the live Firebase project.

From `server/`, with real SMTP values substituted:

```bash
SMTP_HOST=... SMTP_PORT=587 SMTP_USER=... SMTP_PASSWORD=... SMTP_FROM=... \
SMTP_REQUIRED=true EMAIL_OUTBOX_WORKER_ENABLED=true \
DB_HOST=127.0.0.1 DB_PORT=3400 DB_NAME=falchion_hrms_e2e \
DB_USER=root DB_PASSWORD=root DB_SSL_MODE= \
node --experimental-strip-types src/email-outbox-worker.mts
```

With that running, submit a leave request in the app (or POST to `/api/leave`). The worker
drains the row and logs the outcome.

**Read the log line, not the absence of errors:**

| Log | Meaning |
|---|---|
| `email_outbox_delivered` | Accepted by the relay. Now check it actually arrived — including spam. |
| `email_outbox_delivery_failed` with `535` | Credentials rejected. For Gmail, usually an account password where an app password is needed. |
| `email_outbox_delivery_failed` with `ECONNREFUSED` | Wrong host/port, or the relay is blocking the connection. |
| `terminal: true` | Retries exhausted; that row will not be attempted again. |

For reference, the integration suite in this session produced `535`, `ECONNREFUSED` and a
timeout in sequence — that is the suite deliberately exercising retry and backoff with no
SMTP configured, and is the expected local result.

**Delivered is not the same as arrived.** The relay accepting a message says nothing about
SPF/DKIM alignment. The only real proof is a message landing in the HR inbox, so confirm
with the person who owns that mailbox.

## Production checklist

- [ ] All `SMTP_*` variables set in Vercel, `SMTP_REQUIRED=true`
- [ ] `HR_NOTIFICATION_EMAIL` points at the real HR mailbox
- [ ] `EMAIL_OUTBOX_CRON_SECRET` set, ≥32 characters
- [ ] `HRMS_EMAIL_OUTBOX_SECRET` matches it exactly
- [ ] `HRMS_EMAIL_OUTBOX_URL` points at the production API host
- [ ] `/api/health/ready` reports `email_outbox_runner: "configured"`
- [ ] Workflow run triggered manually once, and it succeeded
- [ ] **One real leave request approved end to end, and the email confirmed received**
