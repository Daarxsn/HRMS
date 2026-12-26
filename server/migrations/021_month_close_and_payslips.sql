-- Migration 021: month-end close, monthly confirmations and payslips
-- 1. month_closings: one row per month (id is YYYY-MM). CLOSED locks that month, and sheet_json keeps the
--    payroll sheet exactly as it was at that moment. CLOSING is a short lock while the sheet is worked out.
-- 2. month_confirmations: each person agreeing with their own month, with the totals they agreed to.
-- 3. payslips: one per person per month (id is YYYY-MM_employee). DRAFT until a Super Admin publishes it.
-- (No semicolons or apostrophes in comments: the migration runner splits statements on them.)

CREATE TABLE IF NOT EXISTS month_closings (
  id CHAR(7) PRIMARY KEY, status VARCHAR(16) NOT NULL DEFAULT 'OPEN', asked_at DATETIME NULL,
  closing_token CHAR(36) NULL, closing_at DATETIME NULL,
  closed_by CHAR(36) NULL, closed_at DATETIME NULL, sheet_json LONGTEXT NULL,
  reopened_by CHAR(36) NULL, reopened_at DATETIME NULL, reopen_reason VARCHAR(1000) NULL,
  CONSTRAINT fk_month_closed_by FOREIGN KEY (closed_by) REFERENCES employees(id) ON DELETE SET NULL,
  CONSTRAINT fk_month_reopened_by FOREIGN KEY (reopened_by) REFERENCES employees(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS month_confirmations (
  id VARCHAR(64) PRIMARY KEY, month CHAR(7) NOT NULL, employee_id CHAR(36) NOT NULL,
  totals VARCHAR(500) NOT NULL, confirmed_at DATETIME NOT NULL,
  CONSTRAINT fk_month_confirmation_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  INDEX idx_month_confirmation_month (month)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS payslips (
  id VARCHAR(64) PRIMARY KEY, month CHAR(7) NOT NULL, employee_id CHAR(36) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT', version CHAR(36) NOT NULL,
  object_key VARCHAR(500) NOT NULL, original_filename VARCHAR(255) NOT NULL, size_bytes INT UNSIGNED NOT NULL,
  uploaded_by CHAR(36) NULL, uploaded_at DATETIME NOT NULL, published_at DATETIME NULL,
  CONSTRAINT fk_payslip_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_payslip_uploader FOREIGN KEY (uploaded_by) REFERENCES employees(id) ON DELETE SET NULL,
  INDEX idx_payslip_month (month), INDEX idx_payslip_employee (employee_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
