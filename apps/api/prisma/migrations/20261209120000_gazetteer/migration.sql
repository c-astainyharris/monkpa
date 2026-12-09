-- REQ-LOC-001 Gazetteer.
-- 1. County, District and Community move from integer IDs to UUIDs (CHAR(36)), as in the spec.
--    Existing rows keep their links: new keys are generated and every reference is remapped.
-- 2. All three levels get `aliases` (JSON array of local spellings) and optional lat/lng.
-- 3. Listing gets countyId (required), districtId, and a required map pin (lat, lng).
--    Existing listings are backfilled from their community, or Montserrado if they have none,
--    and their pin is set to the county's reference point until the lister moves it.

-- Step 1: new UUID keys alongside the old integer keys.
ALTER TABLE `County` ADD COLUMN `uid` CHAR(36) NULL;
UPDATE `County` SET `uid` = UUID();

ALTER TABLE `District` ADD COLUMN `uid` CHAR(36) NULL, ADD COLUMN `countyUid` CHAR(36) NULL;
UPDATE `District` SET `uid` = UUID();
UPDATE `District` d JOIN `County` c ON c.`id` = d.`countyId` SET d.`countyUid` = c.`uid`;

ALTER TABLE `Community` ADD COLUMN `uid` CHAR(36) NULL, ADD COLUMN `districtUid` CHAR(36) NULL;
UPDATE `Community` SET `uid` = UUID();
UPDATE `Community` m JOIN `District` d ON d.`id` = m.`districtId` SET m.`districtUid` = d.`uid`;

ALTER TABLE `Listing`
  ADD COLUMN `countyId` CHAR(36) NULL,
  ADD COLUMN `districtId` CHAR(36) NULL,
  ADD COLUMN `communityUid` CHAR(36) NULL,
  ADD COLUMN `lat` DECIMAL(9, 6) NULL,
  ADD COLUMN `lng` DECIMAL(9, 6) NULL;
UPDATE `Listing` l
  JOIN `Community` m ON m.`id` = l.`communityId`
  JOIN `District` d ON d.`id` = m.`districtId`
  JOIN `County` c ON c.`id` = d.`countyId`
  SET l.`communityUid` = m.`uid`, l.`districtId` = d.`uid`, l.`countyId` = c.`uid`;

-- Step 2: drop the old foreign keys and the indexes built on integer columns.
ALTER TABLE `Listing` DROP FOREIGN KEY `Listing_communityId_fkey`;
ALTER TABLE `Community` DROP FOREIGN KEY `Community_districtId_fkey`;
ALTER TABLE `District` DROP FOREIGN KEY `District_countyId_fkey`;
ALTER TABLE `Listing` DROP INDEX `Listing_communityId_status_idx`;
ALTER TABLE `Community` DROP INDEX `Community_districtId_name_key`;
ALTER TABLE `District` DROP INDEX `District_countyId_name_key`;

-- Step 3: swap the UUID columns in.
ALTER TABLE `Listing` DROP COLUMN `communityId`;
ALTER TABLE `Listing` RENAME COLUMN `communityUid` TO `communityId`;

ALTER TABLE `Community` DROP COLUMN `id`, DROP COLUMN `districtId`;
ALTER TABLE `Community` RENAME COLUMN `uid` TO `id`, RENAME COLUMN `districtUid` TO `districtId`;
ALTER TABLE `Community` MODIFY `id` CHAR(36) NOT NULL, MODIFY `districtId` CHAR(36) NOT NULL, ADD PRIMARY KEY (`id`);

ALTER TABLE `District` DROP COLUMN `id`, DROP COLUMN `countyId`;
ALTER TABLE `District` RENAME COLUMN `uid` TO `id`, RENAME COLUMN `countyUid` TO `countyId`;
ALTER TABLE `District` MODIFY `id` CHAR(36) NOT NULL, MODIFY `countyId` CHAR(36) NOT NULL, ADD PRIMARY KEY (`id`);

ALTER TABLE `County` DROP COLUMN `id`;
ALTER TABLE `County` RENAME COLUMN `uid` TO `id`;
ALTER TABLE `County` MODIFY `id` CHAR(36) NOT NULL, ADD PRIMARY KEY (`id`);

-- Step 4: aliases and coordinates on every level.
ALTER TABLE `County` ADD COLUMN `aliases` JSON NULL, ADD COLUMN `lat` DECIMAL(9, 6) NULL, ADD COLUMN `lng` DECIMAL(9, 6) NULL;
ALTER TABLE `District` ADD COLUMN `aliases` JSON NULL, ADD COLUMN `lat` DECIMAL(9, 6) NULL, ADD COLUMN `lng` DECIMAL(9, 6) NULL;
ALTER TABLE `Community` ADD COLUMN `aliases` JSON NULL, ADD COLUMN `lat` DECIMAL(9, 6) NULL, ADD COLUMN `lng` DECIMAL(9, 6) NULL;
UPDATE `County` SET `aliases` = JSON_ARRAY() WHERE `aliases` IS NULL;
UPDATE `District` SET `aliases` = JSON_ARRAY() WHERE `aliases` IS NULL;
UPDATE `Community` SET `aliases` = JSON_ARRAY() WHERE `aliases` IS NULL;

