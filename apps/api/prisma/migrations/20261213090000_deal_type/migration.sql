-- Housing, shops, offices and land are for rent, lease or sale (spec "Phase 1 categories":
-- "Rent, lease or sale"). Searchable, so it is a column rather than an attribute.
ALTER TABLE `Listing` ADD COLUMN `dealType` VARCHAR(10) NULL;
CREATE INDEX `Listing_dealType_status_idx` ON `Listing`(`dealType`, `status`);
