-- CreateTable
CREATE TABLE `NotificationSettings` (
    `id` VARCHAR(191) NOT NULL DEFAULT 'singleton',
    `bulkDeleteEnabled` BOOLEAN NOT NULL DEFAULT false,
    `retentionDays` INTEGER NOT NULL DEFAULT 30,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
