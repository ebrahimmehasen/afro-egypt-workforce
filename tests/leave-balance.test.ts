import { describe, expect, it } from "vitest";
import {
  DEFAULT_ANNUAL_DAYS_PER_YEAR,
  DEFAULT_CASUAL_DAYS_PER_YEAR,
  MONTHLY_ACCRUAL_UNITS,
  UNITS_PER_DAY,
  accruedUnits,
  annualAccrualUnitsFor,
  annualLeaveBalance,
  chargedLeaveDays,
  checkAnnualLeaveRequest,
  checkCasualLeaveCap,
  eligibilityDate,
  firstAccrualDay,
  leaveCharges,
  requestDays,
  type BalanceLeave,
  type DayKindOf,
} from "@/lib/leave-balance";

const annual = (from: string, to: string, status: BalanceLeave["status"] = "approved"): BalanceLeave => ({
  type: "annual", status, from, to,
});
const balanceOf = (hireDate: string, leaves: BalanceLeave[], asOf: string, extra: { absentDays?: string[]; kindOf?: DayKindOf } = {}) =>
  annualLeaveBalance({ hireDate, leaves, asOf, ...extra });

// Friday is the weekly day off; 21 Oct 2026 (a Wednesday) is a public holiday.
const FRIDAY = 5;
const HOLIDAY = "2026-10-21";
const kindOf: DayKindOf = (day) =>
  day === HOLIDAY ? "holiday" : new Date(`${day}T00:00:00Z`).getUTCDay() === FRIDAY ? "weekly_off" : "workday";

describe("when entitlement starts", () => {
  it("is zero for an employee who hasn't completed 6 months", () => {
    const hire = "2026-03-10"; // completes 6 months on 2026-09-10
    expect(balanceOf(hire, [], "2026-08-15")).toMatchObject({ eligible: false, accruedUnits: 0, availableDays: 0 });
    expect(balanceOf(hire, [], "2026-09-09").eligible).toBe(false);
  });

  it("the day the 6 months are completed they are eligible, but nothing has accrued until the next 1st", () => {
    const hire = "2026-01-15";
    expect(eligibilityDate(hire)).toBe("2026-07-15");
    expect(firstAccrualDay(hire)).toBe("2026-08-01");
    expect(balanceOf(hire, [], "2026-07-15")).toMatchObject({ eligible: true, accruedUnits: 0, availableDays: 0 });
    expect(balanceOf(hire, [], "2026-07-31").accruedUnits).toBe(0);
  });

  it("completing the 6 months exactly on a 1st accrues that very day", () => {
    expect(firstAccrualDay("2026-01-01")).toBe("2026-07-01");
    expect(balanceOf("2026-01-01", [], "2026-07-01")).toMatchObject({ accruedUnits: 7, accruedDays: 1.75, availableDays: 1 });
  });

  it("clamps to the end of a short month, and rolls into January when the 6 months end in December", () => {
    expect(eligibilityDate("2025-08-31")).toBe("2026-02-28");
    expect(firstAccrualDay("2025-08-31")).toBe("2026-03-01");
    expect(firstAccrualDay("2026-06-20")).toBe("2027-01-01");
  });
});

