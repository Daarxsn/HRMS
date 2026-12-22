-- Realistic leave history for the parity check, loaded into the local test MySQL only.
-- Covers every leave type, pending/approved/rejected/cancelled, half days, two calendar years,
-- Earned Leave carried forward, encashments and a separation case.
SET @aarav = (SELECT id FROM employees WHERE email='aarav.mehta@example.test');
SET @mira  = (SELECT id FROM employees WHERE email='mira.desai@example.test');
SET @anaya = (SELECT id FROM employees WHERE email='anaya.patel@example.test');
SET @dev   = (SELECT id FROM employees WHERE email='dev.malhotra@example.test');
SET @ishaan= (SELECT id FROM employees WHERE email='ishaan.kulkarni@example.test');
UPDATE employees SET joined_on='2024-01-15', probation_end_date='2024-07-15', el_opening_balance=4.50 WHERE id=@aarav;
UPDATE employees SET joined_on='2025-03-01', probation_end_date='2025-09-01' WHERE id=@mira;
UPDATE employees SET joined_on='2023-06-10', probation_end_date=NULL WHERE id=@anaya;
UPDATE employees SET status='INACTIVE' WHERE id=@ishaan;
INSERT INTO leave_requests (id, employee_id, leave_type, start_date, end_date, days, half_day, reason, status, created_at) VALUES
 (UUID(), @aarav, 'CASUAL',   '2026-02-10','2026-02-11', 2.00, NULL,   'Family function here', 'APPROVED', '2026-02-01 10:00:00'),
 (UUID(), @aarav, 'SICK',     '2026-05-04','2026-05-04', 0.50, 'FIRST','Doctor visit morning', 'APPROVED', '2026-05-03 09:00:00'),
 (UUID(), @aarav, 'EARNED',   '2026-08-17','2026-08-21', 5.00, NULL,   'Summer holiday trip',  'APPROVED', '2026-07-20 12:00:00'),
 (UUID(), @aarav, 'EARNED',   '2027-02-01','2027-02-02', 2.00, NULL,   'Planned break ahead',  'PENDING',  '2026-12-10 08:30:00'),
 (UUID(), @aarav, 'FLOATING', '2026-11-02','2026-11-02', 1.00, NULL,   'Regional festival',    'APPROVED', '2026-10-20 11:00:00'),
 (UUID(), @aarav, 'LEARNING', '2026-10-05','2026-10-05', 1.00, NULL,   'Certification exam',   'APPROVED', '2026-09-30 15:00:00'),
 (UUID(), @aarav, 'CASUAL',   '2026-12-28','2026-12-29', 2.00, NULL,   'Year end personal',    'PENDING',  '2026-12-15 16:00:00'),
 (UUID(), @aarav, 'CASUAL',   '2026-03-02','2026-03-02', 1.00, NULL,   'Rejected one here',    'REJECTED', '2026-02-25 10:00:00'),
 (UUID(), @aarav, 'CASUAL',   '2026-04-06','2026-04-06', 1.00, NULL,   'Withdrawn one here',   'CANCELLED','2026-04-01 10:00:00'),
 (UUID(), @mira,  'SICK',     '2026-06-15','2026-06-17', 3.00, NULL,   'Fever with a note',    'APPROVED', '2026-06-15 07:00:00'),
 (UUID(), @mira,  'EARNED',   '2026-12-24','2026-12-24', 0.50, 'SECOND','Half day before break','PENDING', '2026-12-18 13:00:00'),
 (UUID(), @anaya, 'EARNED',   '2025-12-22','2025-12-26', 5.00, NULL,   'Before carry start',   'APPROVED', '2025-12-01 10:00:00'),
 (UUID(), @anaya, 'EARNED',   '2026-04-13','2026-04-17', 5.00, NULL,   'After carry start',    'APPROVED', '2026-03-20 10:00:00'),
 (UUID(), @dev,   'CASUAL',   '2026-09-07','2026-09-07', 1.00, NULL,   'Intern personal day',  'APPROVED', '2026-09-01 10:00:00');
-- The reseed does not clear encashments, so without this every load would add another set.
DELETE FROM leave_encashments WHERE employee_id IN (SELECT id FROM employees WHERE email LIKE '%@example.test');
INSERT INTO leave_encashments (id, employee_id, days, reason, status, created_at) VALUES
 (UUID(), @aarav, 3.00, 'Year end encashment', 'APPROVED', '2026-06-30 10:00:00'),
 (UUID(), @aarav, 1.00, 'Another small one',   'PENDING',  '2026-12-01 10:00:00'),
 (UUID(), @anaya, 2.00, 'Rejected encashment', 'REJECTED', '2026-05-05 10:00:00'),
 (UUID(), @anaya, 4.00, 'Before carry start',  'APPROVED', '2025-11-11 10:00:00');
INSERT INTO separation_cases (id, employee_id, separation_type, reason, last_working_date, status, created_by, created_at)
 VALUES (UUID(), @anaya, 'RESIGNATION', 'Moving cities', '2027-01-31', 'OPEN', @aarav, '2026-12-01 10:00:00');
