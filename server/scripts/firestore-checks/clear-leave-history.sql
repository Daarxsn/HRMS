-- Undoes what a reseed leaves behind after seed-leave-history.sql: encashments and opening balances.
-- Run before leave.mjs or test:integration on a database that has had the history loaded.
-- Throwaway databases only.
DELETE FROM leave_encashments WHERE employee_id IN (SELECT id FROM employees WHERE email LIKE '%@example.test');
UPDATE employees SET el_opening_balance = DEFAULT(el_opening_balance) WHERE email LIKE '%@example.test';
