-- REQ-DASH-001: listing views, counted once per viewer per day.
CREATE TABLE `ListingView` (
    `listingId` CHAR(36) NOT NULL,
    `day` DATE NOT NULL,
    `viewerHash` CHAR(64) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ListingView_listingId_day_idx`(`listingId`, `day`),
    PRIMARY KEY (`listingId`, `day`, `viewerHash`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
