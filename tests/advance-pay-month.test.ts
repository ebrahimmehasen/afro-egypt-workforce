import { describe, expect, it } from "vitest";
import { advancePayState, deductionDayIn, openPayMonths, suggestedPayMonth } from "@/lib/advance-requests";

// The pay month runs from the 26th to the 25th. Advances asked for on 17 Dec and approved on the 29th were dated the 29th,
// so they silently went to January's pay instead of December's.
const START = 26;
const TODAY = "2026-12-29";
const periods = [
  { year: 2026, month: 11, status: "closed" },
  { year: 2026, month: 12, status: "calculated" },
];
const open = openPayMonths(periods, TODAY, START);

describe("the pay month an advance is taken from", () => {
  it("offers the month just ended while its pay is still open, and the coming ones", () => {
    expect(open).toEqual(["2026-12", "2027-01", "2027-02", "2027-03"]);
    const settled = [{ year: 2026, month: 12, status: "approved" }];
    expect(openPayMonths(settled, TODAY, START)).toEqual(["2027-01", "2027-02", "2027-03"]);
  });

  it("starts on the month it was asked for in, not the approval day's", () => {
    expect(suggestedPayMonth(open, "2026-12-17", START)).toBe("2026-12");
    expect(suggestedPayMonth(open, "2026-12-30", START)).toBe("2027-01");
    expect(suggestedPayMonth(open.slice(1), "2026-12-17", START)).toBe("2027-01"); // December already settled
  });

  it("dates the deduction inside the chosen month", () => {
    expect(deductionDayIn("2026-12", TODAY, START)).toBe("2026-12-25");
    expect(deductionDayIn("2027-01", TODAY, START)).toBe(TODAY);
    expect(deductionDayIn("2027-02", TODAY, START)).toBe("2027-01-26");
  });

  it("says where an approved advance stands", () => {
    expect(advancePayState("2026-12-25", periods, START)).toBe("in_payroll");
    expect(advancePayState("2026-12-29", periods, START)).toBe("waiting"); // January isn't calculated
    expect(advancePayState("2026-11-10", periods, START)).toBe("paid");
    expect(advancePayState(null, periods, START)).toBe("removed");
  });
});