describe("the monthly balance", () => {
  const hire = "2026-01-15"; // first accrual 2026-08-01

  it("first accrual month: 1.75 days, 1 available", () => {
    expect(balanceOf(hire, [], "2026-08-01")).toMatchObject({ accruedDays: 1.75, balanceDays: 1.75, availableDays: 1 });
  });

  it("two months without taking any: 3.5 days, 3 available", () => {
    expect(balanceOf(hire, [], "2026-09-10")).toMatchObject({ accruedDays: 3.5, balanceDays: 3.5, availableDays: 3 });
  });

  it("two months after taking one day: 2.5 days, 2 available", () => {
    const leaves = [annual("2026-08-20", "2026-08-20")];
    expect(balanceOf(hire, leaves, "2026-08-25")).toMatchObject({ balanceDays: 0.75, availableDays: 0 });
    expect(balanceOf(hire, leaves, "2026-09-10")).toMatchObject({ accruedDays: 3.5, usedDays: 1, balanceDays: 2.5, availableDays: 2 });
  });

  it("the unspent fraction stays in the balance and joins the next month's accrual", () => {
    const leaves = [annual("2026-08-20", "2026-08-20")];
    expect(balanceOf(hire, leaves, "2026-08-25").balanceUnits).toBe(3); // 0.75 day
    expect(balanceOf(hire, leaves, "2026-09-01").balanceUnits).toBe(10); // + 1.75 = 2.5
  });

  it("twelve consecutive months of accrual, none taken, come to exactly 21 days (84 units) with no fraction error", () => {
    const b = balanceOf("2024-01-01", [], "2026-12-31");
    expect(b.accruedUnits).toBe(12 * MONTHLY_ACCRUAL_UNITS);
    expect(b.accruedUnits).toBe(84);
    expect(b.accruedDays).toBe(21);
    expect(b.availableDays).toBe(21);
    for (let m = 1; m <= 12; m++) {
      const units = accruedUnits("2024-01-01", `2026-${String(m).padStart(2, "0")}-15`);
      expect(units).toBe(m * 7);
      expect(Number.isInteger(units)).toBe(true);
    }
  });

  it("an employee who becomes eligible mid-year accrues only from their first accrual month", () => {
    expect(accruedUnits("2026-03-10", "2026-12-15")).toBe(3 * 7);
    expect(accruedUnits("2026-03-10", "2026-09-30")).toBe(0);
  });

  it("resets on 1 January: last year's leaves and unspent days don't carry over", () => {
    const leaves = [annual("2026-03-02", "2026-03-06")];
    expect(balanceOf("2024-01-01", leaves, "2026-12-31")).toMatchObject({ accruedUnits: 84, usedDays: 5, balanceDays: 16 });
    expect(balanceOf("2024-01-01", leaves, "2027-01-01")).toMatchObject({ year: 2027, accruedUnits: 7, usedUnits: 0, balanceDays: 1.75 });
    // someone past the 6 months carries on accruing from January
    expect(accruedUnits("2026-03-10", "2027-03-20")).toBe(21);
  });
});

describe("which days a leave counts", () => {
  it("Thursday to Saturday is 3 days: the Friday between them counts", () => {
    // Thu 22 Oct, Fri 23 Oct, Sat 24 Oct
    expect(chargedLeaveDays("2026-10-22", "2026-10-24", kindOf).map((d) => d.day)).toEqual(["2026-10-22", "2026-10-23", "2026-10-24"]);
    expect(requestDays("2026-10-22", "2026-10-24", kindOf)).toBe(3);
  });

  it("a Friday at the edge of the leave is not counted", () => {
    expect(requestDays("2026-10-22", "2026-10-23", kindOf)).toBe(1); // Thu, Fri
    expect(requestDays("2026-10-23", "2026-10-24", kindOf)).toBe(1); // Fri, Sat
  });

  it("a public holiday is never counted, even between leave days", () => {
    expect(requestDays("2026-10-20", "2026-10-22", kindOf)).toBe(2); // Tue, (Wed holiday), Thu
    // Tue 20 .. Sat 24: Tue, Thu, Fri (between Thu and Sat), Sat — not the Wednesday holiday
    expect(requestDays("2026-10-20", "2026-10-24", kindOf)).toBe(4);
  });

  it("a period that is nothing but a Friday or a holiday has no day to count", () => {
    expect(requestDays("2026-10-23", "2026-10-23", kindOf)).toBe(0);
    expect(requestDays("2026-10-21", "2026-10-21", kindOf)).toBe(0);
  });
});

