# API contract

All routes are prefixed with `/api`. Successful JSON responses use UTF-8. The session is an eight-hour, signed HTTP-only cookie; clients send `credentials: include`. All protected routes enforce authorization on the server.

## Runtime health

| Method | Route | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/health/live` | Public | Process/liveness check; does not depend on MySQL |
| GET | `/health/ready` | Public | Readiness check; verifies MySQL connectivity |
| GET | `/health` | Public | Backward-compatible health check with database verification |

All health responses use `Cache-Control: no-store`. API responses include an `X-Request-ID` correlation header.

## Authentication

| Method | Route | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/auth/google` | Public, rate limited | Verify a Google ID credential; allow only an active pre-authorized email |
| GET | `/auth/me` | Signed in | Current employee profile |
| POST | `/auth/logout` | Public | Clear the session cookie |
| GET | `/auth/demo-users` | Local demo only | List seeded preview accounts |
| POST | `/auth/demo` | Local demo only | Sign in as an active preview account |

## Employee endpoints

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/attendance?from=YYYY-MM-DD&to=YYYY-MM-DD` | Own attendance and fixed-lunch work calculations |
| POST | `/attendance/check-in` | Office GPS + office-network verification, or approved WFH check-in |
| POST | `/attendance/check-out` | Office GPS + office-network verification, or WFH check-out |
| POST | `/attendance/corrections` | Request a missing or incorrect attendance time |
| POST | `/attendance/flex-requests` | Request a 9:00–10:30 flex start |
| GET | `/attendance/exits/current` | Current temporary-exit record |
| POST | `/attendance/exits` | Record temporary exit (no location) |
| PATCH | `/attendance/exits/:id/return` | Close own exit record |
| GET | `/leave/balances` | Own yearly leave balances; `?year=` accepts this year or the next |
| GET/POST | `/leave` | List or apply for leave. The list also carries `covering`: approved leave this person covers, with the name, dates and note only |
| GET | `/leave/cover-options` | Active colleagues who can cover, by name |
| GET | `/leave/planner` | Ideas for the longest breaks over the next year, from the holiday calendar and the person's own balance. Saves nothing |
| DELETE | `/leave/:id` | Withdraw a pending own leave request |
| POST | `/files` | Upload private PDF/JPG/PNG attachment (4 MB limit) |
| GET | `/files/:id` | Download a private attachment after owner/admin check |
| GET/POST | `/wfh` | List or request WFH |
| GET | `/calendar?year=YYYY` | National and company holidays |
| GET | `/months/mine` | Own totals for last month, until HR closes it |
| POST | `/months/mine/confirm` | Confirm those totals (409 if they have changed since they were shown) |
| GET | `/months/payslips/mine` | Own published payslips |
| GET | `/months/payslips/:id/file` | Open a payslip: its owner, or a Super Admin |
| GET/PATCH | `/account/profile` | Own profile and contact number |
| GET | `/account/notifications` | Own notifications |
| POST | `/account/notifications/:id/read` | Mark an own notification read |
| POST | `/account/notifications/read-all` | Mark all own notifications read |
| GET/POST | `/account/alerts` | Phone alerts: the public key and own devices (as hashes), or add this browser |
| DELETE | `/account/alerts/:id` | Stop alerts on one of your own devices |
| GET | `/ask` | Every Ask HR answer for this person. The page finds the right one, so questions are never sent |
| POST | `/internal/timer` | Called by Vercel with `CRON_SECRET`: sends waiting emails and check-out reminders |

Office GPS check-in/check-out JSON uses `{ "method":"GPS", "latitude":18.5, "longitude":73.8, "accuracy":20 }`. The server verifies the request's network identity against the configured `OFFICE_NETWORK_IPS` allow-list and then measures distance from the currently stored office coordinates and radius. WFH uses `{ "method":"WFH" }` and requires an approved WFH record for the date.

Leave JSON uses `{ "type":"SICK", "startDate":"YYYY-MM-DD", "endDate":"YYYY-MM-DD", "reason":"...", "attachmentId":"uuid" }`. A note is required for 3+ consecutive sick leave calendar days. Casual and sick leave draw from the same balance. `coverId` and `handoverNote` (up to 700 characters, only with a cover) are optional: the cover is told when the leave is approved and never sees its type or reason.

`GET /admin/dashboard?warnings=1` adds `warnings`: people with no day off in 90 days, or over 10 net hours on 5 days within two weeks (`server/src/early-warnings.mts`). It reads three months of attendance, so the Overview asks for it once per visit.

## Administrator endpoints

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/admin/dashboard` | Team attendance and pending-request summary |
| GET/POST | `/admin/users` | List/create employee, intern or administrator accounts |
| PATCH | `/admin/users/:id` | Update account, role, status, contact, probation and WFH access |
| GET | `/admin/attendance?from=...&to=...` | Attendance and GPS verification records |
| GET | `/admin/approvals` | Pending leave, WFH, attendance correction and flex requests |
| POST | `/admin/approvals/:type/:id` | Approve/reject a request with an optional note |
| GET/PUT | `/admin/settings` | Office coordinates/radius, GPS accuracy and WFH limit |
| GET | `/admin/reports.csv?from=...&to=...` | Download spreadsheet-compatible CSV |
| GET | `/admin/audit` | Recent sign-in, attendance, approval and settings events |
| GET | `/admin/temporary-exits?date=...` | Temporary exit/return record list |
| POST | `/calendar` | Add or update a company holiday |
| GET | `/months/:month` | A month's totals per person, and the requests still waiting for a decision |
| POST | `/months/:month/ask` | Ask everyone who has not confirmed last month to check it |
| POST | `/months/:month/close` | Lock the month and keep its payroll sheet |
| POST | `/months/:month/reopen` | Super Admin, with a reason |
| GET | `/months/:month/payroll.csv` | The closed month's payroll sheet: days, no salaries |
| GET/POST | `/months/:month/payslips` | Super Admin: list payslips, or upload one PDF (4 MB) matched by the employee code in its name |
| POST | `/months/:month/payslips/publish` | Super Admin: show the checked payslips to their owners |
| DELETE | `/months/payslips/:id` | Super Admin: remove a payslip and its file |

## Database entities

`employees`, `system_settings`, `attendance_records`, `qr_challenges`, `qr_challenge_uses`, `attendance_correction_requests`, `employee_schedule_exceptions`, `flex_start_requests`, `attachments`, `leave_requests`, `wfh_requests`, `temporary_exits`, `company_holidays`, `notifications`, `audit_logs`, `month_closings`, `month_confirmations`, `payslips`, and `schema_migrations`. The QR tables are retained only as legacy schema from the pre-production implementation; the current application exposes no QR attendance flow.

The API returns generic errors for unexpected server failures. Input is validated server-side; employee routes are scoped to the signed-in account, and admin routes check the administrator role before database operations.
