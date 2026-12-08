-- Additive listing foundation migration.
-- Existing priceAmount values are preserved; priceAmountMinor remains NULL until
-- the intended meaning of legacy values is explicitly established.
ALTER TABLE `Listing`
  ADD COLUMN `priceAmountMinor` BIGINT NULL,
  ADD COLUMN `confirmDueAt` DATETIME(3) NULL,
  ADD COLUMN `expiresAt` DATETIME(3) NULL,
  ADD COLUMN `slug` VARCHAR(180) NULL,
  ADD COLUMN `attributes` JSON NULL,
  ADD COLUMN `version` INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN `deletedAt` DATETIME(3) NULL;

CREATE UNIQUE INDEX `Listing_slug_key` ON `Listing`(`slug`);
CREATE INDEX `Listing_status_categoryId_priceAmountMinor_idx`
  ON `Listing`(`status`, `categoryId`, `priceAmountMinor`);
CREATE INDEX `Listing_deletedAt_status_idx`
  ON `Listing`(`deletedAt`, `status`);

CREATE TABLE `ListingStatusHistory` (
  `id` CHAR(36) NOT NULL,
  `listingId` CHAR(36) NOT NULL,
  `fromStatus` ENUM('draft', 'queued', 'pending', 'active', 'needs_confirmation', 'hidden', 'closed', 'expired', 'rejected', 'suspended') NULL,
  `toStatus` ENUM('draft', 'queued', 'pending', 'active', 'needs_confirmation', 'hidden', 'closed', 'expired', 'rejected', 'suspended') NOT NULL,
  `actorId` CHAR(36) NULL,
  `reasonCode` VARCHAR(60) NULL,
  `note` VARCHAR(1000) NULL,
  `requestId` CHAR(36) NOT NULL,
  `occurredAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `ListingStatusHistory_listingId_occurredAt_idx` (`listingId`, `occurredAt`),
  INDEX `ListingStatusHistory_actorId_occurredAt_idx` (`actorId`, `occurredAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `ListingStatusHistory`
  ADD CONSTRAINT `ListingStatusHistory_listingId_fkey`
    FOREIGN KEY (`listingId`) REFERENCES `Listing`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT `ListingStatusHistory_actorId_fkey`
    FOREIGN KEY (`actorId`) REFERENCES `User`(`id`)
    ON DELETE SET NULL ON UPDATE CASCADE;
