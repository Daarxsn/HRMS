# Migration 017 — scoping the encashment cleanup before production

Migration `017_leave_carry_forward_and_half_days.sql` ends with:

```sql
UPDATE leave_requests
SET status = 'CANCELLED'
WHERE leave_type = 'EARNED'
  AND status = 'APPROVED'
  AND reason = 'Approved Earned Leave Encashment';
```

Its purpose is to retire the synthetic `leave_requests` rows the old encashment flow
wrote, now that encashments live in `leave_encashments`. That purpose is correct. The
risk is in how it identifies them.

## Why this needs a human before it runs

It matches on **free text**, under MySQL's default case- and accent-insensitive
collation (`utf8mb4_0900_ai_ci`). Any genuine Earned Leave request whose reason happens
to read `approved earned leave encashment` in any casing is cancelled too — and the
`UPDATE` writes no audit row and sends no notification, so an employee's approved leave
would silently disappear from their calendar with nothing in the audit trail to explain
it. Nobody would notice until that employee did.

The synthetic rows have no marker column, so there is no safer predicate available. The
cleanup is therefore an **operational step with a human check**, not something to let run
unattended.

## Procedure

Run these against production **before** applying 017, in a read-only session.

### 1. See exactly what would be cancelled

```sql
SELECT lr.id, lr.employee_id, e.employee_code, e.full_name,
       lr.start_date, lr.end_date, lr.days, lr.reason, lr.created_at
FROM leave_requests lr
JOIN employees e ON e.id = lr.employee_id
WHERE lr.leave_type = 'EARNED'
  AND lr.status = 'APPROVED'
  AND lr.reason = 'Approved Earned Leave Encashment'
ORDER BY lr.created_at;
```

### 2. Separate the synthetic rows from any real request

A synthetic row was written by the encashment flow, so it should pair with a row in
`leave_encashments` for the same employee. Anything in the first result that does **not**
appear here deserves a second look before it is cancelled:

```sql
SELECT lr.id, lr.employee_id, lr.days AS leave_days,
       enc.id AS encashment_id, enc.days AS encashment_days, enc.status
FROM leave_requests lr
LEFT JOIN leave_encashments enc
  ON enc.employee_id = lr.employee_id
 AND enc.days = lr.days
WHERE lr.leave_type = 'EARNED'
  AND lr.status = 'APPROVED'
  AND lr.reason = 'Approved Earned Leave Encashment';
```

Also check the exact casing actually stored, which the `=` comparison hides:

```sql
SELECT DISTINCT BINARY reason AS exact_reason, COUNT(*) AS rows_matched
FROM leave_requests
WHERE leave_type = 'EARNED'
  AND status = 'APPROVED'
  AND reason = 'Approved Earned Leave Encashment'
GROUP BY BINARY reason;
```

If that returns more than one spelling, at least one group was not written by the old
flow — the flow wrote one fixed string.

### 3. Decide, then run

- **Every row is synthetic** — apply 017 as written.
- **Any row is a real employee request** — record its id, apply 017, then restore that
  row by hand (`UPDATE leave_requests SET status = 'APPROVED' WHERE id = :id`) and tell
  the employee, since they received no notification either way.

Keep the output of step 1 with the deployment record. It is the only evidence of what
this statement touched.

## Why the migration was not edited instead

It is already committed, pushed, and applied on other machines. `migrate.ts` verifies a
SHA-256 checksum for every applied file and refuses to run when one changes, so editing
it would break migrations for everyone who has already applied it. The scoping belongs in
this procedure, not in the file.
