import { describe, expect, it } from "vitest";
import { kindOfFor } from "@/lib/pay-context";
import { annualLeaveBalance, rotatingRestDays } from "@/lib/leave-balance";
import { balanceRule, trackedAbsentDays } from "@/lib/leave-days";
import { systemEntriesFor } from "@/lib/attendance-deductions";
import { FALLBACK_PAY_TYPES } from "@/lib/pay-defaults";

// Security: one day off a week, any day but not tied to Friday. Taken: nothing is charged. Not taken: the week adds a
// day to the leave balance (earned-off-days.test.ts), and a Friday worked is an ordinary working day, not extra pay.
// Weeks run Saturday to Friday. 2026-12-05 is a Saturday.
const worked = (days: string[]) => days.map((date) => ({ date, status: "present" }));
const week = ["2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];

describe("the rotating weekly day off", () => {
  it("the first day not worked in a week is that week's day off", () => {
    const att = [...worked(week.filter((d) => d !== "2026-12-06" && d !== "2026-12-11")), { date: "2026-12-06", status: "absent" }];
    // Sunday absent (row), Friday without any row: Sunday is the day off, Friday is not
    const rest = rotatingRestDays({ from: "2026-12-05", upTo: "2026-12-11", leaves: [], attendance: att });
    expect([...rest]).toEqual(["2026-12-06"]);
  });

  it("a Friday with no record is the day off when he worked every other day", () => {
    const rest = rotatingRestDays({ from: "2026-12-05", upTo: "2026-12-11", leaves: [], attendance: worked(week.slice(0, 6)) });
    expect([...rest]).toEqual(["2026-12-11"]);
  });

  it("a week worked through has no day off; a leave day or a holiday off is not the day off", () => {
    expect(rotatingRestDays({ from: "2026-12-05", upTo: "2026-12-11", leaves: [], attendance: worked(week) }).size).toBe(0);
    const leaves = [{ type: "annual", status: "approved" as const, from: "2026-12-06", to: "2026-12-06" }];
    const att = worked(week.filter((d) => d !== "2026-12-06" && d !== "2026-12-08"));
    const rest = rotatingRestDays({ from: "2026-12-05", upTo: "2026-12-11", leaves, attendance: att, isOtherDayOff: (d) => d === "2026-12-07" });
    expect([...rest]).toEqual(["2026-12-08"]);
  });

  it("one a week: two absences in a week leave one of them an absence", () => {
    const att = [...worked(["2026-12-05", "2026-12-07", "2026-12-08", "2026-12-10", "2026-12-11"]), { date: "2026-12-06", status: "absent" }, { date: "2026-12-09", status: "absent" }];
    const rest = rotatingRestDays({ from: "2026-12-05", upTo: "2026-12-11", leaves: [], attendance: att });
    expect([...rest]).toEqual(["2026-12-06"]);
    expect(trackedAbsentDays(att, rest)).toEqual(["2026-12-09"]);
  });

  it("the day off takes nothing from the balance; a second absence that week does", () => {
    const base = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() === 5 ? "weekly_off" : "workday") as "weekly_off" | "workday";
    const att = [...worked(["2026-12-05", "2026-12-07", "2026-12-08", "2026-12-10", "2026-12-11"]), { date: "2026-12-06", status: "absent" }, { date: "2026-12-09", status: "absent" }];
    const rule = balanceRule({ rotating: true, ignoreHolidays: false }, base, { hireDate: "2025-01-01", asOf: "2026-12-11", leaves: [], attendance: att });
    expect(rule.kindOf("2026-12-06")).toBe("weekly_off");
    expect(rule.kindOf("2026-12-11")).toBe("workday");
    const b = annualLeaveBalance({ hireDate: "2025-01-01", leaves: [], absentDays: trackedAbsentDays(att, rule.restDays), asOf: "2026-12-11", kindOf: rule.kindOf });
    expect(b.usedDays).toBe(1);
  });
});

describe("pay on the rotating weekly day off", () => {
  const ctx = { weeklyOffDays: [5], holidays: [], schedules: [{ id: "sec", rotatingWeeklyOff: true, ignoreHolidays: false }] } as never;
  const rules = FALLBACK_PAY_TYPES.monthly;
  const employee = { id: "g", basicSalary: 6000, overtimeEligible: true } as never;
  const schedule = { start: "08:00", end: "16:30", overtimeStart: "16:30" } as never;

  it("a Friday worked is an ordinary working day: no Friday pay", () => {
    expect(kindOfFor(ctx, { workScheduleId: "sec" }, "2026-12-11")).toBe("workday");
    const day = {
      employeeId: "g",
      date: "2026-12-11",
      status: "present",
      actualIn: new Date("2026-12-11T08:00:00"),
      actualOut: new Date("2026-12-11T16:30:00"),
      scheduledStart: new Date("2026-12-11T08:00:00"),
    };
    const { additions } = systemEntriesFor(day as never, employee, rules, schedule, "workday", null);
    expect(additions).toEqual([]);
  });

  it("the day off is not charged as an absence", () => {
    const day = { employeeId: "g", date: "2026-12-06", status: "absent", actualIn: null, actualOut: null, scheduledStart: new Date("2026-12-06T08:00:00") };
    expect(systemEntriesFor(day as never, employee, rules, schedule, "weekly_off", null).deductions).toEqual([]);
    expect(systemEntriesFor(day as never, employee, rules, schedule, "workday", null).deductions.map((d) => d.type)).toEqual(["absence"]);
  });
});
