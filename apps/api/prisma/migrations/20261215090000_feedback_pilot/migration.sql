-- Lister-added communities (Montserrado pilot) and feedback from guests and users.
ALTER TABLE `Community`
    ADD COLUMN `source` VARCHAR(20) NOT NULL DEFAULT 'gazetteer',
    ADD COLUMN `addedById` CHAR(36) NULL,
    ADD COLUMN `reviewedAt` DATETIME(3) NULL,
    ADD COLUMN `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);

CREATE INDEX `Community_source_reviewedAt_idx` ON `Community`(`source`, `reviewedAt`);

CREATE TABLE `Feedback` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NULL,
    `kind` VARCHAR(20) NOT NULL,
    `message` TEXT NOT NULL,
    `page` VARCHAR(200) NULL,
    `contact` VARCHAR(100) NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'new',
    `ipHash` CHAR(64) NULL,
    `handledById` CHAR(36) NULL,
    `handledAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `Feedback_status_createdAt_idx`(`status`, `createdAt`),
    INDEX `Feedback_ipHash_createdAt_idx`(`ipHash`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
