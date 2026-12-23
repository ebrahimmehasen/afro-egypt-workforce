/**
 * Maps Prisma rows to the plain `src/lib/types.ts` shapes the UI and the pure
 * engines already expect — notably rendering DB `DateTime` columns back as the
 * ISO / `yyyy-MM-dd` strings the rest of the app works with.
 */
import type {
  Allowance as PAllowance,
  AttendanceLog as PAttendanceLog,
  AuditLogEntry as PAuditLogEntry,
  DailyAttendance as PDailyAttendance,
  Deduction as PDeduction,
  Department as PDepartment,
  Employee as PEmployee,
  EmployeeAcknowledgment as PEmployeeAcknowledgment,
  EmployeeDocument as PEmployeeDocument,
  Leave as PLeave,
  Mission as PMission,
  Overtime as POvertime,
  PayrollPeriod as PPayrollPeriod,
  PayrollRecord as PPayrollRecord,
  Shift as PShift,
} from "@prisma/client";
import type {
  Allowance,
  AttendanceLog,
  AuditLogEntry,
  DailyAttendance,
  Deduction,
  Department,
  Employee,
  EmployeeAcknowledgment,
  EmployeeDocument,
  Leave,
  Mission,
  Overtime,
  PayrollPeriod,
  PayrollRecord,
  Shift,
} from "@/lib/types";
import { quarantineOf } from "@/lib/punch-quarantine";
import { parseRequiredDocuments } from "@/lib/documents";
import { parseRequiredAcknowledgments } from "@/lib/acknowledgments";

export const dayStr = (d: Date): string => d.toISOString().slice(0, 10);
const iso = (d: Date): string => d.toISOString();
const isoOrNull = (d: Date | null): string | null => (d ? d.toISOString() : null);

export function toEmployee(e: PEmployee): Employee {
  return {
    id: e.id,
    employeeNumber: e.employeeNumber,
    name: e.name,
    departmentId: e.departmentId,
    jobTitle: e.jobTitle,
    hireDate: dayStr(e.hireDate),
    shiftId: e.shiftId,
    salaryType: e.salaryType,
    payTypeId: e.payTypeId ?? undefined,
    workScheduleId: e.workScheduleId ?? undefined,
    customWorkStart: e.customWorkStart ?? undefined,
    customWorkEnd: e.customWorkEnd ?? undefined,
    customOvertimeStart: e.customOvertimeStart ?? undefined,
    basicSalary: e.basicSalary,
    dailyRate: e.dailyRate ?? undefined,
    dailyWorkingHours: e.dailyWorkingHours,
    overtimeEligible: e.overtimeEligible,
    allowances: e.allowancesTotal,
    biometricDeviceUserId: e.biometricDeviceUserId ?? undefined,
    status: e.status,
    terminatedAt: e.terminatedAt ? iso(e.terminatedAt) : undefined,
    archivedAt: e.archivedAt ? iso(e.archivedAt) : undefined,
    phone: e.phone ?? undefined,
    address: e.address ?? undefined,
    qualification: e.qualification ?? undefined,
    militaryStatus: e.militaryStatus ?? undefined,
    nationalId: e.nationalId ?? undefined,
    gender: e.gender ?? undefined,
    isDriver: e.isDriver,
    attendanceExempt: e.attendanceExempt,
    requiredDocuments: parseRequiredDocuments(e.requiredDocuments),
    requiredAcknowledgments: parseRequiredAcknowledgments(e.requiredAcknowledgments),
    avatarColor: e.avatarColor ?? undefined,
  };
}

export function toEmployeeAcknowledgment(a: PEmployeeAcknowledgment): EmployeeAcknowledgment {
  return {
    id: a.id,
    employeeId: a.employeeId,
    key: a.key,
    label: a.label,
    // `a.fileUrl` is a private on-disk storage key (see DOCUMENT_STORAGE_ROOT) —
    // never exposed. The client gets the scope-checked API route instead.
    fileUrl: `/api/employees/${a.employeeId}/acknowledgments?key=${encodeURIComponent(a.key)}`,
    fileName: a.fileName ?? undefined,
    mimeType: a.mimeType ?? undefined,
    uploadedBy: a.uploadedBy ?? undefined,
    uploadedAt: iso(a.uploadedAt),
  };
}

export function toEmployeeDocument(d: PEmployeeDocument): EmployeeDocument {
  return {
    id: d.id,
    employeeId: d.employeeId,
    type: d.type,
    // see toEmployeeAcknowledgment — d.fileUrl is a private storage key, not a URL.
    fileUrl: `/api/employees/${d.employeeId}/documents?docId=${encodeURIComponent(d.id)}`,
    fileName: d.fileName ?? undefined,
    mimeType: d.mimeType ?? undefined,
    uploadedBy: d.uploadedBy ?? undefined,
    uploadedAt: iso(d.uploadedAt),
    rotation: d.rotation,
  };
}

export function toDepartment(d: PDepartment & { manager: { name: string } | null; supervisors?: { employeeId: string }[] }): Department {
  return { id: d.id, name: d.name, managerId: d.managerId ?? undefined, managerName: d.manager?.name, supervisorIds: (d.supervisors ?? []).map((s) => s.employeeId) };
}

export function toShift(s: PShift): Shift {
  return {
    id: s.id,
    name: s.name,
    startTime: s.startTime,
    endTime: s.endTime,
    gracePeriodMinutes: s.gracePeriodMinutes,
    workDays: (s.workDays as number[]) ?? [],
    allowOvertime: s.allowOvertime,
  };
}

