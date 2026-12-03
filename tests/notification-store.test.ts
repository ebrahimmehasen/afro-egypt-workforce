import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { ACTIONED_VISIBLE_MS, handledByHandKeys, pendingKeyKind, showsInBell, toStored } from "@/lib/notification-store";
import { canAccess } from "@/lib/permissions";

const now = new Date("2026-12-01T12:00:00Z");

describe("notification bell visibility", () => {
  it("an untouched notification always stays", () => expect(showsInBell(null, new Date("2030-01-01"))).toBe(true));
  it("an actioned one stays for 24 hours", () => {
    expect(showsInBell(new Date(now.getTime() - ACTIONED_VISIBLE_MS + 60_000), now)).toBe(true);
  });
  it("and leaves the bell after 24 hours", () => {
    expect(showsInBell(new Date(now.getTime() - ACTIONED_VISIBLE_MS), now)).toBe(false);
    expect(showsInBell(new Date(now.getTime() - 3 * ACTIONED_VISIBLE_MS), now)).toBe(false);
  });
});

describe("stored notification shape", () => {
  const row = { key: "leave-pending-1", title: "t", body: "b", href: "/leaves", secondaryHref: null, secondaryLabel: null, tone: "info", actionable: true, eventAt: now, actionedAt: null };
  it("untouched row is not actioned", () => expect(toStored(row)).toMatchObject({ id: "leave-pending-1", actioned: false, actionedAt: null, secondaryHref: undefined }));
  it("actioned row is dark", () => expect(toStored({ ...row, actionedAt: now })).toMatchObject({ actioned: true, actionedAt: now.toISOString() }));
});

describe("notifications page access", () => {
  it("every role reaches /notifications", () => {
    for (const role of ["admin", "employee", "hr", "supervisor"] as const) expect(canAccess({ role, permissions: [] }, "/notifications")).toBe(true);
  });
  it("other pages are still gated", () => expect(canAccess({ role: "employee", permissions: [] }, "/users")).toBe(false));
});

describe("handled-by-hand auto resolve", () => {
  it("knows the record-backed pending families", () => {
    expect(pendingKeyKind("leave-pending-abc")).toBe("leave");
    expect(pendingKeyKind("overtime-pending-abc")).toBe("overtime");
    expect(pendingKeyKind("change-pending-abc")).toBe("change");
    expect(pendingKeyKind("work-request-pending-abc")).toBe("work-request");
  });
  it("day-math and FYI keys are never auto-resolved", () => {
    expect(pendingKeyKind("punch-review-e1-2026-12-01")).toBeNull();
    expect(pendingKeyKind("absence-check-e1-2026-12-01")).toBeNull();
    expect(pendingKeyKind("leave-decided-1-approved")).toBeNull();
    expect(pendingKeyKind("overdue-return-e1-2026-12-01")).toBeNull();
  });
  it("only a record-backed key no longer pending is marked done", () => {
    const keys = ["leave-pending-1", "leave-pending-2", "change-pending-9", "punch-review-e1-2026-12-01", "leave-decided-1-approved"];
    const still = new Set(["leave-pending-2"]);
    expect(handledByHandKeys(keys, still)).toEqual(["leave-pending-1", "change-pending-9"]);
  });
});