describe("any absence takes from the balance first, then from pay", () => {
  const hire = "2024-01-01"; // 10 months by October = 17.5 days

  it("an absent day without leave is covered by the balance while a whole day is left", () => {
    const charges = leaveCharges({ hireDate: hire, leaves: [], absentDays: ["2026-10-05"], year: 2026, upTo: "2026-10-31", kindOf });
    expect(charges.get("2026-10-05")).toEqual({ coveredByBalance: true, sandwiched: false });
  });

  it("days are taken oldest first; once the balance is used up the rest fall to pay", () => {
    // hired 2026-01-01 -> first accrual 2026-07-01: by 2 July only 1.75 days exist
    const charges = leaveCharges({
      hireDate: "2026-01-01",
      leaves: [],
      absentDays: ["2026-07-02", "2026-07-06"],
      year: 2026,
      upTo: "2026-07-31",
      kindOf,
    });
    expect(charges.get("2026-07-02")!.coveredByBalance).toBe(true); // 1.75 -> 0.75 left
    expect(charges.get("2026-07-06")!.coveredByBalance).toBe(false); // 0.75 is not a whole day -> pay
    // next month's accrual (0.75 + 1.75 = 2.5) covers again
    const later = leaveCharges({ hireDate: "2026-01-01", leaves: [], absentDays: ["2026-07-02", "2026-07-06", "2026-08-03"], year: 2026, upTo: "2026-08-31", kindOf });
    expect(later.get("2026-08-03")!.coveredByBalance).toBe(true);
  });

  it("sick, casual, unpaid and annual leave all take from the same balance; a mission and an excused absence don't", () => {
    for (const type of ["sick", "casual", "unpaid", "annual"]) {
      const charges = leaveCharges({ hireDate: hire, leaves: [{ type, status: "approved", from: "2026-10-05", to: "2026-10-05" }], absentDays: [], year: 2026, upTo: "2026-10-31", kindOf });
      expect(charges.get("2026-10-05")?.coveredByBalance).toBe(true);
    }
    // board rule (Dec 2): an excused absence is paid, not taken from the annual balance
    const excused = leaveCharges({ hireDate: hire, leaves: [{ type: "excused_absence", status: "approved", from: "2026-10-05", to: "2026-10-05" }], absentDays: [], year: 2026, upTo: "2026-10-31", kindOf });
    expect(excused.get("2026-10-05")?.coveredByBalance).toBe(false);
    const mission = leaveCharges({ hireDate: hire, leaves: [{ type: "mission", status: "approved", from: "2026-10-05", to: "2026-10-05" }], absentDays: [], year: 2026, upTo: "2026-10-31", kindOf });
    expect(mission.size).toBe(0);
  });

  it("the Friday inside a Thursday-to-Saturday leave is charged too, and marked as such", () => {
    const charges = leaveCharges({ hireDate: hire, leaves: [annual("2026-10-22", "2026-10-24")], absentDays: [], year: 2026, upTo: "2026-10-31", kindOf });
    expect(charges.get("2026-10-23")).toEqual({ coveredByBalance: true, sandwiched: true });
    expect(charges.size).toBe(3);
  });

  it("with no balance at all, a Thursday-to-Saturday leave is 3 days charged to pay", () => {
    // not yet 6 months: nothing accrued
    const charges = leaveCharges({ hireDate: "2026-06-01", leaves: [annual("2026-10-22", "2026-10-24")], absentDays: [], year: 2026, upTo: "2026-10-31", kindOf });
    expect([...charges.values()].every((c) => !c.coveredByBalance)).toBe(true);
    expect(charges.size).toBe(3);
  });

  it("an \"absent\" record on a Friday or a holiday takes nothing from the balance", () => {
    const charges = leaveCharges({ hireDate: hire, leaves: [], absentDays: ["2026-10-23", HOLIDAY], year: 2026, upTo: "2026-10-31", kindOf });
    expect(charges.size).toBe(0);
  });

  it("pending and rejected leaves don't settle anything; only approved ones and recorded absences do", () => {
    const charges = leaveCharges({
      hireDate: hire,
      leaves: [annual("2026-10-05", "2026-10-05", "pending"), annual("2026-10-06", "2026-10-06", "rejected")],
      absentDays: [],
      year: 2026,
      upTo: "2026-10-31",
      kindOf,
    });
    expect(charges.size).toBe(0);
  });

  it("the balance shows days charged to pay", () => {
    const b = balanceOf("2026-01-01", [], "2026-07-31", { absentDays: ["2026-07-02", "2026-07-06"], kindOf });
    expect(b).toMatchObject({ usedDays: 1, chargedToPayDays: 1, availableDays: 0 });
  });
});

