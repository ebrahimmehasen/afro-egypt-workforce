import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { ACTIONED_VISIBLE_MS, REVIEW_NOTIFY_FROM, handledByHandKeys, isBeforeReviewStart, pendingKeyKind, settledReviewKeys, showsInBell, toStored } from "@/lib/notification-store";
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
    // the assistant's page: the admin only
    for (const role of ["admin", "employee", "hr", "supervisor"] as const) expect(canAccess({ role, permissions: [] }, "/smart-assistant")).toBe(role === "admin");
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

describe("review days somebody settled", () => {
  it("are done once the live feed no longer lists them; other kinds and the ones still waiting are left alone", () => {
    const keys = ["punch-review-e1-2026-12-13", "absence-check-e2-2026-12-14", "absence-check-e3-2026-12-14", "leave-pending-1", "overdue-return-e1-2026-12-14"];
    expect(settledReviewKeys(keys, new Set(["absence-check-e3-2026-12-14"]))).toEqual(["punch-review-e1-2026-12-13", "absence-check-e2-2026-12-14"]);
  });
});

describe("the fresh start for day-review notifications (12 Dec 2026)", () => {
  it("starts on 12 Dec 2026", () => expect(REVIEW_NOTIFY_FROM).toBe("2026-12-12"));
  it("a punch review or absence check for an earlier day is before the start; that day and later are not", () => {
    expect(isBeforeReviewStart("punch-review-emp1-2026-12-11")).toBe(true);
    expect(isBeforeReviewStart("absence-check-cmabc123-2026-11-30")).toBe(true);
    expect(isBeforeReviewStart("punch-review-emp1-2026-12-12")).toBe(false);
    expect(isBeforeReviewStart("absence-check-emp1-2026-12-13")).toBe(false);
  });
  it("never touches other kinds, whatever their key ends with", () => {
    expect(isBeforeReviewStart("change-pending-2026-01-01")).toBe(false);
    expect(isBeforeReviewStart("leave-decided-x-approved")).toBe(false);
    expect(isBeforeReviewStart("overdue-return-emp1-2026-11-01")).toBe(false);
  });
});
