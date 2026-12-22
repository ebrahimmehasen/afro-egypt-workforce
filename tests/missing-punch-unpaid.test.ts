import { describe, expect, it } from "vitest";
import { type PayTypeRules } from "@/lib/pay-engine";
import { FALLBACK_PAY_TYPES } from "@/lib/pay-defaults";
import { MISSING_PUNCH_UNPAID_FROM, isUnpaidMissingPunch, systemEntriesFor } from "@/lib/attendance-deductions";

/** A check-in with no check-out (owner, 22 Dec 2026): a day off without pay, not from the leave balance. */
const monthly: PayTypeRules = { ...FALLBACK_PAY_TYPES.monthly, id: "pt-monthly", hoursPerDay: null };
const regular = { start: "08:00", end: "16:30", overtimeStart: "16:30" };
const employee = { id: "e1", shiftId: "s1", salaryType: "monthly" as const, basicSalary: 6000 }; // 200 a day
const DAY = "2026-12-23";
const at = (date: string, time: string) => new Date(`${date}T${time}`);
const row = (date = DAY) => ({
  employeeId: "e1",
  date,
  status: "missing_punch",
  actualIn: at(date, "08:20:00"),
  actualOut: null,
  scheduledStart: at(date, "08:00:00"),
  scheduledEnd: at(date, "16:30:00"),
});

describe("a missing punch", () => {
  it("counts from 22 Dec 2026 on, only once the shift and its grace are over", () => {
    expect(MISSING_PUNCH_UNPAID_FROM).toBe("2026-12-22");
    expect(isUnpaidMissingPunch(row(), at("2026-12-24", "00:10:00"))).toBe(true);
    expect(isUnpaidMissingPunch(row(), at(DAY, "18:00:00"))).toBe(false); // may still be on overtime
    expect(isUnpaidMissingPunch(row("2026-12-21"), at("2026-12-24", "00:10:00"))).toBe(false); // before the rule
    expect(isUnpaidMissingPunch({ ...row(), actualOut: at(DAY, "16:30:00"), status: "present" }, at("2026-12-24", "00:10:00"))).toBe(false);
  });

  it("takes one day's pay as an unpaid day, and nothing else that day (no lateness on top)", () => {
    const { deductions, additions } = systemEntriesFor(row(), employee, monthly, regular, "workday", null, undefined, undefined, undefined, { unpaidMissingPunch: true });
    expect(deductions).toEqual([expect.objectContaining({ type: "absence", amount: 200, systemKey: `e1|${DAY}|absence` })]);
    expect(deductions[0].reason).toContain("بصمة ناقصة");
    expect(additions).toEqual([]);
  });

  it("is not charged on a leave, a mission or a day off, nor when the rule does not apply", () => {
    const post = (kind: "workday" | "weekly_off", leave: Parameters<typeof systemEntriesFor>[5], mission?: { start: Date; end: Date | null }, unpaid = true) =>
      systemEntriesFor(row(), employee, monthly, regular, kind, leave, undefined, undefined, mission, { unpaidMissingPunch: unpaid }).deductions.filter((d) => d.type === "absence");
    expect(post("workday", { type: "permission", createdAt: at(DAY, "07:00:00") })).toEqual([]);
    expect(post("workday", null, { start: at(DAY, "08:00:00"), end: at(DAY, "16:30:00") })).toEqual([]);
    expect(post("weekly_off", null)).toEqual([]);
    expect(post("workday", null, undefined, false)).toEqual([]);
  });
});
