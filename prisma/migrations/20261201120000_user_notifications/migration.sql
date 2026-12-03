-- CreateTable
CREATE TABLE `UserNotification` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `key` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `body` TEXT NOT NULL,
    `href` VARCHAR(191) NOT NULL,
    `secondaryHref` VARCHAR(191) NULL,
    `secondaryLabel` VARCHAR(191) NULL,
    `tone` VARCHAR(191) NOT NULL DEFAULT 'info',
    `actionable` BOOLEAN NOT NULL DEFAULT false,
    `eventAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actionedAt` DATETIME(3) NULL,

    INDEX `UserNotification_userId_actionedAt_idx`(`userId`, `actionedAt`),
    INDEX `UserNotification_userId_eventAt_idx`(`userId`, `eventAt`),
    UNIQUE INDEX `UserNotification_userId_key_key`(`userId`, `key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
