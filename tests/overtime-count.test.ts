import { describe, expect, it } from "vitest";
import { countedOvertimeMinutes } from "@/lib/pay-engine";
import { FALLBACK_PAY_TYPES } from "@/lib/pay-defaults";

// Owner, 19 Dec: overtime counts once he has stayed 30 minutes past his leaving time, and from then on every minute.
// Leaving time 4:30 → to 5:00 is half an hour, to 5:30 an hour, to 6:00 an hour and a half; leaving at 4:50 is nothing.
describe("overtime: 30 minutes first, then the whole time exactly", () => {
  const rules = FALLBACK_PAY_TYPES.monthly;
  it("the defaults are 30 minutes and then by the minute", () => {
    expect(rules.overtimeMinimumMinutes).toBe(30);
    expect(rules.overtimeStepMinutes).toBe(1);
  });
  it.each([
    [20, 0],
    [29.9, 0],
    [30, 30],
    [45, 45],
    [60, 60],
    [90, 90],
    [97.5, 97],
  ])("%s minutes past the leaving time count %s", (raw, counted) => {
    expect(countedOvertimeMinutes(raw, rules)).toBe(counted);
  });
});
