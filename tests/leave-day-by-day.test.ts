import { describe, expect, it } from "vitest";
import { ar } from "@/lib/i18n/dictionaries/ar";
import { leaveTypeLabel } from "@/lib/i18n/labels";
import { absenceDaysCharged, type PayTypeRules } from "@/lib/pay-engine";
import { FALLBACK_PAY_TYPES } from "@/lib/pay-defaults";
import { systemEntriesFor } from "@/lib/attendance-deductions";
import { annualLeaveBalance, leaveCharges, type BalanceLeave, type DayKindOf } from "@/lib/leave-balance";
import { NEW_LEAVE_TYPES } from "@/lib/leave-types";

/**
 * «يوم بيوم» (day_by_day): filed from-date to-date like any leave. It takes nothing from the annual-leave balance, and
 * it is charged the same way as a sick day or an excused absence: the pay type's permitted absence days (board, 10 Dec).
 */
const leave = (type: string, from: string, to: string): BalanceLeave => ({ type, status: "approved", from, to }) as BalanceLeave;
const hire = "2026-01-01";
const asOf = "2026-09-30";

describe("day by day: the leave type", () => {
  it("is offered for new requests and labelled «يوم بيوم»", () => {
    expect(NEW_LEAVE_TYPES).toContain("day_by_day");
    expect(leaveTypeLabel("day_by_day", ar)).toBe("يوم بيوم");
  });
});

describe("day by day: never from the balance", () => {
  const annual = [leave("annual", "2026-09-07", "2026-09-08")];
  const withDayByDay = [...annual, leave("day_by_day", "2026-09-14", "2026-09-18")];

  it("leaves the annual balance exactly as it was, whatever the excused-absence switch says; only the days charged to pay grow", () => {
    for (const excusedNotFromBalance of [true, false]) {
      const a = annualLeaveBalance({ hireDate: hire, leaves: annual, asOf, excusedNotFromBalance });
      const b = annualLeaveBalance({ hireDate: hire, leaves: withDayByDay, asOf, excusedNotFromBalance });
      expect({ ...b, chargedToPayDays: 0 }).toEqual({ ...a, chargedToPayDays: 0 });
      expect(b.chargedToPayDays).toBe(a.chargedToPayDays + 5);
    }
  });

  it("marks its days as not covered by the balance (so they are charged as pay), yet still speaks for them", () => {
    for (const excusedNotFromBalance of [true, false]) {
      const charges = leaveCharges({ hireDate: hire, leaves: [leave("day_by_day", "2026-09-14", "2026-09-14")], absentDays: ["2026-09-14"], year: 2026, upTo: asOf, excusedNotFromBalance });
      expect(charges.get("2026-09-14")).toMatchObject({ coveredByBalance: false });
    }
  });

  it("does not eat a unit, so a later annual leave is still covered", () => {
    const charges = leaveCharges({ hireDate: hire, leaves: [leave("day_by_day", "2026-09-01", "2026-09-10"), leave("annual", "2026-09-28", "2026-09-30")], absentDays: [], year: 2026, upTo: asOf });
    expect(charges.get("2026-09-28")).toMatchObject({ coveredByBalance: true });
  });
});

describe("day by day: charged like a sick day / excused absence", () => {
  const monthly: PayTypeRules = { ...FALLBACK_PAY_TYPES.monthly, id: "pt-monthly", hoursPerDay: 10 };
  const regular = { start: "08:00", end: "16:30", overtimeStart: "16:30" };
  const employee = { id: "e1", shiftId: "s1", salaryType: "monthly" as const, basicSalary: 6000 }; // 200 a day
  const THU = "2026-10-22";
  const dayStart = new Date(`${THU}T08:00:00`);
  const row = { employeeId: "e1", date: THU, status: "leave", actualIn: null, actualOut: null, scheduledStart: dayStart };
  const kindOf: DayKindOf = () => "workday";
  const recorded = (hoursBefore: number) => ({ createdAt: new Date(dayStart.getTime() - hoursBefore * 3_600_000) });

  it("costs the permitted days, with notice or recorded the same day; an annual leave recorded late costs the unpermitted days", () => {
    expect(absenceDaysCharged("leave", { type: "day_by_day", ...recorded(72) }, dayStart, monthly)).toBe(monthly.permittedAbsenceDays);
    expect(absenceDaysCharged("leave", { type: "day_by_day", ...recorded(-24) }, dayStart, monthly)).toBe(monthly.permittedAbsenceDays);
    expect(absenceDaysCharged("leave", { type: "annual", ...recorded(-24) }, dayStart, monthly)).toBe(monthly.unpermittedAbsenceDays);
    expect(absenceDaysCharged("leave", { type: "sick", ...recorded(-24) }, dayStart, monthly)).toBe(monthly.permittedAbsenceDays);
  });

  it("posts a one-day absence deduction on the day, the same amount as a sick day", () => {
    const charge = leaveCharges({ hireDate: hire, leaves: [leave("day_by_day", THU, THU)], absentDays: [], year: 2026, upTo: "2026-10-31", kindOf }).get(THU);
    const post = (type: string) => systemEntriesFor(row, employee, monthly, regular, "workday", { type, ...recorded(-24) }, type === "sick" ? undefined : charge);
    expect(post("day_by_day").deductions).toMatchObject([{ type: "absence", amount: 200 }]);
    expect(post("day_by_day").deductions[0].amount).toBe(post("sick").deductions[0].amount);
  });
});
