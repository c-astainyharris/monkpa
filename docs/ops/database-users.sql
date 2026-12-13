-- MonKpa production database users (REQ-ADM-001, spec "Data layer").
-- Run once as a database administrator, with your own passwords. The app connects as
-- monkpa_app; migrations (npx prisma migrate deploy) run as monkpa_migrator.

CREATE USER IF NOT EXISTS 'monkpa_migrator'@'%' IDENTIFIED BY 'replace-with-a-long-random-password';
GRANT ALL PRIVILEGES ON monkpa.* TO 'monkpa_migrator'@'%';
-- With binary logging on (the MySQL 8 default), creating the audit-log triggers needs SUPER for
-- the migrator or the server parameter log_bin_trust_function_creators = 1 (on managed MySQL,
-- set it in the parameter group before running migrations).

CREATE USER IF NOT EXISTS 'monkpa_app'@'%' IDENTIFIED BY 'replace-with-another-long-random-password';
GRANT SELECT, INSERT, UPDATE, DELETE ON monkpa.* TO 'monkpa_app'@'%';

-- The audit log is insert and read only. MySQL cannot take UPDATE and DELETE back from one
-- table after a schema-wide grant, so this is enforced by two triggers from migration
-- 20261218090000_admin_security (AuditLog_no_update, AuditLog_no_delete). They refuse every
-- UPDATE and DELETE on AuditLog, for every user. To check:
--   DELETE FROM monkpa.AuditLog LIMIT 1;
--   -> ERROR 1644 (45000): AuditLog rows cannot be deleted
-- If you prefer grant-level enforcement too, grant monkpa_app table by table instead of
-- monkpa.*, and give AuditLog only: GRANT SELECT, INSERT ON monkpa.AuditLog TO 'monkpa_app'@'%';
