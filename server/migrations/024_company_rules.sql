-- Migration 024: rules a company can change (hours, days off, leave, benefits)
-- One row for each version. A version applies from its date until the next one starts.
-- (No semicolons or apostrophes in comments: the migration runner splits statements on them.)

CREATE TABLE IF NOT EXISTS company_rules (
  effective_from DATE PRIMARY KEY, rules JSON NOT NULL,
  created_by CHAR(36) NULL, created_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
