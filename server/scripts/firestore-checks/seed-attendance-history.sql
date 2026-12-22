-- Attendance history for the parity check (parity.mjs): closed, open, GPS, Wi-Fi, WFH and late
-- shifts, a correction flag and approved late starts, for two employees across December 2026.
-- Apply after a reseed and before running the copier. Test databases only.
SET @anaya = (SELECT id FROM employees WHERE email='anaya.patel@example.test');
SET @mira = (SELECT id FROM employees WHERE email='mira.desai@example.test');
SET @admin = (SELECT id FROM employees WHERE email='om.admin@example.test');

-- The reseed clears attendance_records but not schedule exceptions, so make this repeatable.
DELETE FROM employee_schedule_exceptions WHERE id LIKE 'a7710000-%';
DELETE FROM attendance_records WHERE id LIKE 'a7700000-%';

INSERT INTO attendance_records
  (id, employee_id, attendance_date, check_in_at, check_out_at, check_in_method, check_out_method,
   check_in_latitude, check_in_longitude, check_in_accuracy_m, check_in_distance_m,
   check_out_latitude, check_out_longitude, check_out_accuracy_m, status, approved_start_time,
   correction_pending, created_at, updated_at)
VALUES
  ('a7700000-0000-4000-8000-000000000001', @anaya, '2026-12-01', '2026-12-01 03:52:10', '2026-12-01 12:41:00', 'GPS', 'GPS',
   18.5204303, 73.8567437, 12.50, 40.25, 18.5204100, 73.8567000, 9.00, 'ON_TIME', NULL, 0, '2026-12-01 03:52:10', '2026-12-01 12:41:00'),
  ('a7700000-0000-4000-8000-000000000002', @anaya, '2026-12-02', '2026-12-02 04:31:00', '2026-12-02 13:02:30', 'WIFI', 'OFF_PREMISES',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'LATE_ENTRY', NULL, 1, '2026-12-02 04:31:00', '2026-12-02 13:02:30'),
  ('a7700000-0000-4000-8000-000000000003', @anaya, '2026-12-03', '2026-12-03 05:05:00', '2026-12-03 13:30:00', 'WIFI', 'WIFI',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'ON_TIME', '10:30:00', 0, '2026-12-03 05:05:00', '2026-12-03 13:30:00'),
  ('a7700000-0000-4000-8000-000000000004', @anaya, '2026-12-04', '2026-12-04 03:58:00', NULL, 'WFH', NULL,
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'ON_TIME', NULL, 0, '2026-12-04 03:58:00', '2026-12-04 03:58:00'),
  ('a7700000-0000-4000-8000-000000000005', @mira, '2026-12-01', '2026-12-01 04:00:00', '2026-12-01 04:20:00', 'GPS', 'WIFI',
   18.5205000, 73.8568000, 5.00, 15.00, NULL, NULL, NULL, 'ON_TIME', NULL, 0, '2026-12-01 04:00:00', '2026-12-01 04:20:00');

INSERT INTO employee_schedule_exceptions (id, employee_id, exception_date, approved_start_time, approved_by, reason, created_at)
VALUES
  ('a7710000-0000-4000-8000-000000000001', @anaya, '2026-12-03', '10:30:00', @admin, 'Clinic appointment', '2026-12-02 10:00:00'),
  ('a7710000-0000-4000-8000-000000000002', @anaya, '2026-12-08', '10:00:00', @admin, 'School run', '2026-12-07 10:00:00');
