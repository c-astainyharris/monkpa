-- Reports and users admin: account decisions with reasons, case outcomes, case actions, appeals.
ALTER TABLE `User`
  ADD COLUMN `statusReason` VARCHAR(60) NULL,
  ADD COLUMN `statusNote` VARCHAR(1000) NULL,
  ADD COLUMN `statusChangedAt` DATETIME(3) NULL,
  ADD COLUMN `statusChangedBy` CHAR(36) NULL,
  ADD COLUMN `appealUntil` DATETIME(3) NULL;

ALTER TABLE `Report`
  ADD COLUMN `outcome` VARCHAR(30) NULL,
  ADD COLUMN `resolvedAt` DATETIME(3) NULL;

ALTER TABLE `ModerationCase`
  ADD COLUMN `outcome` VARCHAR(30) NULL,
  ADD COLUMN `resolvedAt` DATETIME(3) NULL,
  ADD COLUMN `resolvedBy` CHAR(36) NULL;

CREATE TABLE `ModerationAction` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `caseId` CHAR(36) NOT NULL,
  `actorId` CHAR(36) NOT NULL,
  `action` VARCHAR(30) NOT NULL,
  `reasonCode` VARCHAR(60) NULL,
  `note` VARCHAR(1000) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `ModerationAction_caseId_createdAt_idx`(`caseId`, `createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `ModerationAction_caseId_fkey` FOREIGN KEY (`caseId`) REFERENCES `ModerationCase`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `Appeal` (
  `id` CHAR(36) NOT NULL,
  `userId` CHAR(36) NOT NULL,
  `kind` VARCHAR(10) NOT NULL,
  `listingId` CHAR(36) NULL,
  `message` VARCHAR(1000) NOT NULL,
  `status` VARCHAR(12) NOT NULL DEFAULT 'open',
  `openKey` VARCHAR(50) NULL,
  `decidedAt` DATETIME(3) NULL,
  `decidedBy` CHAR(36) NULL,
  `decisionNote` VARCHAR(1000) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `Appeal_openKey_key`(`openKey`),
  INDEX `Appeal_status_createdAt_idx`(`status`, `createdAt`),
  INDEX `Appeal_userId_idx`(`userId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
