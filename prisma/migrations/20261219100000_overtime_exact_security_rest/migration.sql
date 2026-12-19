-- Overtime (owner, 19 Dec): counted once 30 minutes past the leaving time, then every minute exactly.
ALTER TABLE `PayType` MODIFY `overtimeMinimumMinutes` INTEGER NOT NULL DEFAULT 30, MODIFY `overtimeStepMinutes` INTEGER NOT NULL DEFAULT 1;
UPDATE `PayType` SET `overtimeMinimumMinutes` = 30, `overtimeStepMinutes` = 1;

-- Security on the night schedule gets the rotating weekly day off too (the day schedule already has it).
UPDATE `WorkSchedule` SET `rotatingWeeklyOff` = true WHERE `id` = 'schedule-0000-0800';
