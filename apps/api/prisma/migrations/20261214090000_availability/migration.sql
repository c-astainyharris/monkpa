-- REQ-AVL-001: confirm links (hashed, single use, 72 hours) and "is it still free?" requests.
CREATE TABLE `ConfirmToken` (
    `tokenHash` CHAR(64) NOT NULL,
    `listingId` CHAR(36) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `usedAt` DATETIME(3) NULL,
    `answer` VARCHAR(20) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ConfirmToken_listingId_createdAt_idx`(`listingId`, `createdAt`),
    PRIMARY KEY (`tokenHash`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `AvailabilityRequest` (
    `id` CHAR(36) NOT NULL,
    `listingId` CHAR(36) NOT NULL,
    `requesterId` CHAR(36) NOT NULL,
    `answeredAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `AvailabilityRequest_listingId_requesterId_createdAt_idx`(`listingId`, `requesterId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
