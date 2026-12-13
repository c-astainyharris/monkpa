-- Featured slots and banners; property-agent applications.
CREATE TABLE `Promotion` (
  `id` CHAR(36) NOT NULL,
  `kind` VARCHAR(10) NOT NULL,
  `ownerId` CHAR(36) NOT NULL,
  `listingId` CHAR(36) NOT NULL,
  `communityId` CHAR(36) NOT NULL,
  `text` VARCHAR(120) NULL,
  `days` INTEGER NOT NULL,
  `amountMinor` BIGINT NOT NULL,
  `currency` ENUM('USD', 'LRD') NOT NULL,
  `status` VARCHAR(16) NOT NULL DEFAULT 'pending_payment',
  `paymentId` CHAR(36) NULL,
  `startsAt` DATETIME(3) NULL,
  `endsAt` DATETIME(3) NULL,
  `reviewedBy` CHAR(36) NULL,
  `rejectReason` VARCHAR(300) NULL,
  `impressions` INTEGER NOT NULL DEFAULT 0,
  `clicks` INTEGER NOT NULL DEFAULT 0,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `Promotion_communityId_kind_status_endsAt_idx`(`communityId`, `kind`, `status`, `endsAt`),
  INDEX `Promotion_ownerId_createdAt_idx`(`ownerId`, `createdAt`),
  INDEX `Promotion_status_createdAt_idx`(`status`, `createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `PropertyAgent` (
  `userId` CHAR(36) NOT NULL,
  `businessName` VARCHAR(120) NOT NULL,
  `licenceNo` VARCHAR(60) NULL,
  `officeAddress` VARCHAR(200) NOT NULL,
  `status` VARCHAR(10) NOT NULL DEFAULT 'pending',
  `note` VARCHAR(300) NULL,
  `decidedBy` CHAR(36) NULL,
  `decidedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `PropertyAgent_status_createdAt_idx`(`status`, `createdAt`),
  PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
