import { describe, expect, it } from "vitest";
import { reviewDayKeys } from "@/lib/notifications";
import { FYI_BADGE_DAYS, fyiBadgeCutoff } from "@/lib/notification-store";

describe("reviewDayKeys", () => {
  it("counts the same employee-day once when both review lists have it", () => {
    const punches = [{ employeeId: "e1", date: "2026-12-01" }, { employeeId: "e2", date: "2026-12-01" }];
    const absences = [{ employeeId: "e1", date: "2026-12-01" }, { employeeId: "e3", date: "2026-12-02" }];
    expect(reviewDayKeys([punches, absences]).size).toBe(3);
  });

  it("keeps two different days of the same employee apart", () => {
    expect(reviewDayKeys([[{ employeeId: "e1", date: "2026-12-01" }, { employeeId: "e1", date: "2026-12-02" }]]).size).toBe(2);
  });

  it("is zero when nothing is waiting", () => {
    expect(reviewDayKeys([[], []]).size).toBe(0);
  });
});

describe("fyiBadgeCutoff", () => {
  it("counts back the badge window from now", () => {
    const now = new Date("2026-12-03T10:00:00.000Z");
    const expected = new Date(now.getTime() - FYI_BADGE_DAYS * 24 * 60 * 60 * 1000);
    expect(fyiBadgeCutoff(now).toISOString()).toBe(expected.toISOString());
  });

  it("uses a week, so months-old untouched notifications stop counting", () => {
    expect(FYI_BADGE_DAYS).toBe(7);
  });
});
