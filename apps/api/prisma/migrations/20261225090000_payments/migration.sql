-- Payments through a pass-through mobile-money provider, an append-only ledger, and pay-to-post periods.
CREATE TABLE `Payment` (
  `id` CHAR(36) NOT NULL,
  `userId` CHAR(36) NOT NULL,
  `purpose` VARCHAR(20) NOT NULL,
  `refId` CHAR(36) NOT NULL,
  `amountMinor` BIGINT NOT NULL,
  `currency` ENUM('USD', 'LRD') NOT NULL,
  `provider` VARCHAR(20) NOT NULL,
  `providerRef` VARCHAR(100) NULL,
  `phoneE164` VARCHAR(20) NOT NULL,
  `payee` VARCHAR(10) NOT NULL DEFAULT 'monkpa',
  `payeePhone` VARCHAR(20) NULL,
  `status` VARCHAR(12) NOT NULL DEFAULT 'pending',
  `failureReason` VARCHAR(200) NULL,
  `completedAt` DATETIME(3) NULL,
  `lastCheckedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `Payment_providerRef_key`(`providerRef`),
  INDEX `Payment_userId_createdAt_idx`(`userId`, `createdAt`),
  INDEX `Payment_status_createdAt_idx`(`status`, `createdAt`),
  INDEX `Payment_purpose_refId_idx`(`purpose`, `refId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `LedgerEntry` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `paymentId` CHAR(36) NOT NULL,
  `kind` VARCHAR(10) NOT NULL,
  `amountMinor` BIGINT NOT NULL,
  `currency` ENUM('USD', 'LRD') NOT NULL,
  `payee` VARCHAR(10) NOT NULL,
  `note` VARCHAR(300) NULL,
  `actorId` CHAR(36) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `LedgerEntry_paymentId_idx`(`paymentId`),
  INDEX `LedgerEntry_createdAt_idx`(`createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `LedgerEntry_paymentId_fkey` FOREIGN KEY (`paymentId`) REFERENCES `Payment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- The ledger is append-only, like the audit log.
CREATE TRIGGER `LedgerEntry_no_update` BEFORE UPDATE ON `LedgerEntry` FOR EACH ROW
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LedgerEntry rows cannot be changed';
CREATE TRIGGER `LedgerEntry_no_delete` BEFORE DELETE ON `LedgerEntry` FOR EACH ROW
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'LedgerEntry rows cannot be deleted';

CREATE TABLE `ListingPaidPeriod` (
  `id` CHAR(36) NOT NULL,
  `listingId` CHAR(36) NOT NULL,
  `paymentId` CHAR(36) NOT NULL,
  `startsAt` DATETIME(3) NOT NULL,
  `endsAt` DATETIME(3) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `ListingPaidPeriod_paymentId_key`(`paymentId`),
  INDEX `ListingPaidPeriod_listingId_endsAt_idx`(`listingId`, `endsAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
