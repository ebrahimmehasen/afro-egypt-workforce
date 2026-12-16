import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { ar } from "@/lib/i18n/dictionaries/ar";
import { editableLeaveTypes } from "@/lib/leave-types";
import { checkAnnualLeaveRequest } from "@/lib/leave-balance";
import type { User } from "@/lib/types";

/**
 * A leave's type, days and reason can be corrected by the system admin or HR. An approved one stays approved and its attendance
 * follows the new days. The action runs on the sample-seeded database only (skipped anywhere else, so never on real data).
 */
let session: User | null = null;
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ getSession: async () => session }));
vi.mock("@/lib/attendance-effects", () => ({ scheduleAttendanceEffects: () => {}, runAttendanceEffects: async () => ({ created: 0, updated: 0, removed: 0, periods: 0 }) }));

const { deleteLeave, updateLeave } = await import("@/lib/actions/leaves");
const { recalculateRange } = await import("@/lib/attendance-service");

const prisma = new PrismaClient();
const ACTOR = "leave-edit-test";
const ID = "LV-EDIT-TEST";
const user = (over: Partial<User>): User => ({ id: "U", name: ACTOR, email: "u@x", role: "staff", permissions: [], ...over });
const hr = () => user({ role: "hr", permissions: ["leaves"] });
const at = (day: string) => new Date(`${day}T00:00:00.000Z`);
let sampleDb = false;
let employeeId = "";
try {
  sampleDb = Boolean(await prisma.user.findUnique({ where: { email: "hr@afroegypt.demo" } }));
  if (sampleDb) employeeId = (await prisma.employee.findFirstOrThrow({ where: { deletedAt: null, status: "active", id: { startsWith: "EMP-" } }, orderBy: { id: "desc" } })).id;
} catch {
  sampleDb = false;
}

const cleanUp = async () => {
  await prisma.leave.deleteMany({ where: { id: ID } });
  await prisma.dailyAttendance.deleteMany({ where: { employeeId, OR: [{ date: { gte: at("2026-11-16"), lte: at("2026-11-20") } }, { date: { gte: at("2031-03-10"), lte: at("2031-03-12") } }] } });
  await prisma.payrollPeriod.deleteMany({ where: { year: 2019, month: 1 } });
  await prisma.auditLogEntry.deleteMany({ where: { userName: ACTOR } });
};
const save = (over: Record<string, unknown> = {}) =>
  prisma.leave.create({
    data: { id: ID, employeeId, type: "sick", from: at("2026-11-16"), to: at("2026-11-17"), reason: "برد", status: "approved", approvedBy: "المدير", ...over } as never,
  });
const edit = (over: Record<string, string> = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ id: ID, type: "sick", from: "2026-11-16", to: "2026-11-17", reason: "برد", ...over })) f.set(k, v);
  return updateLeave({}, f);
};
const saved = () => prisma.leave.findUniqueOrThrow({ where: { id: ID } });
const dayStatus = async (day: string) => (await prisma.dailyAttendance.findFirst({ where: { employeeId, date: at(day) } }))?.status;

afterAll(async () => {
  if (sampleDb) await cleanUp();
  await prisma.$disconnect();
});

it("an old leave may keep its retired type; nothing else can be moved onto one", () => {
  expect(editableLeaveTypes("excused_absence")).toContain("excused_absence");
  expect(editableLeaveTypes("sick")).not.toContain("excused_absence");
  expect(editableLeaveTypes("sick")).not.toContain("permission");
});

it("the notice of an edited leave counts from when it was filed, not from the edit", () => {
  const ask = { hireDate: "2020-01-01", leaves: [], from: "2026-12-10", to: "2026-12-11", now: new Date(2026, 11, 12) };
  expect(checkAnnualLeaveRequest(ask)).toMatchObject({ ok: false, reason: "notice" });
  expect(checkAnnualLeaveRequest({ ...ask, noticeFrom: new Date(2026, 11, 1) })).toMatchObject({ ok: true });
});

