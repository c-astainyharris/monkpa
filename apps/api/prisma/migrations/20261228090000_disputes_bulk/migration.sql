-- Dispute resolution centre and bulk upload.
CREATE TABLE `Dispute` (
  `id` CHAR(36) NOT NULL,
  `openedBy` CHAR(36) NOT NULL,
  `otherParty` CHAR(36) NOT NULL,
  `bookingId` CHAR(36) NULL,
  `paymentId` CHAR(36) NULL,
  `reason` VARCHAR(30) NOT NULL,
  `description` VARCHAR(2000) NOT NULL,
  `wants` VARCHAR(20) NOT NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'awaiting_response',
  `respondBy` DATETIME(3) NOT NULL,
  `decideBy` DATETIME(3) NULL,
  `outcome` VARCHAR(20) NULL,
  `outcomeNote` VARCHAR(1000) NULL,
  `decidedBy` CHAR(36) NULL,
  `decidedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `Dispute_openedBy_createdAt_idx`(`openedBy`, `createdAt`),
  INDEX `Dispute_otherParty_createdAt_idx`(`otherParty`, `createdAt`),
  INDEX `Dispute_status_respondBy_idx`(`status`, `respondBy`),
  INDEX `Dispute_bookingId_idx`(`bookingId`),
  INDEX `Dispute_paymentId_idx`(`paymentId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `DisputeMessage` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `disputeId` CHAR(36) NOT NULL,
  `authorId` CHAR(36) NOT NULL,
  `side` VARCHAR(10) NOT NULL,
  `body` VARCHAR(2000) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `DisputeMessage_disputeId_createdAt_idx`(`disputeId`, `createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `DisputeMessage_disputeId_fkey` FOREIGN KEY (`disputeId`) REFERENCES `Dispute`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `BulkBatch` (
  `id` CHAR(36) NOT NULL,
  `userId` CHAR(36) NOT NULL,
  `categoryKey` VARCHAR(50) NOT NULL,
  `fileName` VARCHAR(200) NULL,
  `rows` INTEGER NOT NULL,
  `created` INTEGER NOT NULL,
  `failed` INTEGER NOT NULL,
  `report` JSON NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `BulkBatch_userId_createdAt_idx`(`userId`, `createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- The role a super admin gives NGOs, government offices and school proprietors for bulk upload.
INSERT IGNORE INTO `Role` (`key`) VALUES ('bulk_uploader');
