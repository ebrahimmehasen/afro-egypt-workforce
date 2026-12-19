import { prisma } from "@/lib/prisma";
import { dayKind, parseWeeklyOffDays } from "@/lib/pay-engine";
import { FALLBACK_WEEKLY_OFF_DAYS } from "@/lib/pay-defaults";
import { ABSENCE_TRACKING_FROM } from "@/lib/attendance-engine";
import { dayStr } from "@/lib/serialize";
import { parseNationalId } from "@/lib/national-id";
import {
  DEFAULT_ANNUAL_DAYS_PER_YEAR,
  DEFAULT_CASUAL_DAYS_PER_YEAR,
  DEFAULT_FIRST_YEAR_LEAVE_DAYS,
  DEFAULT_SENIOR_LEAVE_DAYS,
  ELIGIBILITY_MONTHS,
  NOTICE_HOURS,
  annualAccrualUnitsFor,
  holidayCredit,
  rotatingOffCredit,
  rotatingRestDays,
  type AccrualRule,
  type BalanceLeave,
  type DayKindOf,
} from "@/lib/leave-balance";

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

/** The employees whose work schedule has each switch on: rotating weekly day off, and ignore official holidays. */
export async function loadScheduleSwitches(): Promise<{ rotating: Set<string>; ignoreHolidays: Set<string>; creditHolidays: boolean }> {
  const payroll = await prisma.payrollSettings.findUnique({ where: { id: "singleton" } });
  const rows = await prisma.employee.findMany({
    where: { deletedAt: null, workSchedule: { is: { OR: [{ rotatingWeeklyOff: true }, { ignoreHolidays: true }] } } },
    select: { id: true, workSchedule: { select: { rotatingWeeklyOff: true, ignoreHolidays: true } } },
  });
  return {
    rotating: new Set(rows.filter((r) => r.workSchedule?.rotatingWeeklyOff).map((r) => r.id)),
    ignoreHolidays: new Set(rows.filter((r) => r.workSchedule?.ignoreHolidays).map((r) => r.id)),
    creditHolidays: payroll?.creditWorkedHolidays ?? false,
  };
}

/** The leave-accrual rules (Labour Law 14 of 2025: 15 days in the first year, then 21, or 30 past 50 / 10 years;
 * 7 casual), edited on Settings. Defaults are the constants in leave-balance.ts. */
export interface LeaveAccrualSettings {
  annualDaysPerYear: number;
  eligibilityMonths: number;
  annualNoticeHours: number;
  casualDaysPerYear: number;
  casualCapEnabled: boolean;
  /** Switch (default ON): an excused absence takes no unit from the balance. */
  excusedNotFromBalance: boolean;
  /** The whole year's entitlement in quarter-day units, derived from annualDaysPerYear (exact — see annualAccrualUnitsFor).
   * accruedUnits() spends this cumulatively month by month, so December always lands on exactly this total. */
  annualUnits: number;
  /** The first year's and the 50-years-old / 10-years-of-service entitlement, in quarter-days. */
  firstYearUnits: number;
  seniorUnits: number;
}

/** Reads the leave-accrual settings (Settings → leave accrual), falling back to today's hardcoded values when no row exists yet. */
export async function loadLeaveAccrualSettings(): Promise<LeaveAccrualSettings> {
  const payroll = await prisma.payrollSettings.findUnique({ where: { id: "singleton" } });
  const annualDaysPerYear = payroll?.annualDaysPerYear ?? DEFAULT_ANNUAL_DAYS_PER_YEAR;
  return {
    annualDaysPerYear,
    eligibilityMonths: payroll?.eligibilityMonths ?? ELIGIBILITY_MONTHS,
    annualNoticeHours: payroll?.annualNoticeHours ?? NOTICE_HOURS,
    casualDaysPerYear: payroll?.casualDaysPerYear ?? DEFAULT_CASUAL_DAYS_PER_YEAR,
    casualCapEnabled: payroll?.casualCapEnabled ?? true,
    excusedNotFromBalance: payroll?.excusedNotFromBalance ?? true,
    annualUnits: annualAccrualUnitsFor(annualDaysPerYear),
    firstYearUnits: annualAccrualUnitsFor(payroll?.firstYearLeaveDays ?? DEFAULT_FIRST_YEAR_LEAVE_DAYS),
    seniorUnits: annualAccrualUnitsFor(payroll?.seniorLeaveDays ?? DEFAULT_SENIOR_LEAVE_DAYS),
  };
}

