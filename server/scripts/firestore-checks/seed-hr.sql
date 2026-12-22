-- HR data for the parity checks: policies, assets, documents, contacts, onboarding, separations,
-- learning claims, a birthday pass and grievances, including ties in every sort order.
-- Repeatable. Load after seed-admin-today.sql, into a throwaway database only.
SET @today = DATE(UTC_TIMESTAMP() + INTERVAL 330 MINUTE);
SET @om = (SELECT id FROM employees WHERE email='om.admin@example.test');
SET @mira = (SELECT id FROM employees WHERE email='mira.desai@example.test');
SET @anaya = (SELECT id FROM employees WHERE email='anaya.patel@example.test');
SET @aarav = (SELECT id FROM employees WHERE email='aarav.mehta@example.test');
SET @kabir = (SELECT id FROM employees WHERE email='kabir.joshi@example.test');
SET @sana = (SELECT id FROM employees WHERE email='sana.khan@example.test');
SET @dev = (SELECT id FROM employees WHERE email='dev.malhotra@example.test');

DELETE FROM policy_acknowledgements WHERE id LIKE 'b7720000-%';
DELETE FROM company_policies WHERE id LIKE 'b7720000-%';
DELETE FROM company_assets WHERE id LIKE 'b7720000-%';
DELETE FROM employee_documents WHERE id LIKE 'b7720000-%';
DELETE FROM employee_emergency_contacts WHERE id LIKE 'b7720000-%';
DELETE FROM onboarding_tasks WHERE id LIKE 'b7720000-%';
DELETE FROM employment_history WHERE id LIKE 'b7720000-%';
DELETE FROM separation_cases WHERE id LIKE 'b7720000-%';
DELETE FROM learning_allowances WHERE id LIKE 'b7720000-%';
DELETE FROM attachments WHERE id LIKE 'b7720000-%';
DELETE FROM birthday_passes WHERE id LIKE 'b7720000-%';
DELETE FROM confidential_grievances WHERE id LIKE 'b7720000-%';

UPDATE employees SET department='Design' WHERE id IN (@mira,@anaya);
UPDATE employees SET department='' WHERE id=@kabir;
UPDATE employees SET department='Sales' WHERE id=@sana;
UPDATE employees SET probation_end_date=UTC_DATE() + INTERVAL 60 DAY WHERE id=@sana;
UPDATE employees SET probation_end_date=UTC_DATE() WHERE id=@dev;
UPDATE employees SET date_of_birth=CONCAT('1996-',DATE_FORMAT(@today,'%m-%d')) WHERE id=@mira;

INSERT INTO company_policies (id,title,category,version,body,status,published_at,created_by,created_at,updated_at) VALUES
('b7720000-0000-4000-8000-000000000001','Remote work','HR','1.0','Body of the remote work policy, long enough.','PUBLISHED','2026-06-01 10:00:00',@om,'2026-05-30 10:00:00','2026-06-01 10:00:00'),
('b7720000-0000-4000-8000-000000000002','Security','IT','2.1','Body of the security policy, long enough.','PUBLISHED','2026-06-01 10:00:00',@om,'2026-05-30 10:00:00','2026-06-01 10:00:00'),
('b7720000-0000-4000-8000-000000000003','Travel','Finance','0.1','Body of the travel policy draft, long enough.','DRAFT',NULL,@om,'2026-07-01 10:00:00','2026-07-02 10:00:00'),
('b7720000-0000-4000-8000-000000000004','Old travel','Finance','0.0','Body of the archived policy, long enough.','ARCHIVED',NULL,@om,'2025-07-01 10:00:00','2025-07-02 10:00:00');
INSERT INTO policy_acknowledgements (id,policy_id,employee_id,acknowledged_at,ip_address,user_agent) VALUES
('b7720000-0000-4000-8000-000000000011','b7720000-0000-4000-8000-000000000001',@mira,'2026-06-02 09:00:00','127.0.0.1','Firefox'),
('b7720000-0000-4000-8000-000000000012','b7720000-0000-4000-8000-000000000001',@aarav,'2026-06-02 09:00:00',NULL,NULL),
('b7720000-0000-4000-8000-000000000013','b7720000-0000-4000-8000-000000000002',@mira,'2026-06-03 09:00:00','127.0.0.1','Firefox');

