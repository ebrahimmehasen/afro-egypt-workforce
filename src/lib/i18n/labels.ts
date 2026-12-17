import { Dictionary } from "@/lib/i18n/dictionary";
import {
  AllowanceType,
  AttendanceStatus,
  DeductionType,
  LeaveType,
  PayrollPeriodStatus,
  PayrollRecord,
  RequestStatus,
  Role,
  User,
} from "@/lib/types";

// Demo accounts whose "name" is really a generic role description (not a person's
// proper name) — translate these; real names (e.g. "Ahmed HR", "أحمد علي") stay as typed.
const GENERIC_DEMO_NAMES = new Set(["مدير النظام", "مشرف الإنتاج"]);

export function displayUserName(user: Pick<User, "name" | "role" | "departmentId">, t: Dictionary): string {
  if (!GENERIC_DEMO_NAMES.has(user.name)) return user.name;
  return roleLabel(user.role, t);
}

export function attendanceStatusLabel(status: AttendanceStatus, t: Dictionary): string {
  const map: Record<AttendanceStatus, string> = {
    present: t.statuses.present,
    late: t.statuses.late,
    absent: t.statuses.absent,
    leave: t.statuses.leave,
    mission: t.statuses.mission,
    excused_absence: t.statuses.excusedAbsence,
    early_leave: t.statuses.earlyLeave,
    missing_punch: t.statuses.missingPunch,
  };
  return map[status];
}

export function requestStatusLabel(status: RequestStatus, t: Dictionary): string {
  const map: Record<RequestStatus, string> = {
    pending: t.statuses.pending,
    approved: t.statuses.approved,
    rejected: t.statuses.rejected,
  };
  return map[status];
}

export function leaveTypeLabel(type: LeaveType, t: Dictionary): string {
  const map: Record<LeaveType, string> = {
    annual: t.leaveTypes.annual,
    casual: t.leaveTypes.casual,
    sick: t.leaveTypes.sick,
    unpaid: t.leaveTypes.unpaid,
    mission: t.leaveTypes.mission,
    permission: t.leaveTypes.permission,
    excused_absence: t.leaveTypes.excusedAbsence,
    day_by_day: t.leaveTypes.dayByDay,
  };
  return map[type];
}

export function deductionTypeLabel(type: DeductionType, t: Dictionary): string {
  const map: Record<DeductionType, string> = {
    late: t.deductionTypes.late,
    absence: t.deductionTypes.absence,
    early_leave: t.deductionTypes.earlyLeave,
    permission: t.deductionTypes.permission,
    unauthorized_exit: t.deductionTypes.unauthorizedExit,
    penalty: t.deductionTypes.penalty,
    advance: t.deductionTypes.advance,
    admin_deduction: t.deductionTypes.adminDeduction,
    other: t.deductionTypes.other,
    permission_overrun: t.deductionTypes.permissionOverrun,
  };
  return map[type];
}

export function allowanceTypeLabel(type: AllowanceType, t: Dictionary): string {
  const map: Record<AllowanceType, string> = {
    transport: t.allowanceTypes.transport,
    meal: t.allowanceTypes.meal,
    fixed: t.allowanceTypes.fixed,
    incentive: t.allowanceTypes.incentive,
    bonus: t.allowanceTypes.bonus,
  };
  return map[type];
}

export function payrollPeriodStatusLabel(status: PayrollPeriodStatus, t: Dictionary): string {
  const map: Record<PayrollPeriodStatus, string> = {
    draft: t.payrollPeriodStatus.draft,
    calculated: t.payrollPeriodStatus.calculated,
    approved: t.payrollPeriodStatus.approved,
    closed: t.payrollPeriodStatus.closed,
  };
  return map[status];
}

export function roleLabel(role: Role, t: Dictionary): string {
  const map: Record<Role, string> = {
    admin: t.roles.admin,
    hr: t.roles.hr,
    supervisor: t.roles.supervisor,
    staff: t.roles.staff,
    employee: t.roles.employee,
  };
  return map[role];
}

