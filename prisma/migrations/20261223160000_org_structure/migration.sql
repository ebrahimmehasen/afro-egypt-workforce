-- The company structure (owner, 23 Dec 2026): ranks on accounts, department supervisors, and hiding pay by rank or person.

ALTER TABLE `User`
  ADD COLUMN `orgRank` ENUM('owner', 'executive', 'department_manager', 'department_supervisor', 'employee') NULL,
  ADD COLUMN `hidePay` BOOLEAN NULL,
  ADD COLUMN `permissionGrants` JSON NULL;

CREATE TABLE `DepartmentSupervisor` (
  `departmentId` VARCHAR(191) NOT NULL,
  `employeeId` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `DepartmentSupervisor_employeeId_idx`(`employeeId`),
  PRIMARY KEY (`departmentId`, `employeeId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `DepartmentSupervisor` ADD CONSTRAINT `DepartmentSupervisor_departmentId_fkey` FOREIGN KEY (`departmentId`) REFERENCES `Department`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `DepartmentSupervisor` ADD CONSTRAINT `DepartmentSupervisor_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `Employee`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE `OrgRankSetting` (
  `rank` ENUM('owner', 'executive', 'department_manager', 'department_supervisor', 'employee') NOT NULL,
  `hidePay` BOOLEAN NOT NULL DEFAULT false,
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`rank`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Every system-admin account is an owner; the department-head accounts are department supervisors; everyone else an employee.
UPDATE `User` SET `orgRank` = 'owner' WHERE `role` = 'admin';
UPDATE `User` SET `orgRank` = 'department_supervisor' WHERE `role` = 'supervisor';
UPDATE `User` SET `orgRank` = 'employee' WHERE `orgRank` IS NULL;

-- A department whose "manager" is a supervisor account's employee: that person is its supervisor, and the manager seat is vacant.
INSERT INTO `DepartmentSupervisor` (`departmentId`, `employeeId`)
  SELECT DISTINCT d.`id`, d.`managerId` FROM `Department` d JOIN `User` u ON u.`employeeId` = d.`managerId` AND u.`role` = 'supervisor'
  WHERE d.`managerId` IS NOT NULL;
UPDATE `Department` d JOIN `User` u ON u.`employeeId` = d.`managerId` AND u.`role` = 'supervisor' SET d.`managerId` = NULL;
