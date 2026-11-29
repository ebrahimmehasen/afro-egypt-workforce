import { describe, expect, it } from "vitest";
import { earnedOffDays, annualLeaveBalance } from "@/lib/leave-balance";

// 2026-11-07 is a Saturday: weeks run Sat..Fri.
describe("earnedOffDays (rotating weekly off)", () => {
  it("a full week with no day off earns 1", () => {
    expect(earnedOffDays({ from: "2026-11-07", upTo: "2026-11-13", isOffDay: () => false })).toBe(1);
  });
  it("a week with a day off earns nothing", () => {
    expect(earnedOffDays({ from: "2026-11-07", upTo: "2026-11-13", isOffDay: (d) => d === "2026-11-10" })).toBe(0);
  });
  it("an incomplete week earns nothing yet", () => {
    expect(earnedOffDays({ from: "2026-11-07", upTo: "2026-11-12", isOffDay: () => false })).toBe(0);
  });
  it("counts only weeks starting on a Saturday inside the range", () => {
    expect(earnedOffDays({ from: "2026-11-09", upTo: "2026-11-27", isOffDay: () => false })).toBe(2);
    expect(earnedOffDays({ from: "2026-11-07", upTo: "2026-11-27", isOffDay: (d) => d === "2026-11-18" })).toBe(2);
  });
});

describe("earned days join the balance", () => {
  it("adds whole days even before the 6 months, taken one for one", () => {
    const b = annualLeaveBalance({ hireDate: "2026-10-01", leaves: [], asOf: "2026-11-20", earnedOffDays: 2 });
    expect(b.balanceDays).toBe(2);
    const used = annualLeaveBalance({ hireDate: "2026-10-01", leaves: [{ type: "annual", status: "approved", from: "2026-11-15", to: "2026-11-15" }], asOf: "2026-11-20", earnedOffDays: 2 });
    expect(used.balanceDays).toBe(1);
    expect(used.chargedToPayDays).toBe(0);
  });
  it("no earned days leaves today's numbers unchanged", () => {
    const a = annualLeaveBalance({ hireDate: "2025-01-01", leaves: [], asOf: "2026-11-20" });
    const b = annualLeaveBalance({ hireDate: "2025-01-01", leaves: [], asOf: "2026-11-20", earnedOffDays: 0 });
    expect(b).toEqual(a);
  });
});

import { rotatingOffCredit, checkAnnualLeaveRequest } from "@/lib/leave-balance";

describe("rotatingOffCredit", () => {
  const week = (start: number, n = 7) => Array.from({ length: n }, (_, i) => `2026-11-${String(start + i).padStart(2, "0")}`);
  const worked = (days: string[]) => days.map((date) => ({ date, status: "present" }));
  it("a worked Saturday-to-Friday week with no gap earns 1", () => {
    expect(rotatingOffCredit({ hireDate: "2025-01-01", asOf: "2026-11-13", leaves: [], attendance: worked(week(7)) })).toBe(1);
  });
  it("one day with no record in the week means he took his day off: nothing earned", () => {
    expect(rotatingOffCredit({ hireDate: "2025-01-01", asOf: "2026-11-13", leaves: [], attendance: worked(week(7, 6)) })).toBe(0);
  });
  it("an approved leave day counts as the day off", () => {
    const leaves = [{ type: "annual", status: "approved" as const, from: "2026-11-10", to: "2026-11-10" }];
    expect(rotatingOffCredit({ hireDate: "2025-01-01", asOf: "2026-11-13", leaves, attendance: worked(week(7)) })).toBe(0);
  });
  it("days before the tracking date or the hire date are never counted", () => {
    expect(rotatingOffCredit({ hireDate: "2026-11-09", asOf: "2026-11-13", leaves: [], attendance: worked(week(7)) })).toBe(0);
    expect(rotatingOffCredit({ hireDate: "2025-01-01", asOf: "2026-11-13", leaves: [], attendance: worked(week(7)), trackedFrom: "2026-11-08" })).toBe(0);
  });
  it("a request can be covered by earned days before the 6 months", () => {
    const r = checkAnnualLeaveRequest({ hireDate: "2026-10-01", leaves: [], from: "2026-11-25", to: "2026-11-25", now: new Date(2026, 10, 20, 9), earnedOffDays: 1 });
    expect(r.ok).toBe(true);
    expect(r.ok && r.fromBalance).toBe(1);
    const none = checkAnnualLeaveRequest({ hireDate: "2026-10-01", leaves: [], from: "2026-11-25", to: "2026-11-25", now: new Date(2026, 10, 20, 9) });
    expect(none.ok).toBe(false);
  });
});
