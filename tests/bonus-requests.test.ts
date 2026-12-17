import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { allowedNavPaths, canDecideBonuses, canFileBonuses } from "@/lib/permissions";
import { bonusRows } from "@/lib/bonus-requests";
import type { Allowance, User } from "@/lib/types";

/**
 * «المكافآت»: the system admin's bonus is in force at once; HR's waits for the system admin, "direct edit" or not, and until
 * he approves it (or after he rejects it) payroll knows nothing about it.
 */
let session: User | null = null;
let recalculations = 0;
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ getSession: async () => session }));
vi.mock("@/lib/attendance-effects", () => ({ scheduleAttendanceEffects: () => void recalculations++ }));

const { createBonus, decideBonus } = await import("@/lib/actions/bonus-requests");
const { createAllowance, deleteAllowance } = await import("@/lib/actions/allowances");
const { previewRecalculation } = await import("@/lib/payroll-recalc");
const { getNotifications } = await import("@/lib/notifications");

const prisma = new PrismaClient();
const ACTOR = "bonus-requests-test";
const YEAR = 2031;
const MONTH = 3;
const LABEL = "bonus-requests-test";
const user = (over: Partial<User>): User => ({ id: "U", name: ACTOR, email: "u@x", role: "staff", permissions: [], ...over });
const admin = () => user({ id: "U-bonus-admin", role: "admin" });
const hr = () => user({ id: "U-bonus-hr", role: "hr", permissions: ["employees"] });

let sampleDb = false;
let emp = "";
try {
  sampleDb = Boolean(await prisma.user.findUnique({ where: { email: "hr@afroegypt.demo" } }));
  if (sampleDb) emp = (await prisma.employee.findFirstOrThrow({ where: { deletedAt: null, status: "active", id: { startsWith: "EMP-" } }, orderBy: { id: "desc" } })).id;
} catch {
  sampleDb = false;
}

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const make = (amount = "750") => createBonus({}, form({ employeeId: emp, amount, year: String(YEAR), month: String(MONTH), reason: "شغل ممتاز" }));
const request = () => prisma.bonusRequest.findFirstOrThrow({ where: { requestedBy: ACTOR } });
const paid = () => prisma.allowance.findMany({ where: { employeeId: emp, type: "bonus", effectiveYear: YEAR, effectiveMonth: MONTH } });
const openPeriod = (status: "draft" | "approved" | "closed") => prisma.payrollPeriod.create({ data: { label: LABEL, year: YEAR, month: MONTH, status } });

async function cleanUp() {
  await prisma.allowance.deleteMany({ where: { type: "bonus", effectiveYear: YEAR, effectiveMonth: MONTH } });
  await prisma.bonusRequest.deleteMany({ where: { requestedBy: ACTOR } });
  await prisma.payrollPeriod.deleteMany({ where: { label: LABEL } });
  await prisma.auditLogEntry.deleteMany({ where: { OR: [{ userName: ACTOR }, { reason: LABEL }] } });
}

afterAll(async () => {
  if (sampleDb) await cleanUp();
  await prisma.$disconnect();
});

describe("who makes and who approves a bonus", () => {
  it("the admin and working HR accounts open the page; only the admin decides", () => {
    expect(allowedNavPaths(admin())).toContain("/bonuses");
    expect(allowedNavPaths(hr())).toContain("/bonuses");
    expect(canDecideBonuses(admin())).toBe(true);
    expect(canDecideBonuses(hr())).toBe(false);
  });

  it("supervisors, department managers, employees and HR accounts without any grant don't", () => {
    for (const who of [
      user({ role: "supervisor", permissions: ["deductions"] }),
      user({ role: "staff", permissions: ["deductions"] }),
      user({ role: "employee" }),
      user({ role: "hr", permissions: [] }),
    ]) {
      expect(canFileBonuses(who)).toBe(false);
      expect(allowedNavPaths(who)).not.toContain("/bonuses");
    }
  });
});

describe("the list", () => {
  const allowance = (id: string): Allowance => ({ id, employeeId: "E", type: "bonus", amount: 10, monthly: false, effectiveYear: 2026, effectiveMonth: 11 }) as Allowance;
  const stored = { id: "R", employeeId: "E", amount: 10, year: 2026, month: 11, reason: "x", status: "approved" as const, requestedBy: "HR", decidedBy: "A", decisionNote: null, allowanceId: "A1" };

  it("shows an approved bonus once, and one typed in before the page existed too", () => {
    expect(bonusRows([stored], [allowance("A1"), allowance("OLD")]).map((r) => [r.id, r.removed])).toEqual([["R", false], ["OLD", false]]);
  });

  it("marks an approved bonus whose allowance was deleted as removed", () => {
    expect(bonusRows([stored], [])).toMatchObject([{ id: "R", removed: true, allowanceId: null }]);
  });
});

