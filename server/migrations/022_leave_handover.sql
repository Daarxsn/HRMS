-- Migration 022: leave handover
-- cover_id is the colleague who covers while someone is away and handover_note is what they need to know.
-- The colleague sees the dates and this note once the leave is approved, never the leave type or reason.
-- (No semicolons or apostrophes in comments: the migration runner splits statements on them.)

SET @col_cover = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'leave_requests' AND column_name = 'cover_id'
);
SET @sql_cover = IF(@col_cover = 0,
  'ALTER TABLE leave_requests ADD COLUMN cover_id CHAR(36) NULL, ADD COLUMN handover_note VARCHAR(1000) NULL, ADD INDEX idx_leave_cover (cover_id, status), ADD CONSTRAINT fk_leave_cover FOREIGN KEY (cover_id) REFERENCES employees(id) ON DELETE SET NULL',
  'SELECT 1'
);
PREPARE stmt_cover FROM @sql_cover;
EXECUTE stmt_cover;
DEALLOCATE PREPARE stmt_cover;
