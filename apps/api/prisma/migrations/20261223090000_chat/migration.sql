-- In-app chat (feature.messaging): conversations tied to one listing, messages, reported messages.
CREATE TABLE `Conversation` (
  `id` CHAR(36) NOT NULL,
  `listingId` CHAR(36) NOT NULL,
  `seekerId` CHAR(36) NOT NULL,
  `listerId` CHAR(36) NOT NULL,
  `lastMessageAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `seekerReadAt` DATETIME(3) NULL,
  `listerReadAt` DATETIME(3) NULL,
  `blockedBy` CHAR(36) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `Conversation_listingId_seekerId_key`(`listingId`, `seekerId`),
  INDEX `Conversation_seekerId_lastMessageAt_idx`(`seekerId`, `lastMessageAt`),
  INDEX `Conversation_listerId_lastMessageAt_idx`(`listerId`, `lastMessageAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `Message` (
  `id` CHAR(36) NOT NULL,
  `conversationId` CHAR(36) NOT NULL,
  `senderId` CHAR(36) NOT NULL,
  `body` VARCHAR(2000) NOT NULL,
  `flagged` BOOLEAN NOT NULL DEFAULT false,
  `hiddenAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `Message_conversationId_createdAt_idx`(`conversationId`, `createdAt`),
  INDEX `Message_createdAt_idx`(`createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `Message_conversationId_fkey` FOREIGN KEY (`conversationId`) REFERENCES `Conversation`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `MessageReport` (
  `id` CHAR(36) NOT NULL,
  `messageId` CHAR(36) NOT NULL,
  `reporterId` CHAR(36) NULL,
  `reason` VARCHAR(30) NOT NULL,
  `note` VARCHAR(500) NULL,
  `status` VARCHAR(12) NOT NULL DEFAULT 'open',
  `decidedBy` CHAR(36) NULL,
  `decidedAt` DATETIME(3) NULL,
  `reasonCode` VARCHAR(60) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `MessageReport_messageId_reporterId_key`(`messageId`, `reporterId`),
  INDEX `MessageReport_status_createdAt_idx`(`status`, `createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `MessageReport_messageId_fkey` FOREIGN KEY (`messageId`) REFERENCES `Message`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- A seeker's first chat message on a listing counts as a contact (lister dashboard leads, reviews).
ALTER TABLE `ContactEvent` MODIFY `kind` ENUM('reveal', 'call_tap', 'whatsapp_tap', 'message') NOT NULL;