/** One employee's entitlement: the settings, and their birth date (read off the national ID) for the age rule. */
export function accrualRuleFor(
  accrual: Pick<LeaveAccrualSettings, "annualUnits" | "eligibilityMonths" | "firstYearUnits" | "seniorUnits">,
  nationalId: string | null | undefined,
): AccrualRule {
  const id = parseNationalId(nationalId ?? "");
  return {
    annualUnits: accrual.annualUnits,
    eligibilityMonths: accrual.eligibilityMonths,
    firstYearUnits: accrual.firstYearUnits,
    seniorUnits: accrual.seniorUnits,
    birthDate: id.ok ? id.info.birthDate : null,
  };
}

/**
 * What an employee's balance reads besides the common rule, from the two schedule switches. Rotating weekly off: the
 * weekly off is not a fixed day (Friday counts as a working day) and weeks with no day off earn days. Ignore
 * holidays: the common holidays are ordinary working days. Both off (everyone today): the base rule and 0 days.
 */
export function balanceRule(
  sw: { rotating: boolean; ignoreHolidays: boolean; /** Settings switch (default off): a holiday worked adds a day to the balance */ creditHolidays?: boolean },
  base: DayKindOf,
  e: { hireDate: string; asOf: string; leaves: BalanceLeave[]; attendance: { date: string; status: string }[] },
): { kindOf: DayKindOf; earnedOffDays: number; restDays: Set<string> } {
  if (!sw.rotating && !sw.ignoreHolidays) return { kindOf: base, earnedOffDays: 0, restDays: new Set() };
  // rotating: the day he took off that week is his weekly day off (not an absence); Friday is a working day
  const restDays: Set<string> = sw.rotating ? restDaysFor(e, (d) => !sw.ignoreHolidays && base(d) === "holiday") : new Set();
  const kindOf: DayKindOf = (day) => {
    const k = base(day);
    if (k === "holiday" && !sw.ignoreHolidays) return k;
    if (restDays.has(day)) return "weekly_off";
    if (k === "weekly_off" && sw.rotating) return "workday";
    if (k === "holiday" && sw.ignoreHolidays) return "workday";
    return k;
  };
  const rotatingDays = sw.rotating ? rotatingOffCredit({ ...e, trackedFrom: ABSENCE_TRACKING_FROM }) : 0;
  const holidayDays =
    sw.ignoreHolidays && sw.creditHolidays
      ? holidayCredit({ hireDate: e.hireDate, asOf: e.asOf, isHoliday: (d) => base(d) === "holiday" })
      : 0;
  return { kindOf, earnedOffDays: rotatingDays + holidayDays, restDays };
}

/** A rotating-weekly-off employee's weekly days off (one a week) since absences are tracked, up to `asOf`. */
export function restDaysFor(
  e: { hireDate: string; asOf: string; leaves: BalanceLeave[]; attendance: { date: string; status: string }[] },
  /** an official holiday he gets off is the holiday, not his weekly day off */
  isHolidayOff?: (day: string) => boolean,
): Set<string> {
  const from = e.hireDate > ABSENCE_TRACKING_FROM ? e.hireDate : ABSENCE_TRACKING_FROM;
  return rotatingRestDays({ from, upTo: e.asOf, leaves: e.leaves, attendance: e.attendance, isOtherDayOff: isHolidayOff });
}

/**
 * Days recorded absent without an approved leave, the way the balance reads them: only from the day absences are
 * tracked (before it, a missing record said nothing about being absent, and nothing was charged for it).
 */
export function trackedAbsentDays(rows: { status: string; date: string }[], restDays?: Set<string>): string[] {
  // a rotating-weekly-off employee's day off for the week is not an absence
  return rows.filter((r) => r.status === "absent" && r.date >= ABSENCE_TRACKING_FROM && !restDays?.has(r.date)).map((r) => r.date);
}

/** One employee's leaves and tracked absences in the shape leave-balance.ts reads, from the database (without the leave being edited). */
export async function loadBalanceInputs(employeeId: string, year: number, excludeLeaveId?: string): Promise<{ leaves: BalanceLeave[]; absentDays: string[] }> {
  const [leaves, absences] = await Promise.all([
    prisma.leave.findMany({ where: { employeeId, ...(excludeLeaveId ? { id: { not: excludeLeaveId } } : {}) }, select: { type: true, status: true, from: true, to: true } }),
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
