import { describe, expect, it } from "vitest";
import { kindOfFor, kindOf } from "@/lib/pay-context";
import { rotatingKindOf } from "@/lib/leave-days";
import { annualLeaveBalance, requestDays } from "@/lib/leave-balance";

const ctx = {
  weeklyOffDays: [5],
  holidays: [{ from: "2026-12-02", to: "2026-12-02" }],
  schedules: [
    { id: "sec", rotatingWeeklyOff: true },
    { id: "day", rotatingWeeklyOff: false },
  ],
} as never;

describe("holidays and the rotating-off (security) schedule", () => {
  it("a flagged employee's holiday is an ordinary workday for pay; Friday is unchanged", () => {
    expect(kindOfFor(ctx, { workScheduleId: "sec" }, "2026-12-02")).toBe("workday");
    expect(kindOfFor(ctx, { workScheduleId: "sec" }, "2026-12-04")).toBe("weekly_off");
  });
  it("everyone else, and an employee with no schedule, still gets the holiday", () => {
    expect(kindOfFor(ctx, { workScheduleId: "day" }, "2026-12-02")).toBe("holiday");
    expect(kindOfFor(ctx, { workScheduleId: null }, "2026-12-02")).toBe("holiday");
    expect(kindOfFor(ctx, { workScheduleId: undefined }, "2026-12-02")).toBe(kindOf(ctx, "2026-12-02"));
  });
  it("in the leave balance every day is a working day for them, so a holiday is charged", () => {
    const base = (d: string) => (d === "2026-12-02" ? "holiday" : "workday") as "holiday" | "workday";
    expect(requestDays("2026-12-01", "2026-12-03", base)).toBe(2);
    expect(requestDays("2026-12-01", "2026-12-03", rotatingKindOf(base))).toBe(3);
    const b = annualLeaveBalance({ hireDate: "2025-01-01", leaves: [{ type: "annual", status: "approved", from: "2026-12-01", to: "2026-12-03" }], asOf: "2026-12-10", kindOf: rotatingKindOf(base) });
    expect(b.usedDays).toBe(3);
  });
});
