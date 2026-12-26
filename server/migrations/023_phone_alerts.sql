-- Migration 023: phone alerts and timed reminders
-- 1. push_devices: a browser or phone that someone turned alerts on for. The id is a SHA-256 of its address.
--    session_id is the sign-in it was turned on from: once that sign-in is ended, alerts stop.
-- 2. reminders: the last day each timed reminder went out, so nobody is reminded twice.
-- (No semicolons or apostrophes in comments: the migration runner splits statements on them.)

CREATE TABLE IF NOT EXISTS push_devices (
  id CHAR(64) PRIMARY KEY, employee_id CHAR(36) NOT NULL, session_id CHAR(36) NOT NULL,
  endpoint VARCHAR(1000) NOT NULL, p256dh VARCHAR(120) NOT NULL, auth VARCHAR(60) NOT NULL,
  created_at DATETIME NOT NULL,
  CONSTRAINT fk_push_device_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  INDEX idx_push_device_employee (employee_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS reminders (
  id VARCHAR(80) PRIMARY KEY, last_day DATE NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
