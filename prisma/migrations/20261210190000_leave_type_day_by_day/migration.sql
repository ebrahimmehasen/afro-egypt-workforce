-- A new leave type, «يوم بيوم» (day_by_day): filed from-date to-date like any leave, counted as a normal leave day,
-- but never taken from the annual-leave balance. Additive: the existing values and rows are untouched.
ALTER TABLE `Leave` MODIFY `type` ENUM('annual', 'casual', 'sick', 'unpaid', 'mission', 'permission', 'excused_absence', 'day_by_day') NOT NULL;