export function toAttendanceLog(l: PAttendanceLog): AttendanceLog {
  const quarantine = quarantineOf(l.rawPayload);
  return {
    id: l.id,
    employeeId: l.employeeId,
    deviceId: l.deviceId ?? "",
    timestamp: iso(l.timestamp),
    punchType: l.punchType,
    source: l.source,
    ...(quarantine ? { quarantined: { twinId: quarantine.twinId, correctionStamp: quarantine.correctionStamp } } : {}),
  };
}

export function toDailyAttendance(a: PDailyAttendance): DailyAttendance {
  return {
    id: a.id,
    employeeId: a.employeeId,
    date: dayStr(a.date),
    shiftId: a.shiftId,
    scheduledStart: iso(a.scheduledStart),
    scheduledEnd: iso(a.scheduledEnd),
    actualIn: isoOrNull(a.actualIn),
    actualOut: isoOrNull(a.actualOut),
    lateMinutes: a.lateMinutes,
    deductibleLateMinutes: a.deductibleLateMinutes,
    earlyLeaveMinutes: a.earlyLeaveMinutes,
    workedMinutes: a.workedMinutes,
    overtimeMinutes: a.overtimeMinutes,
    status: a.status,
    correctionReason: a.correctionReason ?? undefined,
    correctedBy: a.correctedBy ?? undefined,
    correctedAt: isoOrNull(a.correctedAt) ?? undefined,
  };
}

export function toLeave(l: PLeave): Leave {
  return {
    id: l.id,
    employeeId: l.employeeId,
    type: l.type,
    from: dayStr(l.from),
    to: dayStr(l.to),
    reason: l.reason,
    startTime: l.startTime ?? undefined,
    durationMinutes: l.durationMinutes ?? undefined,
    status: l.status,
    approvedBy: l.approvedBy ?? undefined,
    createdAt: iso(l.createdAt),
  };
}

export function toMission(m: PMission): Mission {
  return {
    id: m.id,
    employeeId: m.employeeId,
    destination: m.destination,
    from: dayStr(m.from),
    to: dayStr(m.to),
    startTime: m.startTime ?? undefined,
    endTime: m.endTime ?? undefined,
    confirmedEnd: m.confirmedEnd ?? undefined,
    durationMinutes: m.durationMinutes ?? undefined,
    reason: m.reason ?? undefined,
    status: m.status,
    approvedBy: m.approvedBy ?? undefined,
    createdBy: m.createdBy ?? undefined,
    createdAt: iso(m.createdAt),
  };
}

export function toOvertime(o: POvertime): Overtime {
  return {
    id: o.id,
    employeeId: o.employeeId,
    date: dayStr(o.date),
    hours: o.hours,
    hourlyRate: o.hourlyRate,
    amount: o.amount,
    status: o.status,
    approvedBy: o.approvedBy ?? undefined,
    notes: o.notes ?? undefined,
    createdAt: iso(o.createdAt),
    kind: o.kind,
    multiplier: o.multiplier ?? undefined,
    autoGenerated: o.autoGenerated,
    originalHours: o.originalHours ?? undefined,
    originalAmount: o.originalAmount ?? undefined,
    editedBy: o.editedBy ?? undefined,
  };
}

export function toDeduction(d: PDeduction): Deduction {
  return {
    id: d.id,
    employeeId: d.employeeId,
    type: d.type,
    amount: d.amount,
    date: dayStr(d.date),
    reason: d.reason,
    notes: d.notes ?? undefined,
    createdAt: iso(d.createdAt),
    autoGenerated: d.autoGenerated,
    editedBy: d.editedBy ?? undefined,
    originalAmount: d.originalAmount ?? undefined,
  };
}

export function toAllowance(a: PAllowance): Allowance {
  return {
    id: a.id,
    employeeId: a.employeeId,
    type: a.type,
    amount: a.amount,
    monthly: a.monthly,
    effectiveYear: a.effectiveYear ?? undefined,
    effectiveMonth: a.effectiveMonth ?? undefined,
    notes: a.notes ?? undefined,
  };
}

export function toPayrollPeriod(p: PPayrollPeriod): PayrollPeriod {
  return {
    id: p.id,
    label: p.label,
    year: p.year,
    month: p.month,
    status: p.status,
    calculatedAt: isoOrNull(p.calculatedAt) ?? undefined,
    approvedAt: isoOrNull(p.approvedAt) ?? undefined,
    closedAt: isoOrNull(p.closedAt) ?? undefined,
  };
}

export function toPayrollRecord(r: PPayrollRecord): PayrollRecord {
  return {
    id: r.id,
    periodId: r.periodId,
    employeeId: r.employeeId,
    basicSalary: r.basicSalary,
    allowances: r.allowances,
    overtimeAmount: r.overtimeAmount,
    incentives: r.incentives,
    bonuses: r.bonuses,
    grossSalary: r.grossSalary,
    lateDeduction: r.lateDeduction,
    absenceDeduction: r.absenceDeduction,
    earlyLeaveDeduction: r.earlyLeaveDeduction,
    penalties: r.penalties,
    advances: r.advances,
    otherDeductions: r.otherDeductions,
    totalDeductions: r.totalDeductions,
    netSalary: r.netSalary,
    paidDaysCount: r.paidDaysCount ?? undefined,
    dailyRateApplied: r.dailyRateApplied ?? undefined,
  };
}

export function toAuditLogEntry(a: PAuditLogEntry): AuditLogEntry {
  return {
    id: a.id,
    userName: a.userName,
    action: a.action,
    module: a.module,
    oldValue: a.oldValue,
    newValue: a.newValue,
    reason: a.reason ?? undefined,
    timestamp: iso(a.timestamp),
  };
}
