-- Migration 017: Separate Earned Leave encashment payouts from time-off records
-- An approved encashment is recorded as a leave_requests row so that balance maths stays in
-- one place, but it is a cash payout, not time off. Without a marker the attendance, WFH,
-- flex and leave conflict checks treated it as leave: approving an encashment locked the
-- employee out of check-in for that day and showed them as ON_LEAVE on the admin dashboard.

-- 1. Flag column (idempotent)
SET @col_is_encashment = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'leave_requests' AND column_name = 'is_encashment'
);
SET @sql_is_encashment = IF(@col_is_encashment = 0,
  'ALTER TABLE leave_requests ADD COLUMN is_encashment TINYINT(1) NOT NULL DEFAULT 0',
  'SELECT 1'
);
PREPARE stmt_is_encashment FROM @sql_is_encashment;
EXECUTE stmt_is_encashment;
DEALLOCATE PREPARE stmt_is_encashment;

-- 2. Backfill deduction rows written before the flag existed. These were always inserted by
--    the encashment approval handler with this exact reason and a single-day range.
UPDATE leave_requests
SET is_encashment = 1
WHERE is_encashment = 0
  AND leave_type = 'EARNED'
  AND status = 'APPROVED'
  AND start_date = end_date
  AND reason = 'Approved Earned Leave Encashment';
