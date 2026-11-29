-- AlterTable
ALTER TABLE `WorkSchedule` ADD COLUMN `rotatingWeeklyOff` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `ignoreHolidays` BOOLEAN NOT NULL DEFAULT false;
