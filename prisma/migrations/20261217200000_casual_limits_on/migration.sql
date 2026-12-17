-- The casual-leave limits (days a year, 2 days in a row) are applied from now on: the switch is turned on, and on by
-- default. No leave is touched.
ALTER TABLE `PayrollSettings` MODIFY `casualCapEnabled` BOOLEAN NOT NULL DEFAULT true;

UPDATE `PayrollSettings` SET `casualCapEnabled` = true;
