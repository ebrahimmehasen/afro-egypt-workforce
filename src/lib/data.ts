import { FALLBACK_PAY_PERIOD_START_DAY, FALLBACK_WEEKLY_OFF_DAYS } from "@/lib/pay-defaults";
import { DEFAULT_ANNUAL_DAYS_PER_YEAR, DEFAULT_CASUAL_DAYS_PER_YEAR, DEFAULT_FIRST_YEAR_LEAVE_DAYS, DEFAULT_SENIOR_LEAVE_DAYS, ELIGIBILITY_MONTHS, NOTICE_HOURS } from "@/lib/leave-balance";
import { prisma } from "@/lib/prisma";
import { Store } from "@/lib/store";
import { withOpenShift } from "@/lib/attendance-engine";
import { terminatedLast } from "@/lib/employee-order";
import { AttendanceLog, AuditLogEntry } from "@/lib/types";
import {
  toAllowance,
  toAttendanceLog,
  toAuditLogEntry,
  toDailyAttendance,
  toDeduction,
  toDepartment,
  toEmployee,
  toEmployeeAcknowledgment,
  toEmployeeDocument,
  toLeave,
  toMission,
  toOvertime,
  toPayrollPeriod,
  toPayrollRecord,
  toShift,
} from "@/lib/serialize";

export const DEFAULT_COMPANY_SETTINGS = {
  companyName: "أفرو إيجبت للصناعات الهندسية",
  logoUrl: "/brand/afro-egypt-logo.jpg",
  address: "المنطقة الصناعية، القاهرة، مصر",
  phone: "+20 2 0000 0000",
};
const DEFAULT_ATTENDANCE_SETTINGS = {
  defaultGracePeriodMinutes: 10,
  lateDeductionPerMinute: 5,
  earlyLeaveDeductionPerMinute: 5,
  absenceDeductionDays: 1,
  weeklyOffDays: FALLBACK_WEEKLY_OFF_DAYS,
};
const DEFAULT_PAYROLL_SETTINGS = {
  overtimeHourlyMultiplier: 1.5,
  workingDaysPerMonth: 26,
  workingHoursPerDay: 8,
  payPeriodStartDay: FALLBACK_PAY_PERIOD_START_DAY,
  annualDaysPerYear: DEFAULT_ANNUAL_DAYS_PER_YEAR,
  firstYearLeaveDays: DEFAULT_FIRST_YEAR_LEAVE_DAYS,
  seniorLeaveDays: DEFAULT_SENIOR_LEAVE_DAYS,
  eligibilityMonths: ELIGIBILITY_MONTHS,
  annualNoticeHours: NOTICE_HOURS,
  casualDaysPerYear: DEFAULT_CASUAL_DAYS_PER_YEAR,
  casualCapEnabled: true,
  sickAlwaysPermitted: true,
  excusedNotFromBalance: true,
};

/**
 * Loads a full read-model snapshot from the database in the shape the pages,
 * selectors and pure engines expect. Soft-deleted employees / departments /
 * shifts are excluded. Single factory scale — a handful of `findMany`s per
 * request is fine; optimise hot paths later if needed.
 */