INSERT INTO company_assets (id,asset_tag,name,category,serial_number,status,assigned_employee_id,assigned_at,returned_at,notes,created_by,created_at,updated_at) VALUES
('b7720000-0000-4000-8000-000000000021','HR-1','Laptop','Computer','SN1','ASSIGNED',@mira,'2026-03-01 10:00:00',NULL,'Spare charger',@om,'2026-02-01 10:00:00','2026-03-01 10:00:00'),
('b7720000-0000-4000-8000-000000000022','HR-2','Laptop','Computer',NULL,'ASSIGNED',@mira,'2026-03-01 10:00:00',NULL,NULL,@om,'2026-02-01 10:00:00','2026-03-01 10:00:00'),
('b7720000-0000-4000-8000-000000000023','HR-3','Badge','Access',NULL,'AVAILABLE',NULL,'2026-01-01 10:00:00','2026-04-01 10:00:00',NULL,@om,'2026-01-01 10:00:00','2026-04-01 10:00:00'),
('b7720000-0000-4000-8000-000000000024','HR-4','Monitor','Computer',NULL,'REPAIR',NULL,NULL,NULL,NULL,@om,'2026-01-01 10:00:00','2026-04-01 10:00:00'),
('b7720000-0000-4000-8000-000000000025','HR-5','Phone','Mobile',NULL,'RETIRED',NULL,NULL,NULL,NULL,@om,'2026-01-01 10:00:00','2026-04-01 10:00:00');

INSERT INTO employee_documents (id,employee_id,document_type,title,description,object_key,original_filename,content_type,size_bytes,issued_on,expires_on,status,uploaded_by,created_at) VALUES
('b7720000-0000-4000-8000-000000000031',@mira,'CONTRACT','Contract',NULL,'none/1','contract.pdf','application/pdf',1000,'2025-03-01',NULL,'ACTIVE',@om,'2026-02-01 10:00:00'),
('b7720000-0000-4000-8000-000000000032',@mira,'ID','Passport','Copy','none/2','id.png','image/png',2000,'2020-01-01','2027-01-01','EXPIRING',@om,'2026-02-01 10:00:00'),
('b7720000-0000-4000-8000-000000000033',@mira,'ID','Old passport',NULL,'none/3','old.png','image/png',2000,'2010-01-01','2020-01-01','ARCHIVED',@om,'2026-02-01 10:00:00'),
('b7720000-0000-4000-8000-000000000034',@aarav,'ID','Expired only',NULL,'none/4','x.png','image/png',2000,NULL,'2026-01-01','EXPIRED',@om,'2026-02-01 10:00:00');
INSERT INTO employee_emergency_contacts (id,employee_id,contact_name,relationship,phone,email,is_primary,created_at,updated_at) VALUES
('b7720000-0000-4000-8000-000000000041',@mira,'Asha','Mother','+91 1111111111',NULL,0,'2026-02-01 10:00:00','2026-02-01 10:00:00'),
('b7720000-0000-4000-8000-000000000042',@mira,'Zoya','Sister','+91 2222222222','zoya@example.test',1,'2026-02-01 10:00:00','2026-02-01 10:00:00');
INSERT INTO onboarding_tasks (id,employee_id,title,category,due_date,status,completed_at,completed_by,notes,created_by) VALUES
('b7720000-0000-4000-8000-000000000051',@mira,'No date','GENERAL',NULL,'PENDING',NULL,NULL,NULL,@om),
('b7720000-0000-4000-8000-000000000052',@mira,'Later','GENERAL','2026-12-30','BLOCKED',NULL,NULL,'Waiting',@om),
('b7720000-0000-4000-8000-000000000053',@mira,'Sooner','IT','2026-01-30','COMPLETED','2026-01-20 10:00:00',@om,NULL,@om);
INSERT INTO employment_history (id,employee_id,event_type,effective_date,title,department,branch,notes,created_by,created_at) VALUES
('b7720000-0000-4000-8000-000000000061',@mira,'PROMOTED','2026-04-01','Lead','Design',NULL,NULL,@om,'2026-04-01 10:00:00'),
('b7720000-0000-4000-8000-000000000062',@mira,'TRANSFERRED','2026-04-01',NULL,'Design','Pune','Moved',@om,'2026-04-01 10:00:00');
INSERT INTO separation_cases (id,employee_id,separation_type,reason,last_working_date,status,notes,created_by,completed_at,created_at) VALUES
('b7720000-0000-4000-8000-000000000071',@mira,'RESIGNATION','Withdrawn','2026-05-01','CANCELLED',NULL,@om,NULL,'2026-04-01 10:00:00'),
('b7720000-0000-4000-8000-000000000072',@mira,'RESIGNATION','Moving city','2027-01-31','IN_PROGRESS','Handover',@om,NULL,'2026-12-01 10:00:00'),
('b7720000-0000-4000-8000-000000000073',@sana,'CONTRACT_END',NULL,'2027-01-31','OPEN',NULL,@om,NULL,'2026-12-01 10:00:00'),
('b7720000-0000-4000-8000-000000000074',@kabir,'OTHER',NULL,'2026-01-31','COMPLETED',NULL,@om,'2026-02-01 10:00:00','2026-01-01 10:00:00');

