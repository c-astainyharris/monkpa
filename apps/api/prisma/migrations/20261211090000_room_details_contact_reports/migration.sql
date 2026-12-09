-- Room details from the spec ("Room details" row): kitchen, water source, power, fence,
-- months of rent in advance. They replace the yes/no hasWater and hasCurrent columns.
ALTER TABLE `Listing`
    ADD COLUMN `kitchen` VARCHAR(20) NULL,
    ADD COLUMN `waterSource` VARCHAR(20) NULL,
    ADD COLUMN `power` VARCHAR(20) NULL,
    ADD COLUMN `hasFence` BOOLEAN NULL,
    ADD COLUMN `advanceMonths` INTEGER NULL;

-- A "no" answer carries over; a "yes" did not say which source, so it is left for the lister.
UPDATE `Listing` SET `waterSource` = 'none' WHERE `hasWater` = false;
UPDATE `Listing` SET `power` = 'none' WHERE `hasCurrent` = false;

ALTER TABLE `Listing`
    DROP COLUMN `hasWater`,
    DROP COLUMN `hasCurrent`;

-- REQ-RPT-001: one open report per user per listing, linked to its moderation case.
ALTER TABLE `Report`
    ADD COLUMN `caseId` CHAR(36) NULL,
    ADD COLUMN `openKey` VARCHAR(80) NULL;

CREATE UNIQUE INDEX `Report_openKey_key` ON `Report`(`openKey`);

-- Scam reports and repeated reports open high-priority cases.
ALTER TABLE `ModerationCase`
    ADD COLUMN `priority` ENUM('normal', 'high') NOT NULL DEFAULT 'normal',
    ADD COLUMN `claimedUntil` DATETIME(3) NULL;

DROP INDEX `ModerationCase_status_createdAt_idx` ON `ModerationCase`;
CREATE INDEX `ModerationCase_status_priority_createdAt_idx` ON `ModerationCase`(`status`, `priority`, `createdAt`);
