import { describe, expect, it, vi } from "vitest";
import type { User } from "@/lib/types";
import { ar } from "@/lib/i18n/dictionaries/ar";

// the check runs before any database call, so this needs no database
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
const admin = { id: "u1", name: "Admin", email: "a@x", role: "admin", permissions: [] } as User;
vi.mock("@/lib/auth", () => ({ getSession: async () => admin }));

const { createLeave } = await import("@/lib/actions/leaves");

const file = (type: string, from: string, to: string) => {
  const f = new FormData();
  f.set("employeeId", "EMP-1");
  f.set("type", type);
  f.set("from", from);
  f.set("to", to);
  return createLeave({}, f);
};

describe("a leave whose end is before its start is refused (12 Dec: 30 Dec → 12 Dec left every day absent)", () => {
  it.each(["sick", "annual", "casual", "unpaid"])("%s: 30 Dec → 12 Dec is refused, nothing saved", async (type) => {
    expect(await file(type, "2026-12-30", "2026-12-12")).toEqual({ error: ar.validation.leaveRangeReversed, fields: ["to"] });
  });
  it("across a month or year boundary too", async () => {
    expect(await file("sick", "2027-01-02", "2026-12-31")).toMatchObject({ error: ar.validation.leaveRangeReversed });
  });
});
