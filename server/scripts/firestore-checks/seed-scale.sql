-- A company of 30 with a year of normal use, for measuring reads (measure-reads.mjs): about 280
-- attendance days each, leave, WFH, exits, notifications and a busy audit log. Apply after a reseed.
-- Test databases only.
SET SESSION cte_max_recursion_depth = 5000;
SET @today = DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30'));
DELETE FROM temporary_exits; DELETE FROM attendance_correction_requests; DELETE FROM attendance_records;
DELETE FROM leave_requests; DELETE FROM wfh_requests; DELETE FROM notifications; DELETE FROM audit_logs;
UPDATE employees SET joined_on = DATE_SUB(@today, INTERVAL 2 YEAR);

INSERT INTO employees (id, employee_code, full_name, email, role, user_type, title, joined_on)
WITH RECURSIVE n AS (SELECT 1 i UNION ALL SELECT i + 1 FROM n WHERE i < 19)
SELECT UUID(), CONCAT('SCALE-', i), CONCAT('Scale Person ', LPAD(i, 2, '0')), CONCAT('scale', i, '@example.test'),
  'EMPLOYEE', 'EMPLOYEE', 'Employee', DATE_SUB(@today, INTERVAL 2 YEAR) FROM n;

CREATE TEMPORARY TABLE people AS SELECT id, ROW_NUMBER() OVER (ORDER BY employee_code) k FROM employees;

INSERT INTO attendance_records (id, employee_id, attendance_date, check_in_at, check_out_at, check_in_method, check_out_method, status)
WITH RECURSIVE d AS (SELECT @today day, 0 n UNION ALL SELECT DATE_SUB(day, INTERVAL 1 DAY), n + 1 FROM d WHERE n < 365)
SELECT UUID(), p.id, day, TIMESTAMP(day, '03:55:00'), IF(day = @today, NULL, TIMESTAMP(day, '12:45:00')), 'WIFI',
  IF(day = @today, NULL, 'WIFI'), IF((n + k) % 11 = 0, 'LATE_ENTRY', 'ON_TIME')
FROM d JOIN people p WHERE DAYOFWEEK(day) <> 1 AND (n + k) % 13 <> 0;

INSERT INTO temporary_exits (id, employee_id, attendance_id, left_at, returned_at, reason)
SELECT UUID(), a.employee_id, a.id, TIMESTAMP(a.attendance_date, '07:00:00'), TIMESTAMP(a.attendance_date, '07:40:00'), 'Bank'
FROM attendance_records a JOIN people p ON p.id = a.employee_id WHERE (DAYOFYEAR(a.attendance_date) + p.k) % 10 = 0;

INSERT INTO leave_requests (id, employee_id, leave_type, start_date, end_date, days, reason, status)
WITH RECURSIVE n AS (SELECT 1 i UNION ALL SELECT i + 1 FROM n WHERE i < 14)
SELECT UUID(), p.id, ELT(1 + i % 3, 'CASUAL', 'SICK', 'EARNED'), DATE_SUB(@today, INTERVAL i * 26 - k % 13 DAY),
  DATE_SUB(@today, INTERVAL i * 26 - k % 13 DAY), 1, 'Scale test', ELT(1 + i % 5, 'APPROVED', 'APPROVED', 'REJECTED', 'APPROVED', 'APPROVED')
FROM n JOIN people p;

INSERT INTO wfh_requests (id, employee_id, request_date, reason, status)
WITH RECURSIVE n AS (SELECT 1 i UNION ALL SELECT i + 1 FROM n WHERE i < 24)
SELECT UUID(), p.id, DATE_SUB(@today, INTERVAL i * 15 DAY), 'Scale test', 'APPROVED' FROM n JOIN people p;

INSERT INTO notifications (id, employee_id, title, body, read_at, created_at)
WITH RECURSIVE n AS (SELECT 1 i UNION ALL SELECT i + 1 FROM n WHERE i < 60)
SELECT UUID(), p.id, 'Scale test', 'Scale test', IF(i < 4, NULL, UTC_TIMESTAMP()), DATE_SUB(UTC_TIMESTAMP(), INTERVAL i * 7 HOUR) FROM n JOIN people p;

INSERT INTO audit_logs (id, actor_id, action, entity_type, created_at)
WITH RECURSIVE n AS (SELECT 1 i UNION ALL SELECT i + 1 FROM n WHERE i < 200)
SELECT UUID(), p.id, ELT(1 + i % 4, 'ATTENDANCE_CHECK_IN', 'ATTENDANCE_CHECK_OUT', 'AUTH_GOOGLE_SIGN_IN', 'AUTH_LOGOUT'), 'attendance',
  DATE_SUB(UTC_TIMESTAMP(), INTERVAL i * 5 HOUR) FROM n JOIN people p;
