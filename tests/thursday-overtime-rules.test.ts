import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { computeDayPay, rulesForVersion, type PayTypeRules } from "@/lib/pay-engine";
import { FALLBACK_PAY_TYPES } from "@/lib/pay-defaults";
import { CURRENT_RULES_VERSION, LEGACY_RULES_VERSION, rulesVersionForDay, versionOf } from "@/lib/rules-version";

const WED = "2026-10-14"; // Wednesday, before the unpaid break (from 26 Oct)
const THU = "2026-10-15"; // Thursday
const at = (date: string, time: string) => new Date(`${date}T${time}`);

// Ahmed Zain El-Abedin (MNT-002): a monthly employee on 7300 EGP, schedule 08:00-16:30, monthly pay type (÷30, overtime x1.5,
// whole-hour minimum in 30-minute steps). Hourly = 7300 / 30 / 8.5 = 28.627.
const schedule = { start: "08:00", end: "16:30", overtimeStart: "16:30" };
const pay = { basicSalary: 7300 };
const monthly: PayTypeRules = { ...FALLBACK_PAY_TYPES.monthly, workEnd: "16:30", overtimeStart: "16:30", graceMinutes: 5 };
// the new rule switched on: Thursday ends at 16:30, time up to 19:30 pays the Thursday multiplier (1), after it is overtime
const thursdayOn: PayTypeRules = { ...monthly, thursdayRuleEnabled: true, thursdayWorkEnd: "16:30", thursdayExtraMultiplier: 1, thursdayOvertimeStart: "19:30" };

const day = (date: string, inT: string, outT: string, rules: PayTypeRules) =>
  computeDayPay({ date, kind: "workday", schedule, rules, pay, actualIn: at(date, inT), actualOut: at(date, outT), hasPermission: false });
const item = (p: ReturnType<typeof computeDayPay>, kind: string) => p.items.find((i) => i.kind === kind);

describe("Thursday overtime start (rules version 2)", () => {
  it("a Thursday worked until 20:30: up to 19:30 pays the Thursday multiplier, the hour after it is overtime x1.5", () => {
    const p = day(THU, "07:55:00", "20:30:00", rulesForVersion(thursdayOn, CURRENT_RULES_VERSION));
    expect(item(p, "thursday_extra")).toMatchObject({ minutes: 180, multiplier: 1, direction: "addition", amount: 86 }); // 3h x 1 x 28.63
    expect(item(p, "overtime")).toMatchObject({ minutes: 60, multiplier: 1.5, direction: "addition", amount: 43 }); // 1h x 1.5 x 28.63
    expect(p.items.filter((i) => i.direction === "deduction")).toEqual([]);
  });

  it("leaving before 19:30 on a Thursday is paid at the Thursday multiplier only: no overtime", () => {
    const p = day(THU, "07:55:00", "18:30:00", rulesForVersion(thursdayOn, CURRENT_RULES_VERSION));
    expect(item(p, "overtime")).toBeUndefined();
    expect(item(p, "thursday_extra")).toMatchObject({ minutes: 120, multiplier: 1 });
  });

  it("the multiplier is configuration: change thursdayExtraMultiplier and the payment follows", () => {
    const p = day(THU, "07:55:00", "20:30:00", { ...thursdayOn, thursdayExtraMultiplier: 1.25 });
    expect(item(p, "thursday_extra")).toMatchObject({ multiplier: 1.25, payHours: 3.75 });
  });

  it("a normal weekday does not get the Thursday multiplier: overtime x1.5 from the usual overtime start", () => {
    const p = day(WED, "07:55:00", "20:30:00", rulesForVersion(thursdayOn, CURRENT_RULES_VERSION));
    expect(item(p, "thursday_extra")).toBeUndefined();
    expect(item(p, "overtime")).toMatchObject({ minutes: 240, multiplier: 1.5, amount: 172 });
  });

  it("the Thursday overtime start cannot sit before Thursday's end: it is ignored and the usual rules apply", () => {
    const bad = { ...thursdayOn, thursdayOvertimeStart: "15:00" };
    expect(day(THU, "07:55:00", "20:30:00", bad)).toEqual(day(THU, "07:55:00", "20:30:00", { ...bad, thursdayOvertimeStart: null }));
  });
});

