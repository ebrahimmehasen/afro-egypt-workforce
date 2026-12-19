import { describe, expect, it } from "vitest";
import { kindOfFor, kindOf } from "@/lib/pay-context";
import { annualLeaveBalance, requestDays } from "@/lib/leave-balance";
import { balanceRule } from "@/lib/leave-days";

const ctx = {
  weeklyOffDays: [5],
  holidays: [{ from: "2026-12-02", to: "2026-12-02" }],
  schedules: [
    { id: "sec", rotatingWeeklyOff: true, ignoreHolidays: true },
    { id: "rot", rotatingWeeklyOff: true, ignoreHolidays: false },
    { id: "day", rotatingWeeklyOff: false, ignoreHolidays: false },
  ],
} as never;

const K = (rotating: boolean, ignoreHolidays: boolean) => balanceRule({ rotating, ignoreHolidays }, (d: string) => (d === "2026-12-02" ? "holiday" : d === "2026-12-04" ? "weekly_off" : "workday") as never, { hireDate: "2025-01-01", asOf: "2026-12-10", leaves: [], attendance: [] }).kindOf;

describe("holidays and the rotating-off (security) schedule", () => {
  it("with ignoreHolidays on, a holiday is an ordinary workday for pay; on the rotating day off Friday is one too", () => {
    expect(kindOfFor(ctx, { workScheduleId: "sec" }, "2026-12-02")).toBe("workday");
    expect(kindOfFor(ctx, { workScheduleId: "sec" }, "2026-12-04")).toBe("workday");
    expect(kindOfFor(ctx, { workScheduleId: "day" }, "2026-12-04")).toBe("weekly_off");
  });
  it("the rotating-off switch alone does not touch holidays", () => {
    expect(kindOfFor(ctx, { workScheduleId: "rot" }, "2026-12-02")).toBe("holiday");
  });
  it("everyone else, and an employee with no schedule, still gets the holiday", () => {
    expect(kindOfFor(ctx, { workScheduleId: "day" }, "2026-12-02")).toBe("holiday");
    expect(kindOfFor(ctx, { workScheduleId: null }, "2026-12-02")).toBe("holiday");
    expect(kindOfFor(ctx, { workScheduleId: undefined }, "2026-12-02")).toBe(kindOf(ctx, "2026-12-02"));
  });
  it("in the leave balance every day is a working day for them, so a holiday is charged", () => {
    const base = (d: string) => (d === "2026-12-02" ? "holiday" : "workday") as "holiday" | "workday";
    expect(requestDays("2026-12-01", "2026-12-03", base)).toBe(2);
    expect(requestDays("2026-12-01", "2026-12-03", K(true, true))).toBe(3);
    const b = annualLeaveBalance({ hireDate: "2025-01-01", leaves: [{ type: "annual", status: "approved", from: "2026-12-01", to: "2026-12-03" }], asOf: "2026-12-10", kindOf: K(true, true) });
    expect(b.usedDays).toBe(3);
  });
});

describe("the two leave switches are independent", () => {
  it("both off: nothing changes", () => {
    expect(K(false, false)("2026-12-02")).toBe("holiday");
    expect(K(false, false)("2026-12-04")).toBe("weekly_off");
  });
  it("holidays only: Friday stays off", () => {
    expect(K(false, true)("2026-12-02")).toBe("workday");
    expect(K(false, true)("2026-12-04")).toBe("weekly_off");
  });
  it("rotating only: holiday stays, Friday works", () => {
    expect(K(true, false)("2026-12-02")).toBe("holiday");
    expect(K(true, false)("2026-12-04")).toBe("workday");
  });
});

import { holidayCredit } from "@/lib/leave-balance";


describe("official-holiday credit for staff who work the holiday", () => {
  const holidays = new Set(["2026-01-07", "2026-04-25", "2026-04-26", "2026-10-06"]);
  const isHoliday = (d: string) => holidays.has(d);
  it("counts each holiday day from the later of 1 Jan / hire date up to asOf", () => {
    expect(holidayCredit({ hireDate: "2020-01-01", asOf: "2026-05-01", isHoliday })).toBe(3);
    expect(holidayCredit({ hireDate: "2026-04-26", asOf: "2026-12-31", isHoliday })).toBe(2);
    expect(holidayCredit({ hireDate: "2020-01-01", asOf: "2026-01-06", isHoliday })).toBe(0);
  });
  const base = (d: string) => (holidays.has(d) ? ("holiday" as const) : ("workday" as const));
  const e = { hireDate: "2020-01-01", asOf: "2026-05-01", leaves: [], attendance: [] };
  it("balanceRule: only when the switch is on AND the schedule ignores holidays", () => {
    expect(balanceRule({ rotating: false, ignoreHolidays: true, creditHolidays: true }, base, e).earnedOffDays).toBe(3);
    expect(balanceRule({ rotating: false, ignoreHolidays: true, creditHolidays: false }, base, e).earnedOffDays).toBe(0);
    expect(balanceRule({ rotating: false, ignoreHolidays: false, creditHolidays: true }, base, e).earnedOffDays).toBe(0);
  });
});