describe.skipIf(!sampleDb)("bonuses", () => {
  beforeEach(async () => {
    recalculations = 0;
    await cleanUp();
  });

  it("the admin's is in force at once, for its month only", async () => {
    session = admin();
    expect(await make()).toMatchObject({ success: true });
    expect(await request()).toMatchObject({ status: "approved", decidedBy: ACTOR });
    expect(await paid()).toMatchObject([{ amount: 750, monthly: false }]);
    expect(recalculations).toBe(1);
  });

  it("HR's reaches the payslip only after the admin approves it", async () => {
    const period = await openPeriod("draft");
    // what payroll would pay, without writing records for everyone (other test files share this database)
    const net = async () => (await previewRecalculation(period.id)).find((c) => c.employeeId === emp)?.newNetSalary ?? 0;
    const before = await net();
    session = hr();
    expect(await make()).toMatchObject({ success: true });
    expect(recalculations).toBe(0);
    expect(await net()).toBe(before);

    const { id } = await request();
    expect(await decideBonus(id, "approved")).toHaveProperty("error"); // HR can't approve it
    expect(await paid()).toEqual([]);

    session = admin();
    expect(await decideBonus(id, "approved")).toMatchObject({ success: true });
    expect(await net()).toBe(before + 750);
  }, 60_000);

  it("HR with direct edit still waits", async () => {
    const account = await prisma.user.findUniqueOrThrow({ where: { email: "hr@afroegypt.demo" } });
    await prisma.user.update({ where: { id: account.id }, data: { directEdit: true } });
    try {
      session = { ...hr(), id: account.id };
      await make();
      expect(await request()).toMatchObject({ status: "pending" });
      expect(await paid()).toEqual([]);
    } finally {
      await prisma.user.update({ where: { id: account.id }, data: { directEdit: account.directEdit } });
    }
  });

  it("a rejected one is never paid, and can't be approved afterwards", async () => {
    session = hr();
    await make();
    const { id } = await request();
    session = admin();
    expect(await decideBonus(id, "rejected", "مش دلوقتي")).toMatchObject({ success: true });
    expect(await decideBonus(id, "approved")).toHaveProperty("error");
    expect(await request()).toMatchObject({ status: "rejected", decisionNote: "مش دلوقتي" });
    expect(await paid()).toEqual([]);
  });

  it("two approvals at once pay it once", async () => {
    session = hr();
    await make();
    const { id } = await request();
    session = admin();
    await Promise.all([decideBonus(id, "approved"), decideBonus(id, "approved")]);
    expect(await paid()).toHaveLength(1);
  });

  it("is refused for an approved or closed month, when made and when approved", async () => {
    session = hr();
    await make();
    const { id } = await request();
    for (const status of ["approved", "closed"] as const) {
      const period = await openPeriod(status);
      session = admin();
      expect(await make()).toHaveProperty("error");
      expect(await decideBonus(id, "approved")).toHaveProperty("error");
      await prisma.payrollPeriod.delete({ where: { id: period.id } });
    }
    expect(await request()).toMatchObject({ status: "pending" });
    expect(await paid()).toEqual([]);
  });

  it("the admin deletes an approved one, unless its month is closed", async () => {
    session = admin();
    await make();
    const [{ id }] = await paid();
    const period = await openPeriod("closed");
    expect(await deleteAllowance(id)).toHaveProperty("error");
    expect(await paid()).toHaveLength(1);
    await prisma.payrollPeriod.delete({ where: { id: period.id } });
    expect(await deleteAllowance(id)).toMatchObject({ success: true });
    expect(await paid()).toEqual([]);
  });

  it("can't be slipped in as an allowance, nor made by a supervisor", async () => {
    session = admin();
    expect(await createAllowance({}, form({ employeeId: emp, type: "bonus", amount: "100", effectiveYear: String(YEAR), effectiveMonth: String(MONTH) }))).toHaveProperty("error");
    session = user({ role: "supervisor", permissions: ["deductions"] });
    expect(await make()).toHaveProperty("error");
    expect(await paid()).toEqual([]);
  });

  it("notifies the admin while it waits, then HR of the decision", async () => {
    session = hr();
    await make();
    const { id } = await request();
    const has = async (who: User, key: string) => (await getNotifications(who)).items.some((n) => n.id === key);
    expect(await has(admin(), `bonus-pending-${id}`)).toBe(true);
    expect(await has(hr(), `bonus-pending-${id}`)).toBe(false);
    session = admin();
    await decideBonus(id, "approved");
    expect(await has(admin(), `bonus-pending-${id}`)).toBe(false);
    expect(await has(hr(), `bonus-decided-${id}-approved`)).toBe(true);
  }, 60_000);
});
