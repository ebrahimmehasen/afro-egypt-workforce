import { describe, expect, it } from "vitest";
import { ar } from "@/lib/i18n/dictionaries/ar";
import { leaveTypeLabel } from "@/lib/i18n/labels";
import { absenceDaysCharged } from "@/lib/pay-engine";
import { FALLBACK_PAY_TYPES } from "@/lib/pay-defaults";
import { annualLeaveBalance, leaveCharges, type BalanceLeave } from "@/lib/leave-balance";
import { NEW_LEAVE_TYPES } from "@/lib/leave-types";

/**
 * «يوم بيوم» (day_by_day): filed from-date to-date like any leave, counted as a normal leave day, but it takes nothing from
 * the annual-leave balance and costs no pay (board, 10 Dec).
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

describe("day by day: no balance", () => {
  const annual = [leave("annual", "2026-09-07", "2026-09-08")];
  const withDayByDay = [...annual, leave("day_by_day", "2026-09-14", "2026-09-18")];

  it("leaves the annual balance exactly as it was", () => {
    for (const excusedNotFromBalance of [true, false]) {
      const a = annualLeaveBalance({ hireDate: hire, leaves: annual, asOf, excusedNotFromBalance });
      const b = annualLeaveBalance({ hireDate: hire, leaves: withDayByDay, asOf, excusedNotFromBalance });
      expect(b).toEqual(a);
    }
  });

  it("does not eat a unit, so a later annual leave is still covered", () => {
    const charges = leaveCharges({ hireDate: hire, leaves: [leave("day_by_day", "2026-09-01", "2026-09-10"), leave("annual", "2026-09-28", "2026-09-30")], absentDays: [], year: 2026, upTo: asOf });
    expect(charges.get("2026-09-28")).toMatchObject({ coveredByBalance: true });
    expect(charges.has("2026-09-02")).toBe(false);
  });
});

describe("day by day: no pay cost", () => {
  const monthly = { ...FALLBACK_PAY_TYPES.monthly };
  const dayStart = new Date("2026-09-21T08:00:00");
  const asked = (hoursBefore: number) => new Date(dayStart.getTime() - hoursBefore * 3_600_000);

  it("costs nothing however late it was recorded, where an annual leave recorded late costs the unpermitted days", () => {
    expect(absenceDaysCharged("leave", { type: "day_by_day", createdAt: asked(48) }, dayStart, monthly)).toBe(0);
    expect(absenceDaysCharged("leave", { type: "day_by_day", createdAt: asked(-24) }, dayStart, monthly)).toBe(0);
    expect(absenceDaysCharged("leave", { type: "annual", createdAt: asked(-24) }, dayStart, monthly)).toBe(monthly.unpermittedAbsenceDays);
  });
});
