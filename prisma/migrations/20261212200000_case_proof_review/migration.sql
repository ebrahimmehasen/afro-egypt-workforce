-- Case proof review: HR or the system admin accepts or rejects every sent case. Additive only: two new enum values and
-- three nullable columns; no existing row changes.

ALTER TABLE `CaseProof` MODIFY `status` ENUM('draft', 'saved', 'raised', 'accepted', 'rejected') NOT NULL DEFAULT 'draft';

ALTER TABLE `CaseProof` ADD COLUMN `reviewedByName` VARCHAR(191) NULL,
    ADD COLUMN `reviewedAt` DATETIME(3) NULL,
    ADD COLUMN `reviewNote` TEXT NULL;
