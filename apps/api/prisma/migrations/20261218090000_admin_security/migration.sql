-- REQ-ADM-001: staff two-step sign-in, 8-hour admin sessions, setting authorship, and an
-- audit log that cannot be changed or deleted.
ALTER TABLE `User`
    ADD COLUMN `totpSecretEnc` VARCHAR(255) NULL,
    ADD COLUMN `totpPendingEnc` VARCHAR(255) NULL,
    ADD COLUMN `totpEnabledAt` DATETIME(3) NULL,
    ADD COLUMN `totpLastStep` BIGINT NULL,
    ADD COLUMN `totpFailedCount` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `totpLockedUntil` DATETIME(3) NULL;

ALTER TABLE `Session` ADD COLUMN `mfaAt` DATETIME(3) NULL;

ALTER TABLE `SystemSetting` ADD COLUMN `updatedBy` CHAR(36) NULL;

ALTER TABLE `AuditLog` ADD COLUMN `ip` VARCHAR(45) NULL;
CREATE INDEX `AuditLog_action_occurredAt_idx` ON `AuditLog`(`action`, `occurredAt`);
CREATE INDEX `AuditLog_occurredAt_idx` ON `AuditLog`(`occurredAt`);

CREATE TABLE `StaffRecoveryCode` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `userId` CHAR(36) NOT NULL,
    `codeHash` CHAR(64) NOT NULL,
    `usedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `StaffRecoveryCode_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `StaffRecoveryCode` ADD CONSTRAINT `StaffRecoveryCode_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- The audit log is insert and read only, enforced by the database for every user, including
-- the application's. (In production the app user is also granted only SELECT, INSERT on it:
-- see docs/ops/database-users.sql.)
CREATE TRIGGER `AuditLog_no_update` BEFORE UPDATE ON `AuditLog` FOR EACH ROW
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'AuditLog rows cannot be changed';
CREATE TRIGGER `AuditLog_no_delete` BEFORE DELETE ON `AuditLog` FOR EACH ROW
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'AuditLog rows cannot be deleted';
