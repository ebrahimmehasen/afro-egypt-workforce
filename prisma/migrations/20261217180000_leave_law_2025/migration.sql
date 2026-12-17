-- Leave entitlement by Labour Law 14 of 2025: the first-year and the 50-years-old / 10-years-of-service days become
-- settings, and casual leave goes from 6 to 7 days (only where it is still the old default). No leave is touched.
ALTER TABLE `PayrollSettings` ADD COLUMN `firstYearLeaveDays` INTEGER NOT NULL DEFAULT 15,
    ADD COLUMN `seniorLeaveDays` INTEGER NOT NULL DEFAULT 30,
    MODIFY `casualDaysPerYear` INTEGER NOT NULL DEFAULT 7;

UPDATE `PayrollSettings` SET `casualDaysPerYear` = 7 WHERE `casualDaysPerYear` = 6;