describe("legacy periods keep exactly their results", () => {
  it("under rules version 1 (or none) the configured Thursday start is ignored: identical, field for field, to a pay type without it", () => {
    for (const out of ["14:00:00", "16:55:00", "17:55:57", "19:35:00", "20:30:00", "22:00:00"]) {
      const legacy = day(THU, "07:55:00", out, rulesForVersion(thursdayOn, LEGACY_RULES_VERSION));
      const before = day(THU, "07:55:00", out, { ...thursdayOn, thursdayOvertimeStart: null });
      expect(JSON.stringify(legacy)).toBe(JSON.stringify(before));
    }
  });

  it("the built-in daily pay type (Thursday rule on, 16:30 / 18:30) is untouched by the new field", () => {
    const daily = FALLBACK_PAY_TYPES.daily;
    expect(daily.thursdayOvertimeStart).toBeNull();
    const sch = { start: "08:00", end: "18:30", overtimeStart: "18:30" };
    const run = (rules: PayTypeRules) => computeDayPay({ date: THU, kind: "workday", schedule: sch, rules, pay: { basicSalary: 5200, dailyRate: 230 }, actualIn: at(THU, "08:00:00"), actualOut: at(THU, "20:30:00"), hasPermission: false });
    expect(JSON.stringify(run(rulesForVersion(daily, 1)))).toBe(JSON.stringify(run(daily)));
    expect(item(run(daily), "thursday_extra")).toMatchObject({ minutes: 120, multiplier: 1 }); // 16:30-18:30, as before
  });

  it("Ahmed's real days (07:55-17:55 Thursday, a 3-hour Wednesday, a 1-hour Tuesday) come out as posted before the break: no deduction, overtime 43 / 150, and 46 once the unpaid break applies (8 Dec)", () => {
    // the same clock times on October days (the break comes off from 26 Oct); the overtime minimum and step of that time (60 / 30; by the minute from 19 Dec)
    const rules = rulesForVersion({ ...thursdayOn, overtimeMinimumMinutes: 60, overtimeStepMinutes: 30 }, LEGACY_RULES_VERSION);
    const thu = day("2026-10-15", "07:55:30", "17:55:57", rules);
    const wed = day("2026-10-14", "07:55:33", "20:06:59", rules);
    const tue = day("2026-12-08", "07:42:56", "17:52:57", rules);
    for (const p of [thu, wed, tue]) expect(p.items.filter((i) => i.direction === "deduction")).toEqual([]);
    expect(item(thu, "overtime")?.amount).toBe(43);
    expect(item(wed, "overtime")?.amount).toBe(150);
    expect(item(tue, "overtime")?.amount).toBe(46); // 7300 / 30 / 8 × 1.5
  });
});

describe("which rules version a day belongs to", () => {
  const periods = [
    { year: 2026, month: 11, rulesVersion: null },
    { year: 2026, month: 12, rulesVersion: null },
    { year: 2027, month: 1, rulesVersion: 2 },
  ];
  it("a period without a version is legacy; a stamped one keeps its number", () => {
    expect(versionOf({ rulesVersion: null })).toBe(1);
    expect(versionOf({ rulesVersion: 2 })).toBe(2);
  });
  it("the pay month decides (it starts on the 26th): 25 Dec is still December's, 26 Dec is January's", () => {
    expect(rulesVersionForDay("2026-11-12", periods, 26)).toBe(1);
    expect(rulesVersionForDay("2026-12-08", periods, 26)).toBe(1);
    expect(rulesVersionForDay("2026-12-25", periods, 26)).toBe(1);
    expect(rulesVersionForDay("2026-12-26", periods, 26)).toBe(2);
    expect(rulesVersionForDay("2027-01-20", periods, 26)).toBe(2);
  });
  it("a month not opened yet will be opened under the current rules", () => {
    expect(rulesVersionForDay("2027-03-10", periods, 26)).toBe(CURRENT_RULES_VERSION);
  });
});

// ---- the period row itself, on the disposable test database (skipped without one)
const prisma = new PrismaClient();
let hasDb = false;
try {
  hasDb = (await prisma.payrollPeriod.count()) >= 0;
} catch {
  hasDb = false;
}
afterAll(async () => {
  if (hasDb) await prisma.payrollPeriod.deleteMany({ where: { year: 2098 } });
  await prisma.$disconnect();
});

describe.skipIf(!hasDb)("opening a pay period", () => {
  it("stamps the new period with the current rules version; a period created without one stays legacy (null)", async () => {
    const { vi } = await import("vitest");
    vi.doMock("next/cache", () => ({ revalidatePath: () => {} }));
    vi.doMock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
    await prisma.payrollPeriod.deleteMany({ where: { year: 2098 } });
    const { applyOpenPayrollPeriod } = await import("@/lib/actions/payroll");
    expect((await applyOpenPayrollPeriod({ year: 2098, month: 5 }, "test")).success).toBe(true);
    const created = await prisma.payrollPeriod.findUniqueOrThrow({ where: { year_month: { year: 2098, month: 5 } } });
    expect(created.rulesVersion).toBe(2);
    const old = await prisma.payrollPeriod.create({ data: { label: "ZZ-legacy", year: 2098, month: 6, status: "draft" } });
    expect(old.rulesVersion).toBeNull();
    await prisma.auditLogEntry.deleteMany({ where: { newValue: { contains: "2098" } } });
  });
});