describe("what is held against the balance", () => {
  const hire = "2024-01-01";

  it("pending leaves ahead are deducted; rejected ones are not", () => {
    const leaves = [annual("2026-11-02", "2026-11-03", "pending"), annual("2026-11-04", "2026-11-08", "rejected")];
    const b = balanceOf(hire, leaves, "2026-10-13", { kindOf });
    expect(b.accruedDays).toBe(17.5);
    expect(b.usedDays).toBe(2);
    expect(b.availableDays).toBe(15);
  });

  it("a recorded absence uses the balance like a leave does", () => {
    const b = balanceOf(hire, [], "2026-10-13", { absentDays: ["2026-10-05", "2026-10-06"], kindOf });
    expect(b.usedDays).toBe(2);
    expect(b.balanceDays).toBe(15.5);
  });
});

describe("filing an annual leave", () => {
  // 2026-10-13 12:00 local time; hired 2024-01-01 -> 17.5 days accrued, 17 available
  const now = new Date(2026, 9, 13, 12, 0, 0);
  const hire = "2024-01-01";
  const check = (over: Partial<Parameters<typeof checkAnnualLeaveRequest>[0]> = {}) =>
    checkAnnualLeaveRequest({ hireDate: hire, leaves: [], from: "2026-10-20", to: "2026-10-20", now, kindOf, ...over });

  it("accepts one whole day within the balance", () => {
    expect(check()).toMatchObject({ ok: true, days: 1, fromBalance: 1, fromPay: 0 });
  });

  it("rejects a half day (only whole days can be taken)", () => {
    expect(check({ days: 0.5 })).toMatchObject({ ok: false, reason: "invalid_days" });
    expect(check({ days: 1.5 })).toMatchObject({ ok: false, reason: "invalid_days" });
    expect(check({ from: "2026-10-22", to: "2026-10-20" })).toMatchObject({ ok: false, reason: "invalid_days" });
  });

  it("accepts more than the balance: what it covers comes from it, the rest is charged to pay", () => {
    // Sun 18 Oct .. Sat 14 Nov = 28 calendar days; its 4 Fridays all sit between leave days so they count,
    // the 21 Oct holiday doesn't -> 27 days, of which the balance covers 17
    expect(check({ from: "2026-10-18", to: "2026-11-14" })).toMatchObject({ ok: true, days: 27, fromBalance: 17, fromPay: 10 });
  });

  it("counts requests already on file, so the split moves as the balance is reserved", () => {
    // Sun 1 .. Thu 12 Nov is 12 days held (Fri 6 Nov sits between leave days) -> 17.5 - 12 = 5.5, 5 available
    const leaves = [annual("2026-11-01", "2026-11-12", "pending")];
    // Sun 25 .. Sat 31 Oct is 7 days (Fri 30 between): 5 from the balance, 2 charged to pay
    expect(check({ leaves, from: "2026-10-25", to: "2026-10-31" })).toMatchObject({ ok: true, days: 7, fromBalance: 5, fromPay: 2 });
  });

  it("needs 48 hours' notice: 36 hours before is refused, 60 hours before is fine, exactly 48 is enough", () => {
    expect(check({ from: "2026-10-15", to: "2026-10-15" })).toMatchObject({ ok: false, reason: "notice" });
    expect(check({ from: "2026-10-16", to: "2026-10-16", now: new Date(2026, 9, 13, 12) })).toMatchObject({ ok: false, reason: "no_working_days" }); // a Friday
    expect(check({ from: "2026-10-17", to: "2026-10-17" }).ok).toBe(true); // Sat, 84h away
    expect(check({ now: new Date(2026, 9, 13, 0, 0, 0), from: "2026-10-15", to: "2026-10-15" }).ok).toBe(true); // exactly 48h
  });

  it("refuses an employee who hasn't completed 6 months", () => {
    expect(check({ hireDate: "2026-06-01" })).toMatchObject({ ok: false, reason: "not_eligible" });
  });

  it("a period that is only a Friday or a holiday is refused with its own reason", () => {
    expect(check({ from: "2026-10-23", to: "2026-10-23" })).toMatchObject({ ok: false, reason: "no_working_days" });
    expect(check({ from: "2026-10-21", to: "2026-10-21" })).toMatchObject({ ok: false, reason: "no_working_days" });
  });

  it("a leave must sit inside the current year, because the balance resets on 1 January", () => {
    expect(check({ from: "2026-12-30", to: "2027-01-02" })).toMatchObject({ ok: false, reason: "other_year" });
  });
});

