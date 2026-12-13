-- REQ-SRCH-001: keyword search on title and description (InnoDB FULLTEXT, natural-language mode).
CREATE FULLTEXT INDEX `Listing_title_description_idx` ON `Listing`(`title`, `description`);

-- REQ-CUR-001: dated USD/LRD reference rate set by the super admin.
CREATE TABLE `ExchangeRate` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `pair` CHAR(7) NOT NULL,
    `rate` DECIMAL(12, 4) NOT NULL,
    `source` VARCHAR(120) NOT NULL,
    `effectiveAt` DATETIME(3) NOT NULL,
    `setBy` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ExchangeRate_pair_effectiveAt_idx`(`pair`, `effectiveAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
