import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { User } from "@/lib/types";
import { annualLeaveBalance } from "@/lib/leave-balance";

/**
 * Filing and deciding a permission with a time, through the real createPermissionRequest / decideLeave on the sample-seeded
 * dev database; skipped anywhere else.
 */
let session: User | null = null;
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ getSession: async () => session }));
vi.mock("@/lib/attendance-effects", () => ({ scheduleAttendanceEffects: () => {} }));
vi.mock("@/lib/attendance-service", () => ({ recalculateRange: async () => 0 }));

const { createPermissionRequest, decideLeave } = await import("@/lib/actions/leaves");
const { loadPayContext, scheduleFor } = await import("@/lib/pay-context");
const { getNotifications } = await import("@/lib/notifications");

const prisma = new PrismaClient();
let sampleDb = false;
let employeeId = "";
let otherId = "";
let start = "08:00";
let end = "18:00";
try {
  sampleDb = Boolean(await prisma.user.findUnique({ where: { email: "hr@afroegypt.demo" } }));
  if (sampleDb) {
    const [employee, other] = await prisma.employee.findMany({ where: { deletedAt: null, status: "active", id: { startsWith: "EMP-" } }, orderBy: { id: "asc" }, take: 2 });
    otherId = other.id;
    employeeId = employee.id;
    const schedule = scheduleFor(await loadPayContext(), employee);
    start = schedule.start;
    end = schedule.end;
  }
} catch {
  sampleDb = false;
}
// a working day (a Monday) no other test uses, so the cleanup only ever removes this file's rows
const DAY = "2030-03-11";
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const cleanUp = () => prisma.leave.deleteMany({ where: { employeeId, from: new Date(`${DAY}T00:00:00Z`) } });
const file = (startTime: string, durationMinutes: number | "", who = employeeId) => {
  const f = new FormData();
  f.set("employeeId", who);
  f.set("date", DAY);
  f.set("reason", "مشوار");
  f.set("startTime", startTime);
  f.set("durationMinutes", String(durationMinutes));
  return createPermissionRequest({}, f);
};
const saved = () => prisma.leave.findMany({ where: { employeeId, from: new Date(`${DAY}T00:00:00Z`) }, orderBy: { createdAt: "asc" } });

afterAll(async () => {
  if (sampleDb) await cleanUp();
  await prisma.$disconnect();
});

describe.skipIf(!sampleDb)("filing a permission with a time", () => {
  beforeEach(async () => {
    await cleanUp();
    session = { id: "U-admin", name: "timed-permission-test", email: "a@x", role: "admin", permissions: [] };
  });

  it("is saved for one day with its time and duration, waiting for a decision", async () => {
    const leaveAt = hhmm(minutes(start) + 120);
    expect(await file(leaveAt, 60)).toMatchObject({ success: true });
    const [row] = await saved();
    expect(row).toMatchObject({ type: "permission", startTime: leaveAt, durationMinutes: 60, status: "pending", reason: "مشوار" });
    expect(row.to.toISOString().slice(0, 10)).toBe(DAY);
  });

  it("without a time or duration, outside the employee's hours, or with no duration, is refused", async () => {
    expect(await file("", "")).toHaveProperty("error");
    expect(await file(hhmm(minutes(start) - 60), 30)).toHaveProperty("error");
    expect(await file(end, 30)).toHaveProperty("error");
    expect(await file(hhmm(minutes(start) + 60), 0)).toHaveProperty("error");
    expect(await saved()).toHaveLength(0);
  });

  it("two overlapping permissions on the same day are refused", async () => {
    expect(await file(hhmm(minutes(start) + 120), 60)).toMatchObject({ success: true });
    expect(await file(hhmm(minutes(start) + 150), 60)).toHaveProperty("error");
    expect(await file(hhmm(minutes(start) + 180), 30)).toMatchObject({ success: true });
    expect(await saved()).toHaveLength(2);
  });

  it("an employee asks for himself only", async () => {
    session = { id: "U-emp", name: "timed-permission-test", email: "e@x", role: "employee", permissions: [], employeeId };
    expect(await file(hhmm(minutes(start) + 120), 60, otherId)).toHaveProperty("error");
    expect(await file(hhmm(minutes(start) + 120), 60)).toMatchObject({ success: true });
    expect(await saved()).toHaveLength(1);
  });

  it("HR follows it but doesn't decide it, and isn't rung for it; the admin is, and the employee hears the decision", async () => {
    const worker = { id: "U-emp", name: "timed-permission-test", email: "e@x", role: "employee", permissions: [], employeeId } as User;
    const hr = { id: "U-hr", name: "timed-permission-test", email: "h@x", role: "hr", permissions: ["leaves", "requests", "deductions"] } as User;
    const admin = { id: "U-admin", name: "timed-permission-test", email: "a@x", role: "admin", permissions: [] } as User;
    session = worker;
    await file(hhmm(minutes(start) + 120), 60);
    const [row] = await saved();
    const pending = (who: User) => getNotifications(who).then((f) => f.items.find((n) => n.id === `leave-pending-${row.id}`));
    expect(await pending(hr)).toBeUndefined();
    expect(await pending(admin)).toMatchObject({ href: "/requests?tab=permissions", actionable: true });

    session = hr;
    for (const d of ["approved", "rejected"] as const) expect(await decideLeave(row.id, d)).toHaveProperty("error");
    expect((await saved())[0].status).toBe("pending");

    session = admin;
    expect(await decideLeave(row.id, "rejected")).toMatchObject({ success: true });
    // decided once: a second click can't turn it round
    expect(await decideLeave(row.id, "approved")).toHaveProperty("error");
    expect((await getNotifications(worker)).items.find((n) => n.id === `leave-decided-${row.id}-rejected`)).toMatchObject({ tone: "danger", href: "/requests?tab=permissions" });
  });

  it("a supervisor can't decide it; the admin can", async () => {
    expect(await file(hhmm(minutes(start) + 120), 60)).toMatchObject({ success: true });
    const [row] = await saved();
    session = { id: "U-sup", name: "timed-permission-test", email: "s@x", role: "supervisor", permissions: ["leaves"] };
    expect(await decideLeave(row.id, "approved")).toHaveProperty("error");
    expect((await prisma.leave.findUniqueOrThrow({ where: { id: row.id } })).status).toBe("pending");
    session = { id: "U-admin", name: "timed-permission-test", email: "a@x", role: "admin", permissions: [] };
    expect(await decideLeave(row.id, "approved")).toMatchObject({ success: true });
    expect((await prisma.leave.findUniqueOrThrow({ where: { id: row.id } })).status).toBe("approved");
  });
});

describe("a permission takes nothing from the annual-leave balance", () => {
  it("an approved permission, timed or not, leaves the balance as it was", () => {
    const kindOf = () => "workday" as const;
    const without = annualLeaveBalance({ hireDate: "2020-01-01", leaves: [], absentDays: [], asOf: "2026-09-30", kindOf });
    const withPermission = annualLeaveBalance({
      hireDate: "2020-01-01",
      leaves: [{ type: "permission", status: "approved", from: "2026-09-21", to: "2026-09-21" }],
      absentDays: [],
      asOf: "2026-09-30",
      kindOf,
    });
    expect(withPermission).toEqual(without);
  });
});
