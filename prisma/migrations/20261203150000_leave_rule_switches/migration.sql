-- AlterTable
ALTER TABLE `PayrollSettings` ADD COLUMN `sickAlwaysPermitted` BOOLEAN NOT NULL DEFAULT true;
-- AlterTable
ALTER TABLE `PayrollSettings` ADD COLUMN `excusedNotFromBalance` BOOLEAN NOT NULL DEFAULT true;
