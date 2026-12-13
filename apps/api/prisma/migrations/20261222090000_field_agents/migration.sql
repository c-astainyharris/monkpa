-- Field agents: assigned communities, listings made for owners with consent, site visits.
CREATE TABLE `AgentCommunity` (
  `agentId` CHAR(36) NOT NULL,
  `communityId` CHAR(36) NOT NULL,
  `assignedBy` CHAR(36) NOT NULL,
  `assignedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `AgentCommunity_communityId_idx`(`communityId`),
  PRIMARY KEY (`agentId`, `communityId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ListingConsent` (
  `listingId` CHAR(36) NOT NULL,
  `agentId` CHAR(36) NOT NULL,
  `ownerId` CHAR(36) NOT NULL,
  `method` VARCHAR(20) NOT NULL,
  `note` VARCHAR(500) NULL,
  `consentAt` DATETIME(3) NOT NULL,
  `tokenHash` CHAR(64) NULL,
  `tokenExpiresAt` DATETIME(3) NULL,
  `sends` INTEGER NOT NULL DEFAULT 0,
  `lastSentAt` DATETIME(3) NULL,
  `answer` VARCHAR(10) NULL,
  `answeredAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `ListingConsent_tokenHash_key`(`tokenHash`),
  INDEX `ListingConsent_agentId_createdAt_idx`(`agentId`, `createdAt`),
  PRIMARY KEY (`listingId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `SiteVisit` (
  `id` CHAR(36) NOT NULL,
  `listingId` CHAR(36) NOT NULL,
  `agentId` CHAR(36) NOT NULL,
  `lat` DECIMAL(9, 6) NOT NULL,
  `lng` DECIMAL(9, 6) NOT NULL,
  `accuracyM` INTEGER NULL,
  `distanceM` INTEGER NOT NULL,
  `photosMatch` BOOLEAN NOT NULL,
  `note` VARCHAR(500) NULL,
  `visitedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `SiteVisit_listingId_visitedAt_idx`(`listingId`, `visitedAt`),
  INDEX `SiteVisit_agentId_visitedAt_idx`(`agentId`, `visitedAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
