import { describe, expect, it } from "vitest";
import { systemEntriesFor } from "@/lib/attendance-deductions";
import { FALLBACK_PAY_TYPES } from "@/lib/pay-defaults";
import type { PayTypeRules } from "@/lib/pay-engine";

// The reason on a late day used to show only what was left after the grace ("تأخير 3.45 دقيقة" with a grace of 5), which
// read as if a delay shorter than the grace had been charged.
const schedule = { start: "08:00", end: "16:30", overtimeStart: "17:00" };
const employee = { id: "E", shiftId: "s1", salaryType: "monthly" as const, basicSalary: 8000 };
const lateReason = (clockIn: string, graceMinutes: number) => {
  const rules: PayTypeRules = { ...FALLBACK_PAY_TYPES.monthly, id: "pt", hoursPerDay: 10, graceMinutes, lateMultiplier: 2.5 };
  const at = (time: string) => new Date(`2026-12-22T${time}`);
  const day = { employeeId: "E", date: "2026-12-22", status: "late", actualIn: at(clockIn), actualOut: at("16:42:06"), scheduledStart: at("08:00:00") };
  return systemEntriesFor(day, employee, rules, schedule, "workday", null).deductions.find((d) => d.type === "late")?.reason;
};

describe("the reason of a late day", () => {
  it("says how late they were and what counted after the grace", () => {
    expect(lateReason("08:08:27", 5)).toBe("تأخير 8.45 دقيقة، بعد السماح 3.45 دقيقة × 2.5 = 8.62 دقيقة خصم");
  });
  it("charges nothing within the grace", () => {
    expect(lateReason("08:05:00", 5)).toBeUndefined();
  });
  it("stays as it was for a pay type with no grace", () => {
    expect(lateReason("08:10:00", 0)).toBe("تأخير 10 دقيقة × 2.5 = 25 دقيقة خصم");
  });
});
