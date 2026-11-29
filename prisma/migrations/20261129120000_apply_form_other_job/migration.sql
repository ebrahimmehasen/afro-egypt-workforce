-- DropForeignKey
ALTER TABLE `JobApplication` DROP FOREIGN KEY `JobApplication_jobOpeningId_fkey`;

-- AlterTable
ALTER TABLE `JobApplication` MODIFY `jobOpeningId` VARCHAR(191) NULL,
    ADD COLUMN `otherJobTitle` VARCHAR(191) NULL;

-- AddForeignKey
ALTER TABLE `JobApplication` ADD CONSTRAINT `JobApplication_jobOpeningId_fkey` FOREIGN KEY (`jobOpeningId`) REFERENCES `JobOpening`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE `RecruitmentSettings` (
    `id` VARCHAR(191) NOT NULL DEFAULT 'singleton',
    `allowOtherJob` BOOLEAN NOT NULL DEFAULT false,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
