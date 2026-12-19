-- Migration 018: Earned Leave accumulation ceiling, and an index for the encashment report window
-- 1. leave_el_max_carry_forward: Earned Leave carries forward across years (migration 017) with
--    no upper bound, so a long-serving employee accumulates without limit and the submit check
--    validates against that uncapped number. This setting caps the carried total.
--    The default of 30 is twice the 15-day annual entitlement and is above every current balance,
--    so it changes no existing employee today. Confirm the figure against the written HR policy.
-- 2. leave_encashments (status, created_at): the carry-forward report window filters on exactly
--    these columns and no existing index leads with status, so it scanned every encashment row.
-- (No semicolons or apostrophes in comments: the migration runner splits statements on them.)

INSERT INTO system_settings (setting_key, setting_value) VALUES
  ('leave_el_max_carry_forward', '30')
ON DUPLICATE KEY UPDATE setting_key = setting_key;

SET @idx_enc_status_created = (
  SELECT COUNT(*) FROM information_schema.statistics
  WHERE table_schema = DATABASE() AND table_name = 'leave_encashments'
    AND index_name = 'idx_encashment_status_created'
);
SET @sql_idx_enc = IF(@idx_enc_status_created = 0,
  'ALTER TABLE leave_encashments ADD INDEX idx_encashment_status_created (status, created_at)',
  'SELECT 1'
);
PREPARE stmt_idx_enc FROM @sql_idx_enc;
EXECUTE stmt_idx_enc;
DEALLOCATE PREPARE stmt_idx_enc;