export async function getDb(): Promise<Store> {
  const [
    employees,
    departments,
    shifts,
    dailyAttendance,
    leaves,
    missions,
    overtime,
    deductions,
    allowances,
    payrollPeriods,
    payrollRecords,
    employeeDocuments,
    employeeAcknowledgments,
    companySettings,
    attendanceSettings,
    payrollSettings,
  ] = await Promise.all([
    prisma.employee.findMany({ where: { deletedAt: null }, orderBy: { id: "asc" } }),
    prisma.department.findMany({
      where: { deletedAt: null },
      orderBy: { id: "asc" },
      include: { manager: { select: { name: true } }, supervisors: { select: { employeeId: true } } },
    }),
    prisma.shift.findMany({ where: { deletedAt: null }, orderBy: { id: "asc" } }),
    prisma.dailyAttendance.findMany({ orderBy: { date: "asc" } }),
    prisma.leave.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.mission.findMany({ orderBy: { createdAt: "desc" } }),
    // a system addition someone removed is kept only so it isn't posted again - it no longer counts
    prisma.overtime.findMany({ where: { voidedAt: null }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] }),
    // a system deduction someone removed is kept only so it isn't posted again - it no longer counts
    prisma.deduction.findMany({ where: { voidedAt: null }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] }),
    prisma.allowance.findMany(),
    prisma.payrollPeriod.findMany({ orderBy: [{ year: "desc" }, { month: "desc" }] }),
    prisma.payrollRecord.findMany(),
    prisma.employeeDocument.findMany(),
    prisma.employeeAcknowledgment.findMany({ orderBy: { uploadedAt: "desc" } }),
    prisma.companySettings.findUnique({ where: { id: "singleton" } }),
    prisma.attendanceSettings.findUnique({ where: { id: "singleton" } }),
    prisma.payrollSettings.findUnique({ where: { id: "singleton" } }),
  ]);

  return {
    // terminated employees sink to the end of every list built from this (sort is stable, so the id order holds within each group)
    employees: employees.map(toEmployee).sort(terminatedLast),
    departments: departments.map(toDepartment),
    shifts: shifts.map(toShift),
    // one-punch days of a shift still running read as present, see withOpenShift
    dailyAttendance: dailyAttendance.map((a) => withOpenShift(toDailyAttendance(a))),
    leaves: leaves.map(toLeave),
    missions: missions.map(toMission),
    overtime: overtime.map(toOvertime),
    deductions: deductions.map(toDeduction),
    allowances: allowances.map(toAllowance),
    payrollPeriods: payrollPeriods.map(toPayrollPeriod),
    payrollRecords: payrollRecords.map(toPayrollRecord),
    employeeDocuments: employeeDocuments.map(toEmployeeDocument),
    employeeAcknowledgments: employeeAcknowledgments.map(toEmployeeAcknowledgment),
    companySettings: companySettings
      ? {
          companyName: companySettings.companyName,
          logoUrl: companySettings.logoUrl,
          address: companySettings.address,
          phone: companySettings.phone,
        }
      : DEFAULT_COMPANY_SETTINGS,
    attendanceSettings: attendanceSettings
      ? {
          defaultGracePeriodMinutes: attendanceSettings.defaultGracePeriodMinutes,
          lateDeductionPerMinute: attendanceSettings.lateDeductionPerMinute,
          earlyLeaveDeductionPerMinute: attendanceSettings.earlyLeaveDeductionPerMinute,
          absenceDeductionDays: attendanceSettings.absenceDeductionDays,
          weeklyOffDays: attendanceSettings.weeklyOffDays,
        }
      : DEFAULT_ATTENDANCE_SETTINGS,
    payrollSettings: payrollSettings
      ? {
          overtimeHourlyMultiplier: payrollSettings.overtimeHourlyMultiplier,
          workingDaysPerMonth: payrollSettings.workingDaysPerMonth,
          workingHoursPerDay: payrollSettings.workingHoursPerDay,
          payPeriodStartDay: payrollSettings.payPeriodStartDay,
          approveOnlyAfterPeriodEnd: payrollSettings.approveOnlyAfterPeriodEnd,
          autoApproveAtPeriodEnd: payrollSettings.autoApproveAtPeriodEnd,
          annualDaysPerYear: payrollSettings.annualDaysPerYear,
          firstYearLeaveDays: payrollSettings.firstYearLeaveDays,
          seniorLeaveDays: payrollSettings.seniorLeaveDays,
          eligibilityMonths: payrollSettings.eligibilityMonths,
          annualNoticeHours: payrollSettings.annualNoticeHours,
          casualDaysPerYear: payrollSettings.casualDaysPerYear,
          casualCapEnabled: payrollSettings.casualCapEnabled,
          creditWorkedHolidays: payrollSettings.creditWorkedHolidays,
          recordedExcuseCountsAnyTime: payrollSettings.recordedExcuseCountsAnyTime,
          sickAlwaysPermitted: payrollSettings.sickAlwaysPermitted,
          excusedNotFromBalance: payrollSettings.excusedNotFromBalance,
        }
      : DEFAULT_PAYROLL_SETTINGS,
  };
}

/**
 * Raw punches whose timestamp falls on the given UTC calendar day, optionally
 * narrowed to a set of employees. Kept out of `getDb()` — this table is
 * append-only and unbounded, so it is always read with a date bound.
 */
export async function getAttendanceLogsForDate(
  date: string,
  employeeIds?: Iterable<string>,
): Promise<AttendanceLog[]> {
  const from = new Date(`${date}T00:00:00.000Z`);
  const to = new Date(from);
  to.setUTCDate(to.getUTCDate() + 1);
  const ids = employeeIds ? [...employeeIds] : undefined;

  const rows = await prisma.attendanceLog.findMany({
    where: {
      timestamp: { gte: from, lt: to },
      ...(ids ? { employeeId: { in: ids } } : {}),
    },
    orderBy: { timestamp: "asc" },
  });
  return rows.map(toAttendanceLog);
}

/** Most recent audit-log entries, newest first. Bounded — the full trail is never loaded at once. */
export async function getAuditLog(limit = 200): Promise<AuditLogEntry[]> {
  const rows = await prisma.auditLogEntry.findMany({
    orderBy: { timestamp: "desc" },
    take: limit,
  });
  return rows.map(toAuditLogEntry);
}
