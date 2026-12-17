-- Migration 017: Earned Leave carry-forward, half-day leave, and encashment cleanup
-- 1. employees.el_opening_balance: EL days carried in from before the system (HR-editable)
-- 2. leave_requests.half_day: NULL for full-day leave, FIRST/SECOND for a half-day request
-- 3. Default carry-forward start year (system setting)
-- 4. Cancel the fake EARNED rows that approved encashments used to insert. The balance now
--    subtracts approved leave_encashments directly.
-- (No semicolons or apostrophes in comments: the migration runner splits statements on them.)

SET @el_opening_exists = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'employees' AND column_name = 'el_opening_balance'
);
SET @sql_el_opening = IF(@el_opening_exists = 0,
  'ALTER TABLE employees ADD COLUMN el_opening_balance DECIMAL(6,2) NOT NULL DEFAULT 0',
  'SELECT 1'
);
PREPARE stmt_el_opening FROM @sql_el_opening;
EXECUTE stmt_el_opening;
DEALLOCATE PREPARE stmt_el_opening;

SET @half_day_exists = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'leave_requests' AND column_name = 'half_day'
);
SET @sql_half_day = IF(@half_day_exists = 0,
  'ALTER TABLE leave_requests ADD COLUMN half_day ENUM(''FIRST'',''SECOND'') NULL',
  'SELECT 1'
);
PREPARE stmt_half_day FROM @sql_half_day;
EXECUTE stmt_half_day;
DEALLOCATE PREPARE stmt_half_day;

-- Never overwrite a value HR already changed.
INSERT INTO system_settings (setting_key, setting_value) VALUES
  ('leave_el_carry_from_year', '2026')
ON DUPLICATE KEY UPDATE setting_key = setting_key;

UPDATE leave_requests
SET status = 'CANCELLED'
WHERE leave_type = 'EARNED'
  AND status = 'APPROVED'
  AND reason = 'Approved Earned Leave Encashment';
