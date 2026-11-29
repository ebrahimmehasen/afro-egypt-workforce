-- AlterTable
ALTER TABLE `caseproof` MODIFY `status` ENUM('draft', 'saved', 'raised') NOT NULL DEFAULT 'draft';

-- AlterTable
ALTER TABLE `user` ADD COLUMN `headAccess` JSON NULL;
