-- Thursday as a normal day for daily workers (owner, 23 Dec 2026): leaving after 16:30 on Thursday is charged as a permission.
ALTER TABLE `PayType` ADD COLUMN `thursdayLeaveAsPermission` BOOLEAN NOT NULL DEFAULT false;
UPDATE `PayType` SET `thursdayLeaveAsPermission` = true WHERE `id` = 'paytype-daily';
