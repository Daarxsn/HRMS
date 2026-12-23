-- Migration 020: HR decides what a very late check-in counts as
-- late_review is PENDING when someone checks in after the absence cutoff (10:30, or 90 minutes after an
-- approved later start). An administrator then records HALF_DAY, FULL_DAY or LATE_ONLY.
-- NULL means the day never needed a decision.
-- (No semicolons or apostrophes in comments: the migration runner splits statements on them.)

SET @col_late_review = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'attendance_records' AND column_name = 'late_review'
);
SET @sql_late_review = IF(@col_late_review = 0,
  'ALTER TABLE attendance_records ADD COLUMN late_review VARCHAR(16) NULL, ADD COLUMN late_reason VARCHAR(1000) NULL, ADD COLUMN late_review_note VARCHAR(1000) NULL, ADD COLUMN late_reviewed_by CHAR(36) NULL, ADD COLUMN late_reviewed_at DATETIME NULL, ADD INDEX idx_attendance_late_review (late_review)',
  'SELECT 1'
);
PREPARE stmt_late_review FROM @sql_late_review;
EXECUTE stmt_late_review;
DEALLOCATE PREPARE stmt_late_review;
