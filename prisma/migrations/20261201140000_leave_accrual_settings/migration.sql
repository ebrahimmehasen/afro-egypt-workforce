-- AlterTable
ALTER TABLE `PayrollSettings`
  ADD COLUMN `annualDaysPerYear` INT NOT NULL DEFAULT 21,
  ADD COLUMN `eligibilityMonths` INT NOT NULL DEFAULT 6,
  ADD COLUMN `annualNoticeHours` INT NOT NULL DEFAULT 48,
  ADD COLUMN `casualDaysPerYear` INT NOT NULL DEFAULT 6,
  ADD COLUMN `casualCapEnabled` BOOLEAN NOT NULL DEFAULT false;
