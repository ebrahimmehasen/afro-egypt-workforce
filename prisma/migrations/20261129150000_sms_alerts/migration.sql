-- CreateTable
CREATE TABLE `SmsTemplate` (
    `id` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `body` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `SmsMessage` (
    `id` VARCHAR(191) NOT NULL,
    `audience` VARCHAR(191) NOT NULL,
    `audienceRef` VARCHAR(191) NOT NULL DEFAULT '',
    `body` TEXT NOT NULL,
    `recipientCount` INTEGER NOT NULL,
    `withoutPhoneCount` INTEGER NOT NULL DEFAULT 0,
    `recipientsJson` LONGTEXT NOT NULL,
    `status` VARCHAR(191) NOT NULL,
    `createdBy` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `SmsMessage_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
