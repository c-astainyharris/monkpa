-- REQ-CAT-001: category group, order and field list (JSON).
ALTER TABLE `Category`
    ADD COLUMN `groupKey` VARCHAR(30) NOT NULL DEFAULT 'other',
    ADD COLUMN `sortOrder` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `fields` JSON NULL;

-- REQ-LST-001 / REQ-MOD-001: first publication, review risk flags, close reason.
ALTER TABLE `Listing`
    ADD COLUMN `publishedAt` DATETIME(3) NULL,
    ADD COLUMN `riskFlags` JSON NULL,
    ADD COLUMN `closedReason` VARCHAR(20) NULL;

-- REQ-MED-001: image size, format and perceptual hash for duplicate checks.
ALTER TABLE `ListingMedia`
    ADD COLUMN `width` INTEGER NULL,
    ADD COLUMN `height` INTEGER NULL,
    ADD COLUMN `bytes` INTEGER NULL,
    ADD COLUMN `format` VARCHAR(10) NULL,
    ADD COLUMN `phash` VARCHAR(32) NULL;

CREATE INDEX `ListingMedia_phash_idx` ON `ListingMedia`(`phash`);

-- REQ-MOD-001: staff decisions record their reason in the audit log.
ALTER TABLE `AuditLog`
    ADD COLUMN `reason` VARCHAR(60) NULL,
    ADD COLUMN `note` VARCHAR(1000) NULL;

-- Spec status flow: a scam report suspends a listing ("any live status → suspended").
UPDATE `Listing` SET `status` = 'suspended' WHERE `status` = 'hidden'
    AND `id` IN (SELECT `listingId` FROM `ListingStatusHistory` WHERE `reasonCode` = 'report.scam.auto_hide');