// -------------------------------------------------------------------------------------- configurable leave rules
// (Settings → leave accrual; board: 21 days a year, 6 of them casual). Every pure function above defaults to
// today's hardcoded constants, so every test up to this point is unaffected and still passes unchanged.

describe("the board defaults match today's hardcoded values", () => {
  it("21 days a year, 6 of them casual", () => {
    expect(DEFAULT_ANNUAL_DAYS_PER_YEAR).toBe(21);
    expect(DEFAULT_CASUAL_DAYS_PER_YEAR).toBe(6);
  });
});

describe("annualAccrualUnitsFor: the whole year's entitlement, exact (no rounding at this step)", () => {
  it("21 days a year is 84 units, matching MONTHLY_ACCRUAL_UNITS * 12", () => {
    expect(annualAccrualUnitsFor(21)).toBe(84);
    expect(annualAccrualUnitsFor(21)).toBe(MONTHLY_ACCRUAL_UNITS * 12);
  });
  it("is exact for every whole number of days — the multiplication never has a remainder", () => {
    expect(annualAccrualUnitsFor(22)).toBe(88);
    expect(annualAccrualUnitsFor(23)).toBe(92);
    expect(annualAccrualUnitsFor(24)).toBe(96);
  });
});

/** Every month's cumulative accruedUnits (hire well before the year, so a full 12-month year is counted),
 * and the delta each month adds — the actual remainder-handling this fix is about. */
function monthByMonth(annualUnits: number): { cumulative: number[]; deltas: number[] } {
  const cumulative = Array.from({ length: 12 }, (_, i) => accruedUnits("2024-01-01", `2026-${String(i + 1).padStart(2, "0")}-15`, annualUnits));
  const deltas = cumulative.map((c, i) => c - (i === 0 ? 0 : cumulative[i - 1]));
  return { cumulative, deltas };
}

