-- A photo a user uploads for their own account (system admins). Without one, an account linked to an employee shows
-- that employee's personal photo.
ALTER TABLE `User` ADD COLUMN `photoKey` VARCHAR(191) NULL;
