-- Align the database with the v3.0 specification:
-- money is stored in whole minor units, and each category sets its own
-- confirmation and hiding windows.

ALTER TABLE `Category`
  ADD COLUMN `confirmDays` INTEGER NOT NULL DEFAULT 14,
  ADD COLUMN `hideDays` INTEGER NOT NULL DEFAULT 21,
  ADD COLUMN `expireDays` INTEGER NOT NULL DEFAULT 45;

-- Legacy priceAmount values were already whole minor units (2500 = $25.00).
UPDATE `Listing` SET `priceAmountMinor` = `priceAmount` WHERE `priceAmountMinor` IS NULL;

ALTER TABLE `Listing` MODIFY `priceAmountMinor` BIGINT NOT NULL;

ALTER TABLE `Listing` DROP INDEX `Listing_status_categoryId_priceAmount_idx`;
ALTER TABLE `Listing` DROP COLUMN `priceAmount`;

-- The priceAmountMinor index is created by 20261208230000_listing_foundation.