describe("accruedUnits: cumulative floor division spends the remainder a month at a time", () => {
  it("the default 21 days (84 units) divides evenly: every month is exactly 7, identical to today", () => {
    const { cumulative, deltas } = monthByMonth(annualAccrualUnitsFor(21));
    expect(deltas).toEqual(Array(12).fill(MONTHLY_ACCRUAL_UNITS));
    expect(cumulative.at(-1)).toBe(84);
    // and matches accruedUnits with no third argument at all (the real default)
    for (let m = 1; m <= 12; m++) expect(accruedUnits("2024-01-01", `2026-${String(m).padStart(2, "0")}-15`)).toBe(m * 7);
  });

  it("24 days (96 units) also divides evenly: every month is exactly 8", () => {
    const { deltas, cumulative } = monthByMonth(annualAccrualUnitsFor(24));
    expect(deltas).toEqual(Array(12).fill(8));
    expect(cumulative.at(-1)).toBe(96);
  });

  it("22 days (88 units) does not divide evenly: the remainder lands as +1 in three later months, December is exactly 88 — not 84", () => {
    const { deltas, cumulative } = monthByMonth(annualAccrualUnitsFor(22));
    expect(deltas).toEqual([7, 7, 8, 7, 7, 8, 7, 7, 8, 7, 7, 8]);
    expect(deltas.reduce((a, b) => a + b, 0)).toBe(88);
    expect(cumulative.at(-1)).toBe(88); // the defect this fixes: used to be floor(88/12)*12 = 84
    expect(cumulative.at(-1)).toBe(22 * UNITS_PER_DAY);
  });

  it("23 days (92 units) does not divide evenly either: December is exactly 92", () => {
    const { deltas, cumulative } = monthByMonth(annualAccrualUnitsFor(23));
    expect(deltas).toEqual([7, 8, 8, 7, 8, 8, 7, 8, 8, 7, 8, 8]);
    expect(deltas.reduce((a, b) => a + b, 0)).toBe(92);
    expect(cumulative.at(-1)).toBe(92);
    expect(cumulative.at(-1)).toBe(23 * UNITS_PER_DAY);
  });

  it("an employee who becomes eligible mid-year still only accrues from their first accrual month, with the changed unit", () => {
    const annualUnits = annualAccrualUnitsFor(22);
    // hired 2026-03-10 -> first accrual 2026-10-01 (6-month eligibility): by 15 Dec, 3 months have accrued
    // (Oct, Nov, Dec) regardless of which calendar months they are — floor(88 * 3 / 12) = 22
    expect(accruedUnits("2026-03-10", "2026-12-15", annualUnits)).toBe(22);
    expect(accruedUnits("2026-03-10", "2026-09-30", annualUnits)).toBe(0);
  });
});

describe("accruedUnits and the balance with a changed annualDaysPerYear (22 days a year, the defect case)", () => {
  const annualUnits = annualAccrualUnitsFor(22); // 88 units

  it("flows through annualLeaveBalance: twelve full months in the year come to exactly 22 days (88 units), not 21", () => {
    // hired well before 2026, so the year of asOf (2026) resets and counts a full 12 months, same as the
    // existing "twelve consecutive months... 84 units" test above, just with the changed annual total
    const b = annualLeaveBalance({ hireDate: "2024-01-01", leaves: [], asOf: "2026-12-31", annualUnits });
    expect(b.accruedUnits).toBe(88);
    expect(b.accruedDays).toBe(22);
  });

  it("flows through leaveCharges/checkAnnualLeaveRequest too (the balance a request is checked against)", () => {
    // "today" (from `now`) is in December, so the full 12-month year has accrued: floor(88 * 12 / 12) = 88
    const now = new Date(2026, 11, 1, 12, 0, 0);
    const check = checkAnnualLeaveRequest({ hireDate: "2024-01-01", leaves: [], from: "2026-12-31", to: "2026-12-31", now, annualUnits });
    expect(check.balance.accruedUnits).toBe(88);
  });
});

describe("eligibilityMonths can be shortened or lengthened (Settings)", () => {
  it("3 months instead of 6: eligible sooner", () => {
    expect(eligibilityDate("2026-01-15", 3)).toBe("2026-04-15");
    expect(firstAccrualDay("2026-01-15", 3)).toBe("2026-05-01");
    expect(annualLeaveBalance({ hireDate: "2026-01-15", leaves: [], asOf: "2026-04-15", eligibilityMonths: 3 }).eligible).toBe(true);
  });
  it("12 months instead of 6: not yet eligible at the old 6-month mark", () => {
    expect(annualLeaveBalance({ hireDate: "2026-01-15", leaves: [], asOf: "2026-07-15", eligibilityMonths: 12 }).eligible).toBe(false);
  });
  it("defaults still give the original 6-month date when the argument is omitted", () => {
    expect(eligibilityDate("2026-01-15")).toBe(eligibilityDate("2026-01-15", 6));
  });
});

