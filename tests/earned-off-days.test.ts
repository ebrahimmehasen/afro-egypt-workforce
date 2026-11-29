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
