-- Migration 019: administrators who also work as staff, and joining dates people enter themselves
-- 1. works_as: EMPLOYEE or INTERN on an ADMIN or SUPER_ADMIN account means that person also checks in,
--    takes leave and appears in reports under those rules, while keeping their administrator access.
--    NULL (the default) keeps the existing behaviour. It has no effect on EMPLOYEE and INTERN accounts.
-- 2. joined_on may be empty until the person enters it at first sign-in.
-- (No semicolons or apostrophes in comments: the migration runner splits statements on them.)

SET @col_works_as = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'employees' AND column_name = 'works_as'
);
SET @sql_works_as = IF(@col_works_as = 0,
  'ALTER TABLE employees ADD COLUMN works_as VARCHAR(16) NULL DEFAULT NULL',
  'SELECT 1'
);
PREPARE stmt_works_as FROM @sql_works_as;
EXECUTE stmt_works_as;
DEALLOCATE PREPARE stmt_works_as;

ALTER TABLE employees MODIFY joined_on DATE NULL;