describe("annualNoticeHours can be changed (Settings)", () => {
  const base = { hireDate: "2020-01-01", leaves: [], absentDays: [] as string[] };
  it("a shorter notice (12h) accepts a request the default 48h would refuse", () => {
    const now = new Date(2026, 9, 13, 12, 0, 0); // Tue 13 Oct, noon
    expect(checkAnnualLeaveRequest({ ...base, from: "2026-10-14", to: "2026-10-14", now })).toMatchObject({ ok: false, reason: "notice" }); // 12h < 48h
    expect(checkAnnualLeaveRequest({ ...base, from: "2026-10-14", to: "2026-10-14", now, annualNoticeHours: 12 })).toMatchObject({ ok: true });
  });
  it("a longer notice (72h) refuses a request the default 48h would accept", () => {
    const now = new Date(2026, 9, 13, 12, 0, 0);
    expect(checkAnnualLeaveRequest({ ...base, from: "2026-10-16", to: "2026-10-16", now })).toMatchObject({ ok: true }); // 60h
    expect(checkAnnualLeaveRequest({ ...base, from: "2026-10-16", to: "2026-10-16", now, annualNoticeHours: 72 })).toMatchObject({ ok: false, reason: "notice" });
  });
});

describe("the casual-leave yearly cap (Settings switch, off by default)", () => {
  const casual = (from: string, to: string, status: BalanceLeave["status"] = "approved"): BalanceLeave => ({ type: "casual", status, from, to });

  it("off: any number of casual days is accepted, even far past a would-be cap", () => {
    const leaves = [casual("2026-01-05", "2026-01-05"), casual("2026-02-05", "2026-02-05"), casual("2026-03-05", "2026-03-05")];
    const check = checkCasualLeaveCap({ leaves, from: "2026-04-05", to: "2026-04-05", capEnabled: false, casualDaysPerYear: 2 });
    expect(check).toMatchObject({ ok: true, days: 1 });
  });

  it("on: a request within the cap is accepted", () => {
    const leaves = [casual("2026-01-05", "2026-01-05")];
    expect(checkCasualLeaveCap({ leaves, from: "2026-02-05", to: "2026-02-05", capEnabled: true, casualDaysPerYear: 6 })).toMatchObject({ ok: true, days: 1, takenDays: 1 });
  });

  it("on: a request that would push the year's total over the cap is refused", () => {
    const leaves = [casual("2026-01-05", "2026-01-06"), casual("2026-02-05", "2026-02-05"), casual("2026-03-05", "2026-03-05")]; // 4 days already
    const check = checkCasualLeaveCap({ leaves, from: "2026-04-05", to: "2026-04-06", capEnabled: true, casualDaysPerYear: 6 }); // +2 would be 6, fine
    expect(check).toMatchObject({ ok: true, days: 2, takenDays: 4 });
    const over = checkCasualLeaveCap({ leaves, from: "2026-04-05", to: "2026-04-07", capEnabled: true, casualDaysPerYear: 6 }); // +3 would be 7, over
    expect(over).toMatchObject({ ok: false, days: 3, takenDays: 4, capDays: 6 });
  });

  it("a rejected casual leave doesn't count against the cap; a different year's casual leave doesn't either", () => {
    const leaves = [casual("2026-01-05", "2026-01-10", "rejected"), casual("2025-06-01", "2025-06-01")];
    expect(checkCasualLeaveCap({ leaves, from: "2026-02-05", to: "2026-02-05", capEnabled: true, casualDaysPerYear: 1 })).toMatchObject({ ok: true, takenDays: 0 });
  });

  it("only casual leave counts toward the cap, not annual or sick", () => {
    const leaves: BalanceLeave[] = [
      { type: "annual", status: "approved", from: "2026-01-05", to: "2026-01-05" },
      { type: "sick", status: "approved", from: "2026-01-06", to: "2026-01-06" },
    ];
    expect(checkCasualLeaveCap({ leaves, from: "2026-02-05", to: "2026-02-05", capEnabled: true, casualDaysPerYear: 1 })).toMatchObject({ ok: true, takenDays: 0 });
  });
});