describe.skipIf(!sampleDb)("editing a leave", () => {
  beforeEach(cleanUp);

  it("HR moves an approved leave: it stays approved, and attendance follows the days it lost and gained", async () => {
    await save();
    await recalculateRange(employeeId, "2026-11-16", "2026-11-18");
    expect([await dayStatus("2026-11-16"), await dayStatus("2026-11-18")]).toEqual(["leave", "absent"]);

    session = hr();
    expect(await edit({ from: "2026-11-17", to: "2026-11-18", reason: "كشف" })).toMatchObject({ success: true });
    expect(await saved()).toMatchObject({ from: at("2026-11-17"), to: at("2026-11-18"), reason: "كشف", status: "approved", approvedBy: "المدير" });
    expect([await dayStatus("2026-11-16"), await dayStatus("2026-11-17"), await dayStatus("2026-11-18")]).toEqual(["absent", "leave", "leave"]);
    const log = await prisma.auditLogEntry.findFirstOrThrow({ where: { userName: ACTOR } });
    expect(log.action).toBe(ar.auditActions.editLeave);
    expect(log.oldValue).toContain("2026-11-16");
    expect(log.newValue).toContain("2026-11-18");
  }, 30_000);

  it("a day still to come, or a Friday, is not left absent when the leave no longer covers it", async () => {
    session = user({ role: "admin" });
    await save({ from: at("2031-03-10"), to: at("2031-03-12") });
    await recalculateRange(employeeId, "2031-03-10", "2031-03-12");
    expect(await edit({ from: "2031-03-10", to: "2031-03-11" })).toMatchObject({ success: true });
    expect([await dayStatus("2031-03-11"), await dayStatus("2031-03-12")]).toEqual(["leave", undefined]);
    expect(await deleteLeave(ID)).toMatchObject({ success: true });
    expect([await dayStatus("2031-03-10"), await dayStatus("2031-03-11")]).toEqual([undefined, undefined]);

    await save({ from: at("2026-11-19"), to: at("2026-11-20") });
    await recalculateRange(employeeId, "2026-11-19", "2026-11-20");
    expect(await edit({ from: "2026-11-19", to: "2026-11-19" })).toMatchObject({ success: true });
    expect([await dayStatus("2026-11-19"), await dayStatus("2026-11-20")]).toEqual(["leave", undefined]);
  }, 30_000);

  it("the admin can; a supervisor, an employee, and HR without the leaves grant can't", async () => {
    await save({ status: "pending", approvedBy: null });
    for (const who of [user({ role: "supervisor", permissions: ["leaves"] }), user({ role: "employee", employeeId }), user({ role: "hr", permissions: ["employees"] })]) {
      session = who;
      expect(await edit({ reason: "x" })).toEqual({ error: ar.validation.notAllowed });
    }
    expect((await saved()).reason).toBe("برد");
    session = user({ role: "admin" });
    expect(await edit({ type: "casual" })).toMatchObject({ success: true });
    expect(await saved()).toMatchObject({ type: "casual", status: "pending" });
  });

  it("an annual leave filed late can be extended, but not started earlier or made annual from another type", async () => {
    session = hr();
    const days = { type: "annual", from: "2026-11-16", to: "2026-11-18" };
    await save({ type: "annual", status: "pending", createdAt: at("2026-11-16") });
    expect(await edit(days)).toMatchObject({ success: true });
    expect(await saved()).toMatchObject({ type: "annual", to: at("2026-11-18") });
    expect(await edit({ ...days, from: "2026-11-15" })).toEqual({ error: ar.leaves.balance.errNotice });
    await cleanUp();
    await save({ createdAt: at("2026-11-16") });
    expect(await edit(days)).toEqual({ error: ar.leaves.balance.errNotice });
  });

  it("refuses a reversed range, a retired type, a permission and a rejected request", async () => {
    session = hr();
    await save();
    expect(await edit({ to: "2026-11-15" })).toMatchObject({ error: ar.validation.leaveRangeReversed });
    expect(await edit({ type: "excused_absence" })).toHaveProperty("error");
    for (const row of [{ type: "permission" }, { status: "rejected" }]) {
      await cleanUp();
      await save(row);
      expect(await edit({ to: "2026-11-18" })).toEqual({ error: ar.leaves.errNotEditable });
    }
  });

  it("an approved leave can't change days of a closed pay month, but its reason can still be corrected", async () => {
    await save({ from: at("2019-01-08"), to: at("2019-01-10") });
    await prisma.payrollPeriod.create({ data: { year: 2019, month: 1, label: "leave-edit-test", status: "closed" } });
    session = hr();
    const days = { from: "2019-01-08", to: "2019-01-10" };
    expect(await edit({ ...days, to: "2019-01-09" })).toEqual({ error: ar.leaves.errEditLockedPeriod });
    expect(await edit({ ...days, type: "casual" })).toEqual({ error: ar.leaves.errEditLockedPeriod });
    expect(await edit({ ...days, reason: "تصحيح" })).toMatchObject({ success: true });
    expect(await saved()).toMatchObject({ to: at("2019-01-10"), type: "sick", reason: "تصحيح" });
  });
});
