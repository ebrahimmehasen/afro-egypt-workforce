import { ABSENCE_LEAVE_TYPES, chargedLeaveDays, calendarDays, type DayKind, type DayKindOf } from "@/lib/leave-balance";

/** One calendar day of one leave request. */
export interface LeaveDayRow {
  key: string;
  leaveId: string;
  employeeId: string;
  /** yyyy-MM-dd */
  date: string;
  type: string;
  status: string;
  /** what kind of day it is for this employee: a working day, the weekly day off, or an official holiday */
  kind: DayKind;
  /** whether this day is one the leave charges (the same rule as the balance: working days, plus a day off inside the range) */
  counted: boolean;
  startTime?: string;
  durationMinutes?: number;
}

export interface LeaveForDays {
  id: string;
  employeeId: string;
  type: string;
  status: string;
  from: string;
  to: string;
  startTime?: string;
  durationMinutes?: number;
}

/** A leave is never expanded past this many days (a typo'd year must not freeze the page). */
const MAX_DAYS = 400;

/**
 * The leave split into its individual days, each with the kind of day it is and whether it counts. It reads the leave's
 * own from/to and the same day-kind rule and "charged days" rule the annual balance uses, so what this view counts is
 * what the balance counts. A mission or a timed permission lists its days but never counts one (it takes nothing).
 */
export function leaveDayRows(leave: LeaveForDays, kindOf: DayKindOf): LeaveDayRow[] {
  const days = calendarDays(leave.from, leave.to).slice(0, MAX_DAYS);
  const charged = ABSENCE_LEAVE_TYPES.includes(leave.type) ? new Set(chargedLeaveDays(leave.from, leave.to, kindOf).map((d) => d.day)) : new Set<string>();
  return days.map((date) => ({
    key: `${leave.id}:${date}`,
    leaveId: leave.id,
    employeeId: leave.employeeId,
    date,
    type: leave.type,
    status: leave.status,
    kind: kindOf(date),
    counted: charged.has(date),
    ...(leave.startTime ? { startTime: leave.startTime } : {}),
    ...(leave.durationMinutes != null ? { durationMinutes: leave.durationMinutes } : {}),
  }));
}

/** Rows of a month ("yyyy-MM"), oldest day first, then by employee, so one day lists everyone who is away. */
export function rowsOfMonth(rows: LeaveDayRow[], month: string): LeaveDayRow[] {
  return rows.filter((r) => r.date.startsWith(`${month}-`)).sort((a, b) => (a.date === b.date ? a.employeeId.localeCompare(b.employeeId) : a.date < b.date ? -1 : 1));
}
