import { describe, expect, it } from "vitest";
import { annualLeaveBalance, leaveCharges, type BalanceLeave } from "@/lib/leave-balance";

// Board rule (Dec 2): an excused absence is a day of absence that costs pay, NOT a day taken from the annual
// balance. It must not eat the balance, and it must still stop the same day being charged to the balance twice.

const leave = (type: string, from: string, to: string, status: BalanceLeave["status"] = "approved"): BalanceLeave =>
  ({ type, status, from, to }) as BalanceLeave;

const hire = "2026-01-01"; // eligible from 2026-07-01, 1.75 days a month from then
const asOf = "2026-09-30";

describe("excused absence is not taken from the annual balance", () => {
  it("leaves the balance untouched", () => {
    const annualOnly = [leave("annual", "2026-09-07", "2026-09-08")];
    const withExcused = [...annualOnly, leave("excused_absence", "2026-09-14", "2026-09-15")];
    const a = annualLeaveBalance({ hireDate: hire, leaves: annualOnly, asOf });
    const b = annualLeaveBalance({ hireDate: hire, leaves: withExcused, asOf });
    expect(b.availableDays).toBe(a.availableDays);
    expect(b.usedDays ?? b.usedUnits).toEqual(a.usedDays ?? a.usedUnits);
  });

  it("marks the excused day as not covered by the balance, so it is paid, not deducted from entitlement", () => {
    const charges = leaveCharges({
      hireDate: hire,
      leaves: [leave("excused_absence", "2026-09-14", "2026-09-14")],
      absentDays: [],
      year: 2026,
      upTo: asOf,
    });
    expect(charges.get("2026-09-14")).toMatchObject({ coveredByBalance: false });
  });

  it("still speaks for its day, so an absence record on the same day is not charged to the balance", () => {
    const charges = leaveCharges({
      hireDate: hire,
      leaves: [leave("excused_absence", "2026-09-14", "2026-09-14")],
      absentDays: ["2026-09-14"],
      year: 2026,
      upTo: asOf,
    });
    expect(charges.get("2026-09-14")).toMatchObject({ coveredByBalance: false });
  });

  it("does not eat a unit, so a later annual leave is still covered", () => {
    const charges = leaveCharges({
      hireDate: hire,
      leaves: [
        leave("excused_absence", "2026-09-01", "2026-09-03"),
        leave("annual", "2026-09-28", "2026-09-30"),
      ],
      absentDays: [],
      year: 2026,
      upTo: asOf,
    });
    expect(charges.get("2026-09-28")).toMatchObject({ coveredByBalance: true });
  });
});