-- Step 5: all 15 counties exist at launch, with Natural Earth reference points
-- (public domain, ne_10m_admin_1_states_provinces label points).
INSERT IGNORE INTO `County` (`id`, `name`, `aliases`) VALUES
  (UUID(), 'Bomi', JSON_ARRAY()), (UUID(), 'Bong', JSON_ARRAY()), (UUID(), 'Gbarpolu', JSON_ARRAY('Gbapolu')),
  (UUID(), 'Grand Bassa', JSON_ARRAY()), (UUID(), 'Grand Cape Mount', JSON_ARRAY('Cape Mount')),
  (UUID(), 'Grand Gedeh', JSON_ARRAY()), (UUID(), 'Grand Kru', JSON_ARRAY()), (UUID(), 'Lofa', JSON_ARRAY()),
  (UUID(), 'Margibi', JSON_ARRAY()), (UUID(), 'Maryland', JSON_ARRAY()), (UUID(), 'Montserrado', JSON_ARRAY()),
  (UUID(), 'Nimba', JSON_ARRAY()), (UUID(), 'River Cess', JSON_ARRAY('Rivercess')), (UUID(), 'River Gee', JSON_ARRAY()),
  (UUID(), 'Sinoe', JSON_ARRAY());
UPDATE `County` SET `lat` = 6.753290, `lng` = -10.775300 WHERE `name` = 'Bomi';
UPDATE `County` SET `lat` = 6.999580, `lng` = -9.806040 WHERE `name` = 'Bong';
UPDATE `County` SET `lat` = 7.517060, `lng` = -10.184100 WHERE `name` = 'Gbarpolu';
UPDATE `County` SET `lat` = 6.117860, `lng` = -9.728870 WHERE `name` = 'Grand Bassa';
UPDATE `County` SET `lat` = 7.095770, `lng` = -10.995300 WHERE `name` = 'Grand Cape Mount';
UPDATE `County` SET `lat` = 5.872860, `lng` = -8.164160 WHERE `name` = 'Grand Gedeh';
UPDATE `County` SET `lat` = 4.870730, `lng` = -8.256220 WHERE `name` = 'Grand Kru';
UPDATE `County` SET `lat` = 8.129940, `lng` = -9.875530 WHERE `name` = 'Lofa';
UPDATE `County` SET `lat` = 6.627080, `lng` = -10.178300 WHERE `name` = 'Margibi';
UPDATE `County` SET `lat` = 4.644030, `lng` = -7.697380 WHERE `name` = 'Maryland';
UPDATE `County` SET `lat` = 6.431880, `lng` = -10.580600 WHERE `name` = 'Montserrado';
UPDATE `County` SET `lat` = 6.864300, `lng` = -8.736260 WHERE `name` = 'Nimba';
UPDATE `County` SET `lat` = 5.829190, `lng` = -9.397240 WHERE `name` = 'River Cess';
UPDATE `County` SET `lat` = 5.293030, `lng` = -7.914380 WHERE `name` = 'River Gee';
UPDATE `County` SET `lat` = 5.391110, `lng` = -8.868190 WHERE `name` = 'Sinoe';

ALTER TABLE `County` MODIFY `aliases` JSON NOT NULL;
ALTER TABLE `District` MODIFY `aliases` JSON NOT NULL;
ALTER TABLE `Community` MODIFY `aliases` JSON NOT NULL;

-- Step 6: backfill listings that have no community, then their pins.
UPDATE `Listing` l JOIN `County` c ON c.`name` = 'Montserrado' SET l.`countyId` = c.`id` WHERE l.`countyId` IS NULL;
UPDATE `Listing` l JOIN `County` c ON c.`id` = l.`countyId` SET l.`lat` = c.`lat`, l.`lng` = c.`lng` WHERE l.`lat` IS NULL OR l.`lng` IS NULL;
ALTER TABLE `Listing`
  MODIFY `countyId` CHAR(36) NOT NULL,
  MODIFY `lat` DECIMAL(9, 6) NOT NULL,
  MODIFY `lng` DECIMAL(9, 6) NOT NULL;

-- Step 7: indexes and foreign keys, named as Prisma names them.
CREATE UNIQUE INDEX `District_countyId_name_key` ON `District`(`countyId`, `name`);
CREATE UNIQUE INDEX `Community_districtId_name_key` ON `Community`(`districtId`, `name`);
CREATE INDEX `Listing_communityId_status_idx` ON `Listing`(`communityId`, `status`);
CREATE INDEX `Listing_countyId_status_idx` ON `Listing`(`countyId`, `status`);
CREATE INDEX `Listing_districtId_status_idx` ON `Listing`(`districtId`, `status`);

ALTER TABLE `District` ADD CONSTRAINT `District_countyId_fkey` FOREIGN KEY (`countyId`) REFERENCES `County`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `Community` ADD CONSTRAINT `Community_districtId_fkey` FOREIGN KEY (`districtId`) REFERENCES `District`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `Listing` ADD CONSTRAINT `Listing_countyId_fkey` FOREIGN KEY (`countyId`) REFERENCES `County`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `Listing` ADD CONSTRAINT `Listing_districtId_fkey` FOREIGN KEY (`districtId`) REFERENCES `District`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `Listing` ADD CONSTRAINT `Listing_communityId_fkey` FOREIGN KEY (`communityId`) REFERENCES `Community`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
