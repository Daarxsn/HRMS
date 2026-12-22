-- Extra data for the admin parity checks: today's shifts and temporary exits, and one pending request
-- of each kind. Repeatable. Load after seed-attendance-history.sql, into a throwaway database only.
SET @today = DATE(UTC_TIMESTAMP() + INTERVAL 330 MINUTE);
SET @anaya = (SELECT id FROM employees WHERE email='anaya.patel@example.test');
SET @mira = (SELECT id FROM employees WHERE email='mira.desai@example.test');
SET @dev = (SELECT id FROM employees WHERE email='dev.malhotra@example.test');
SET @aarav = (SELECT id FROM employees WHERE email='aarav.mehta@example.test');
SET @sana = (SELECT id FROM employees WHERE email='sana.khan@example.test');

DELETE FROM temporary_exits WHERE id LIKE 'a7720000-%';
DELETE FROM attendance_correction_requests WHERE id LIKE 'a7720000-%';
DELETE FROM leave_requests WHERE id LIKE 'a7720000-%';
DELETE FROM wfh_requests WHERE id LIKE 'a7720000-%';
DELETE FROM flex_start_requests WHERE id LIKE 'a7720000-%';
DELETE FROM attendance_records WHERE id LIKE 'a7720000-%' OR (attendance_date=@today AND employee_id IN (@anaya,@mira,@dev));

INSERT INTO attendance_records (id,employee_id,attendance_date,check_in_at,check_out_at,check_in_method,check_out_method,check_in_latitude,check_in_longitude,check_in_accuracy_m,check_in_distance_m,status) VALUES
('a7720000-0000-4000-8000-000000000001',@anaya,@today,TIMESTAMP(@today,'03:55:00'),NULL,'GPS',NULL,18.5204300,73.8567400,12.50,34.20,'ON_TIME'),
('a7720000-0000-4000-8000-000000000002',@mira,@today,TIMESTAMP(@today,'04:40:00'),TIMESTAMP(@today,'12:40:00'),'WIFI','OFF_PREMISES',NULL,NULL,NULL,NULL,'LATE_ENTRY'),
('a7720000-0000-4000-8000-000000000003',@dev,@today,TIMESTAMP(@today,'03:59:00'),NULL,'WIFI',NULL,NULL,NULL,NULL,NULL,'ON_TIME');

INSERT INTO temporary_exits (id,employee_id,attendance_id,left_at,returned_at,reason) VALUES
('a7720000-0000-4000-8000-000000000011',@anaya,'a7720000-0000-4000-8000-000000000001',TIMESTAMP(@today,'05:10:00'),TIMESTAMP(@today,'05:30:00'),'Bank'),
('a7720000-0000-4000-8000-000000000012',@anaya,'a7720000-0000-4000-8000-000000000001',TIMESTAMP(@today,'08:10:00'),NULL,'Client visit'),
('a7720000-0000-4000-8000-000000000013',@dev,'a7720000-0000-4000-8000-000000000003',TIMESTAMP(@today,'08:10:00'),NULL,NULL);
-- An exit on a past shift, so date filters have something to exclude and counts something to include.
INSERT INTO temporary_exits (id,employee_id,attendance_id,left_at,returned_at,reason)
SELECT 'a7720000-0000-4000-8000-000000000014',employee_id,id,check_in_at + INTERVAL 1 HOUR,check_in_at + INTERVAL 2 HOUR,'Errand'
FROM attendance_records WHERE employee_id=@anaya AND attendance_date<@today AND check_in_at IS NOT NULL ORDER BY attendance_date DESC LIMIT 1;

INSERT INTO leave_requests (id,employee_id,leave_type,start_date,end_date,days,reason,status,half_day) VALUES
('a7720000-0000-4000-8000-000000000021',@sana,'CASUAL',@today + INTERVAL 20 DAY,@today + INTERVAL 21 DAY,2.00,'Pending for the approvals queue','PENDING',NULL),
('a7720000-0000-4000-8000-000000000022',@aarav,'CASUAL',@today,@today,0.50,'Half day today','APPROVED','FIRST');
INSERT INTO wfh_requests (id,employee_id,request_date,request_kind,reason,status) VALUES
('a7720000-0000-4000-8000-000000000031',@sana,@today,'EMERGENCY','Approved for today','APPROVED'),
('a7720000-0000-4000-8000-000000000032',@sana,@today + INTERVAL 30 DAY,'PLANNED','Pending for the approvals queue','PENDING');
INSERT INTO attendance_correction_requests (id,employee_id,attendance_id,attendance_date,requested_check_in_at,reason) VALUES
('a7720000-0000-4000-8000-000000000041',@mira,'a7720000-0000-4000-8000-000000000002',@today,TIMESTAMP(@today,'04:00:00'),'Pending with a current record'),
('a7720000-0000-4000-8000-000000000042',@sana,NULL,@today - INTERVAL 1 DAY,TIMESTAMP(@today - INTERVAL 1 DAY,'04:00:00'),'Pending without a record');
INSERT INTO flex_start_requests (id,employee_id,request_date,requested_start_time,reason) VALUES
('a7720000-0000-4000-8000-000000000051',@sana,@today + INTERVAL 40 DAY,'10:15:00','Pending for the approvals queue');