export const NAV_ITEMS = [
  { href: "/dashboard", key: "dashboard", icon: "LayoutDashboard" },
  { href: "/employees", key: "employees", icon: "Users" },
  { href: "/departments", key: "departments", icon: "Building2" },
  { href: "/shifts", key: "shifts", icon: "Clock" },
  { href: "/attendance", key: "attendance", icon: "Fingerprint" },
  { href: "/leaves", key: "leaves", icon: "CalendarDays" },
  { href: "/missions", key: "missions", icon: "Plane" },
  { href: "/overtime", key: "overtime", icon: "TimerReset" },
  { href: "/requests", key: "requests", icon: "ClipboardList" },
  { href: "/case-proof", key: "caseProof", icon: "Camera" },
  { href: "/deductions", key: "deductions", icon: "MinusCircle" },
  { href: "/bonuses", key: "bonuses", icon: "Gift" },
  { href: "/payroll", key: "payroll", icon: "Wallet" },
  { href: "/reports", key: "reports", icon: "FileBarChart" },
  { href: "/workforce-cost", key: "workforceCost", icon: "TrendingUp" },
  { href: "/audit-log", key: "auditLog", icon: "History" },
  { href: "/users", key: "users", icon: "ShieldCheck" },
  { href: "/evaluation", key: "evaluation", icon: "Award" },
  { href: "/change-requests", key: "changeRequests", icon: "ClipboardCheck" },
  { href: "/biometric-device", key: "biometricDevice", icon: "ScanFace" },
  { href: "/settings", key: "settings", icon: "Settings" },
] as const;

export function navLabel(key: (typeof NAV_ITEMS)[number]["key"], t: Dictionary): string {
  return t.nav[key];
}

export interface BreakdownRow {
  label: string;
  amount: number;
}

/**
 * Builds payslip/breakdown line items from a PayrollRecord's numeric fields — never from pre-baked labels, so it
 * stays correct in either language. Shown in this order: the earnings, their `total`, then `overtime` on its own
 * line, then the deductions, then the net. The total leaves overtime out: it is the stored gross less the stored
 * overtime — display only, nothing recalculated — so total + overtime − deductions is still the stored net.
 */
export function payrollBreakdownRows(
  record: PayrollRecord,
  t: Dictionary,
  /** the period's posted time-past-a-permission deductions, which the stored late deduction includes */
  permissionOverrun = 0,
): { earnings: BreakdownRow[]; total: number; overtime: BreakdownRow; deductions: BreakdownRow[] } {
  const isDaily = record.paidDaysCount != null;
  // shown on a line of its own, taken out of the late deduction that holds it (never more than it holds)
  const overrun = Math.max(0, Math.min(permissionOverrun, record.lateDeduction));
  return {
    earnings: [
      isDaily
        ? {
            label: `${t.payslip.basicSalary} (${record.paidDaysCount} ${t.common.days} × ${record.dailyRateApplied})`,
            amount: record.basicSalary,
          }
        : { label: t.payslip.basicSalary, amount: record.basicSalary },
      { label: t.payslip.allowances, amount: record.allowances },
      ...(record.incentives ? [{ label: t.allowanceTypes.incentive, amount: record.incentives }] : []),
      ...(record.bonuses ? [{ label: t.allowanceTypes.bonus, amount: record.bonuses }] : []),
    ],
    total: record.grossSalary - record.overtimeAmount,
    overtime: { label: t.payslip.overtime, amount: record.overtimeAmount },
    deductions: [
      { label: t.payslip.lateDeduction, amount: record.lateDeduction - overrun },
      ...(overrun ? [{ label: t.deductionTypes.permissionOverrun, amount: overrun }] : []),
      // a daily worker has no absence deduction — absent days simply aren't paid
      ...(isDaily ? [] : [{ label: t.payslip.absenceDeduction, amount: record.absenceDeduction }]),
      ...(record.earlyLeaveDeduction ? [{ label: t.payslip.earlyLeaveDeduction, amount: record.earlyLeaveDeduction }] : []),
      ...(record.penalties ? [{ label: t.payslip.penalties, amount: record.penalties }] : []),
      ...(record.advances ? [{ label: t.payslip.advances, amount: record.advances }] : []),
      ...(record.otherDeductions ? [{ label: t.payslip.otherDeductions, amount: record.otherDeductions }] : []),
    ],
  };
}

/** What an addition on the overtime list is: overtime, weekly-day-off or holiday work, Thursday time. */
export function overtimeKindLabel(kind: string | undefined, t: Dictionary): string {
  switch (kind) {
    case "friday":
      return t.overtime.kindFriday;
    case "holiday":
      return t.overtime.kindHoliday;
    case "thursday_extra":
      return t.overtime.kindThursday;
    default:
      return t.overtime.kindOvertime;
  }
}
