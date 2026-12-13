-- REQ-NOT-001: web push subscriptions, email preferences and the notification log/queue.
ALTER TABLE `Profile`
    ADD COLUMN `email` VARCHAR(254) NULL,
    ADD COLUMN `notifyEmail` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `notifyPush` BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE `PushSubscription` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `endpoint` VARCHAR(500) NOT NULL,
    `p256dh` VARCHAR(200) NOT NULL,
    `auth` VARCHAR(100) NOT NULL,
    `userAgent` VARCHAR(200) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lastSuccessAt` DATETIME(3) NULL,

    UNIQUE INDEX `PushSubscription_endpoint_key`(`endpoint`),
    INDEX `PushSubscription_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `PushSubscription` ADD CONSTRAINT `PushSubscription_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE `Notification` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NULL,
    `channel` VARCHAR(10) NOT NULL,
    `template` VARCHAR(60) NOT NULL,
    `status` VARCHAR(12) NOT NULL,
    `dedupeKey` VARCHAR(160) NOT NULL,
    `destination` VARCHAR(500) NULL,
    `subject` VARCHAR(200) NULL,
    `body` TEXT NOT NULL,
    `url` VARCHAR(500) NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `sendAfter` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `providerRef` VARCHAR(120) NULL,
    `lastError` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `sentAt` DATETIME(3) NULL,

    UNIQUE INDEX `Notification_dedupeKey_key`(`dedupeKey`),
    INDEX `Notification_status_sendAfter_idx`(`status`, `sendAfter`),
    INDEX `Notification_userId_channel_createdAt_idx`(`userId`, `channel`, `createdAt`),
    INDEX `Notification_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
