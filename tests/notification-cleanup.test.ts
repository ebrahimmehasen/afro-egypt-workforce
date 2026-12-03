import { describe, expect, it } from "vitest";
import {
  DEFAULT_DELETE_THROUGH,
  DEFAULT_RETENTION_DAYS,
  MAX_RETENTION_DAYS,
  MIN_RETENTION_DAYS,
  clampRetentionDays,
  cleanupCutoff,
  cleanupGuard,
  cutoffFor,
} from "@/lib/notification-cleanup-rules";

describe("clampRetentionDays", () => {
  it("keeps a normal value", () => {
    expect(clampRetentionDays(30)).toBe(30);
  });

  it("raises anything below the minimum", () => {
    expect(clampRetentionDays(0)).toBe(MIN_RETENTION_DAYS);
    expect(clampRetentionDays(-5)).toBe(MIN_RETENTION_DAYS);
  });

  it("caps anything above the maximum", () => {
    expect(clampRetentionDays(999999)).toBe(MAX_RETENTION_DAYS);
  });

  it("falls back to the default for a value that is not a number", () => {
    expect(clampRetentionDays(Number.NaN)).toBe(DEFAULT_RETENTION_DAYS);
    expect(clampRetentionDays(Number.POSITIVE_INFINITY)).toBe(DEFAULT_RETENTION_DAYS);
  });

  it("rounds to whole days", () => {
    expect(clampRetentionDays(12.6)).toBe(13);
  });
});

describe("cutoffFor", () => {
  it("counts back the retention window from now", () => {
    const now = new Date("2026-12-03T10:00:00.000Z");
    expect(cutoffFor(30, now).toISOString()).toBe("2026-11-03T10:00:00.000Z");
  });

  it("uses the clamped window, so a bad value cannot delete everything", () => {
    const now = new Date("2026-12-03T10:00:00.000Z");
    expect(cutoffFor(1, now).toISOString()).toBe(cutoffFor(MIN_RETENTION_DAYS, now).toISOString());
  });
});

describe("cleanupGuard", () => {
  it("refuses while the switch is off", () => {
    expect(cleanupGuard({ enabled: false, confirmed: true })).toEqual({ ok: false, reason: "off" });
  });

  it("refuses when the admin has not confirmed after the preview", () => {
    expect(cleanupGuard({ enabled: true, confirmed: false })).toEqual({ ok: false, reason: "not_confirmed" });
  });

  it("allows the run only with the switch on and a confirmation", () => {
    expect(cleanupGuard({ enabled: true, confirmed: true })).toEqual({ ok: true });
  });
});

describe("cleanupCutoff", () => {
  it("includes the given day and stops at local midnight of the next one", () => {
    const cutoff = cleanupCutoff({ retentionDays: 30, deleteThrough: "2026-11-29" });
    expect(cutoff.getFullYear()).toBe(2026);
    expect(cutoff.getMonth()).toBe(10);
    expect(cutoff.getDate()).toBe(30);
    expect(cutoff.getHours()).toBe(0);
  });

  it("crosses a month end correctly", () => {
    const cutoff = cleanupCutoff({ retentionDays: 30, deleteThrough: "2026-11-30" });
    expect(cutoff.getMonth()).toBe(11);
    expect(cutoff.getDate()).toBe(1);
  });

  it("falls back to the retention window when no day is set", () => {
    const now = new Date("2026-12-03T10:00:00.000Z");
    expect(cleanupCutoff({ retentionDays: 30, deleteThrough: null }, now).toISOString()).toBe(cutoffFor(30, now).toISOString());
  });

  it("ignores a day that is not a real date", () => {
    const now = new Date("2026-12-03T10:00:00.000Z");
    expect(cleanupCutoff({ retentionDays: 30, deleteThrough: "29/11/2026" }, now).toISOString()).toBe(cutoffFor(30, now).toISOString());
  });

  it("ships the board's cutoff by default", () => {
    expect(DEFAULT_DELETE_THROUGH).toBe("2026-11-29");
  });
});
