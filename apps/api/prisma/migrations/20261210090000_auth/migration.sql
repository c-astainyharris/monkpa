-- REQ-AUTH-001 Phone OTP sign-in: sign-in codes (hashes only) and refresh-token sessions.

CREATE TABLE `OtpChallenge` (
    `id` CHAR(36) NOT NULL,
    `phoneHash` CHAR(64) NOT NULL,
    `codeHash` CHAR(64) NOT NULL,
    `channel` VARCHAR(10) NOT NULL,
    `attempts` TINYINT NOT NULL DEFAULT 0,
    `expiresAt` DATETIME(3) NOT NULL,
    `usedAt` DATETIME(3) NULL,
    `lockedUntil` DATETIME(3) NULL,
    `ip` VARCHAR(45) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `OtpChallenge_phoneHash_createdAt_idx`(`phoneHash`, `createdAt`),
    INDEX `OtpChallenge_ip_createdAt_idx`(`ip`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `Session` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `familyId` CHAR(36) NOT NULL,
    `refreshHash` CHAR(64) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `revokedAt` DATETIME(3) NULL,
    `revokedReason` VARCHAR(20) NULL,
    `deviceLabel` VARCHAR(120) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `Session_refreshHash_key`(`refreshHash`),
    INDEX `Session_userId_idx`(`userId`),
    INDEX `Session_familyId_idx`(`familyId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `Session` ADD CONSTRAINT `Session_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