INSERT INTO attachments (id,uploaded_by,original_filename,object_key,content_type,size_bytes) VALUES
('b7720000-0000-4000-8000-000000000081',@mira,'receipt.pdf','none/5','application/pdf',500);
INSERT INTO learning_allowances (id,employee_id,fiscal_year,title,provider,amount_inr,invoice_attachment_id,notes,status,reviewed_by,reviewed_at,rejection_reason,created_at) VALUES
('b7720000-0000-4000-8000-000000000091',@mira,YEAR(@today),'Course A','Provider',5000.50,'b7720000-0000-4000-8000-000000000081','Notes','APPROVED',@om,'2026-03-03 10:00:00',NULL,'2026-03-01 10:00:00'),
('b7720000-0000-4000-8000-000000000092',@mira,YEAR(@today),'Course B','Provider',1200.00,NULL,NULL,'PENDING',NULL,NULL,NULL,'2026-03-01 10:00:00'),
('b7720000-0000-4000-8000-000000000093',@mira,YEAR(@today),'Course C','Provider',900.00,NULL,NULL,'REJECTED',@om,'2026-03-05 10:00:00','Not relevant','2026-03-02 10:00:00'),
('b7720000-0000-4000-8000-000000000094',@mira,YEAR(@today)-1,'Last year','Provider',24000.00,NULL,NULL,'APPROVED',@om,'2025-03-05 10:00:00',NULL,'2025-03-02 10:00:00'),
('b7720000-0000-4000-8000-000000000095',@aarav,YEAR(@today),'Exam','Board',24000.00,NULL,NULL,'PENDING',NULL,NULL,NULL,'2026-03-01 10:00:00');
INSERT INTO birthday_passes (id,employee_id,pass_date,status,claimed_at) VALUES
('b7720000-0000-4000-8000-0000000000a1',@mira,@today,'AVAILABLE',NULL)
ON DUPLICATE KEY UPDATE status='AVAILABLE',claimed_at=NULL;
INSERT INTO confidential_grievances (id,reference_code,category,subject,description,is_anonymous,reporter_employee_id,reporter_name,reporter_email,status,assigned_to_icc,resolution_notes,resolved_at,created_at,updated_at) VALUES
('b7720000-0000-4000-8000-0000000000b1','FX-GRIEV-B77200-000001','POSH','Subject one','Description one',1,NULL,NULL,NULL,'RESOLVED',1,'Closed after review','2026-05-05 10:00:00','2026-05-01 10:00:00','2026-05-05 10:00:00'),
('b7720000-0000-4000-8000-0000000000b2','FX-GRIEV-B77200-000002','GENERAL_GRIEVANCE','Subject two','Description two',0,@mira,'Mira Desai','mira.desai@example.test','OPEN',0,NULL,NULL,'2026-05-01 10:00:00','2026-05-01 10:00:00');
