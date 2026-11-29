import { prisma } from "@/lib/prisma";
import { dayKind, parseWeeklyOffDays } from "@/lib/pay-engine";
import { FALLBACK_WEEKLY_OFF_DAYS } from "@/lib/pay-defaults";
import { ABSENCE_TRACKING_FROM } from "@/lib/attendance-engine";
import { dayStr } from "@/lib/serialize";
import { rotatingOffCredit, type BalanceLeave, type DayKindOf } from "@/lib/leave-balance";

/**
 * Reads the weekly day off (Settings → attendance) and the public holidays once, and returns what kind of day a
 * date is — the same two sources and the same answer the pay rules use, so the leave balance and pay always agree
 * on which days are Fridays and holidays.
 */
export async function loadDayKindRule(): Promise<DayKindOf> {
  const [attendance, holidays] = await Promise.all([
    prisma.attendanceSettings.findUnique({ where: { id: "singleton" } }),
    prisma.holiday.findMany(),
  ]);
  const weeklyOff = parseWeeklyOffDays(attendance?.weeklyOffDays ?? FALLBACK_WEEKLY_OFF_DAYS);
  const spans = holidays.map((h) => ({ from: dayStr(h.from), to: dayStr(h.to) }));
  return (day) => dayKind(day, weeklyOff, spans);
}

/** The employees on a work schedule flagged "rotating weekly off" (security): Friday is a normal day for them. */
export async function loadRotatingEmployeeIds(): Promise<Set<string>> {
  const rows = await prisma.employee.findMany({ where: { deletedAt: null, workSchedule: { is: { rotatingWeeklyOff: true } } }, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}

/** For a rotating-weekly-off employee the weekly off is not a fixed day: Friday counts as a working day. Holidays unchanged. */
export const rotatingKindOf = (base: DayKindOf): DayKindOf => (day) => {
  const k = base(day);
  return k === "weekly_off" ? "workday" : k;
};

/**
 * What an employee's balance reads besides the common rule: for a rotating-weekly-off employee Friday is a normal
 * day and the weeks with no day off earn days; for everyone else the base rule and 0 days, i.e. nothing changes.
 */
export function balanceRule(
  rotating: boolean,
  base: DayKindOf,
  e: { hireDate: string; asOf: string; leaves: BalanceLeave[]; attendance: { date: string; status: string }[] },
): { kindOf: DayKindOf; earnedOffDays: number } {
  if (!rotating) return { kindOf: base, earnedOffDays: 0 };
  return { kindOf: rotatingKindOf(base), earnedOffDays: rotatingOffCredit({ ...e, trackedFrom: ABSENCE_TRACKING_FROM }) };
}

/**
 * Days recorded absent without an approved leave, the way the balance reads them: only from the day absences are
 * tracked (before it, a missing record said nothing about being absent, and nothing was charged for it).
 */
export function trackedAbsentDays(rows: { status: string; date: string }[]): string[] {
  return rows.filter((r) => r.status === "absent" && r.date >= ABSENCE_TRACKING_FROM).map((r) => r.date);
}

/** One employee's leaves and tracked absences in the shape leave-balance.ts reads, from the database. */
export async function loadBalanceInputs(employeeId: string, year: number): Promise<{ leaves: BalanceLeave[]; absentDays: string[] }> {
  const [leaves, absences] = await Promise.all([
    prisma.leave.findMany({ where: { employeeId }, select: { type: true, status: true, from: true, to: true } }),
    prisma.dailyAttendance.findMany({
      where: { employeeId, status: "absent", date: { gte: new Date(`${year}-01-01T00:00:00.000Z`), lte: new Date(`${year}-12-31T00:00:00.000Z`) } },
      select: { status: true, date: true },
    }),
  ]);
  return {
    leaves: leaves.map((l) => ({ type: l.type, status: l.status, from: dayStr(l.from), to: dayStr(l.to) })),
    absentDays: trackedAbsentDays(absences.map((a) => ({ status: a.status, date: dayStr(a.date) }))),
  };
}
