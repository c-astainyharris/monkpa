-- REQ-VER-001: badge requests, their history and private ownership proof.
ALTER TABLE `Verification`
    ADD COLUMN `requesterId` CHAR(36) NULL,
    ADD COLUMN `officerId` CHAR(36) NULL,
    ADD COLUMN `proofKind` VARCHAR(30) NULL,
    ADD COLUMN `callSlotAt` DATETIME(3) NULL,
    ADD COLUMN `reasonCode` VARCHAR(60) NULL,
    ADD COLUMN `note` VARCHAR(1000) NULL,
    ADD COLUMN `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);

CREATE INDEX `Verification_status_callSlotAt_idx` ON `Verification`(`status`, `callSlotAt`);
CREATE INDEX `Verification_status_expiresAt_idx` ON `Verification`(`status`, `expiresAt`);

ALTER TABLE `Verification` ADD CONSTRAINT `Verification_listingId_fkey` FOREIGN KEY (`listingId`) REFERENCES `Listing`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE `VerificationEvent` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `verificationId` CHAR(36) NOT NULL,
    `type` VARCHAR(40) NOT NULL,
    `actorId` CHAR(36) NULL,
    `note` VARCHAR(1000) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `VerificationEvent_verificationId_createdAt_idx`(`verificationId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `VerificationFile` (
    `id` CHAR(36) NOT NULL,
    `verificationId` CHAR(36) NOT NULL,
    `uploadedById` CHAR(36) NOT NULL,
    `storageKey` VARCHAR(300) NOT NULL,
    `format` VARCHAR(10) NOT NULL,
    `bytes` INTEGER NOT NULL,
    `originalName` VARCHAR(120) NULL,
    `deletedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `VerificationFile_verificationId_idx`(`verificationId`),
    INDEX `VerificationFile_deletedAt_createdAt_idx`(`deletedAt`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `VerificationEvent` ADD CONSTRAINT `VerificationEvent_verificationId_fkey` FOREIGN KEY (`verificationId`) REFERENCES `Verification`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `VerificationFile` ADD CONSTRAINT `VerificationFile_verificationId_fkey` FOREIGN KEY (`verificationId`) REFERENCES `Verification`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
