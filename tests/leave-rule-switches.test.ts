import { describe, expect, it } from "vitest";
import { absenceDaysCharged, type PayTypeRules } from "@/lib/pay-engine";
import { FALLBACK_PAY_TYPES } from "@/lib/pay-defaults";
import { annualLeaveBalance, leaveCharges, type BalanceLeave } from "@/lib/leave-balance";

// Board rule (Dec 3): the two leave rules that were fixed in code are now switches on Settings, both ON by default so
// nothing changes until an admin turns one off. This checks each switch does what its label says, both ways.

const rules: PayTypeRules = { ...FALLBACK_PAY_TYPES.monthly, permittedAbsenceDays: 1, unpermittedAbsenceDays: 2, leaveNoticeHours: 48 };
const dayStart = new Date("2026-10-05T08:00:00.000Z");
const filedLate = new Date(dayStart.getTime() - 2 * 3_600_000); // two hours ahead: inside the notice window

const leave = (type: string, from: string, to: string): BalanceLeave => ({ type, status: "approved", from, to }) as BalanceLeave;
const hire = "2026-01-01";
const asOf = "2026-09-30";

describe("the sick-leave switch", () => {
  it("is on by default: a sick day filed late still costs the permitted days", () => {
    expect(absenceDaysCharged("leave", { type: "sick", createdAt: filedLate }, dayStart, rules)).toBe(1);
    expect(absenceDaysCharged("leave", { type: "sick", createdAt: filedLate }, dayStart, rules, { sickAlwaysPermitted: true })).toBe(1);
  });

  it("turned off: a sick day filed late falls back to the notice rule", () => {
    expect(absenceDaysCharged("leave", { type: "sick", createdAt: filedLate }, dayStart, rules, { sickAlwaysPermitted: false })).toBe(2);
  });

  it("turned off, a sick day filed in time is still the permitted days", () => {
    const inTime = new Date(dayStart.getTime() - 72 * 3_600_000);
    expect(absenceDaysCharged("leave", { type: "sick", createdAt: inTime }, dayStart, rules, { sickAlwaysPermitted: false })).toBe(1);
  });

  it("leaves every other leave type alone", () => {
    expect(absenceDaysCharged("leave", { type: "annual", createdAt: filedLate }, dayStart, rules, { sickAlwaysPermitted: true })).toBe(2);
    expect(absenceDaysCharged("leave", { type: "annual", createdAt: filedLate }, dayStart, rules, { sickAlwaysPermitted: false })).toBe(2);
  });
});

describe("the excused-absence switch", () => {
  it("is on by default: an excused day takes nothing from the balance", () => {
    const charges = leaveCharges({ hireDate: hire, leaves: [leave("excused_absence", "2026-09-14", "2026-09-14")], absentDays: [], year: 2026, upTo: asOf });
    expect(charges.get("2026-09-14")).toMatchObject({ coveredByBalance: false });
    const withSwitch = leaveCharges({ hireDate: hire, leaves: [leave("excused_absence", "2026-09-14", "2026-09-14")], absentDays: [], year: 2026, upTo: asOf, excusedNotFromBalance: true });
    expect(withSwitch.get("2026-09-14")).toMatchObject({ coveredByBalance: false });
  });

  it("turned off: an excused day is drawn from the balance like any leave", () => {
    const charges = leaveCharges({ hireDate: hire, leaves: [leave("excused_absence", "2026-09-14", "2026-09-14")], absentDays: [], year: 2026, upTo: asOf, excusedNotFromBalance: false });
    expect(charges.get("2026-09-14")).toMatchObject({ coveredByBalance: true });
  });

  it("turned off, the excused day comes off the balance the employee can still take", () => {
    const annualOnly = [leave("annual", "2026-09-07", "2026-09-08")];
    const withExcused = [...annualOnly, leave("excused_absence", "2026-09-14", "2026-09-14")];
    const on = annualLeaveBalance({ hireDate: hire, leaves: withExcused, asOf });
    const off = annualLeaveBalance({ hireDate: hire, leaves: withExcused, asOf, excusedNotFromBalance: false });
    const base = annualLeaveBalance({ hireDate: hire, leaves: annualOnly, asOf });
    expect(on.availableDays).toBe(base.availableDays);
    expect(off.availableDays).toBe(base.availableDays - 1);
  });

  it("turned off, an excused day still speaks for its day: an absence record on it is not charged twice", () => {
    const charges = leaveCharges({ hireDate: hire, leaves: [leave("excused_absence", "2026-09-14", "2026-09-14")], absentDays: ["2026-09-14"], year: 2026, upTo: asOf, excusedNotFromBalance: false });
    expect(charges.size).toBe(1);
  });
});
