import { describe, expect, it } from "vitest";
import { absenceDaysCharged, type PayTypeRules } from "@/lib/pay-engine";
import { FALLBACK_PAY_TYPES } from "@/lib/pay-defaults";

// Board rule (Dec 3): sick leave needs no advance notice. Filed the same day or even the day after, it always
// costs the permitted rate — the 2-day rate for a late request never applies to it.

const rules: PayTypeRules = { ...FALLBACK_PAY_TYPES.monthly, permittedAbsenceDays: 1, unpermittedAbsenceDays: 2, leaveNoticeHours: 48 };
const dayStart = new Date("2026-10-05T08:00:00.000Z");
const filed = (hoursBefore: number) => new Date(dayStart.getTime() - hoursBefore * 3_600_000);

describe("sick leave never takes the late rate", () => {
  it("costs 1 day when filed 48 hours ahead", () => {
    expect(absenceDaysCharged("leave", { type: "sick", createdAt: filed(48) }, dayStart, rules)).toBe(1);
  });

  it("costs 1 day when filed the same morning", () => {
    expect(absenceDaysCharged("leave", { type: "sick", createdAt: filed(0) }, dayStart, rules)).toBe(1);
  });

  it("costs 1 day when filed a day after the sick day", () => {
    expect(absenceDaysCharged("leave", { type: "sick", createdAt: filed(-24) }, dayStart, rules)).toBe(1);
  });

  it("still follows the pay type's permitted days, not a hardcoded 1", () => {
    expect(absenceDaysCharged("leave", { type: "sick", createdAt: filed(0) }, dayStart, { ...rules, permittedAbsenceDays: 1.5 })).toBe(1.5);
  });

  it("an annual leave filed late still costs the unpermitted days", () => {
    expect(absenceDaysCharged("leave", { type: "annual", createdAt: filed(0) }, dayStart, rules)).toBe(2);
  });
});
