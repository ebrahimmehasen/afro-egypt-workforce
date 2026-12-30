import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { allowedNavPaths } from "@/lib/permissions";
import type { User } from "@/lib/types";

/**
 * «السلف» are requests: nothing is taken from pay while one is pending or after it is rejected; the admin or HR approves
 * it, may change the amount, and only the approved amount becomes a deduction.
 */
let session: User | null = null;
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ getSession: async () => session }));
vi.mock("@/lib/attendance-effects", () => ({ scheduleAttendanceEffects: () => {}, runAttendanceEffects: async () => ({ created: 0, updated: 0, removed: 0, periods: 0 }) }));

const { createAdvanceRequest, approveAdvanceRequest, moveAdvanceMonth, rejectAdvanceRequest } = await import("@/lib/actions/advance-requests");
const { createDeduction, updateDeduction, deleteDeduction } = await import("@/lib/actions/deductions");

const prisma = new PrismaClient();
const user = (over: Partial<User>): User => ({ id: "U", name: ACTOR, email: "u@x", role: "staff", permissions: [], ...over });
const ACTOR = "advance-requests-test";
let sampleDb = false;
let empA = "";
let empB = "";
try {
  sampleDb = Boolean(await prisma.user.findUnique({ where: { email: "hr@afroegypt.demo" } }));
  if (sampleDb) {
    const rows = await prisma.employee.findMany({ where: { deletedAt: null, status: "active", id: { startsWith: "EMP-" } }, orderBy: { id: "desc" }, take: 2, select: { id: true } });
    [empA, empB] = rows.map((r) => r.id);
  }
} catch {
  sampleDb = false;
}

// a month far ahead: approved now, its deduction is dated the month's first day (it starts on the 26th)
const MONTH = "2031-04";
const DAY = "2031-03-26";
const NEXT_MONTH = "2031-05";
const NEXT_DAY = "2031-04-26";
const LOCKED_MONTH = "2019-01";
const utc = (day: string) => new Date(`${day}T00:00:00.000Z`);
const admin = () => user({ id: "U-admin", role: "admin" });
const worker = (employeeId: string) => user({ id: "U-worker", role: "employee", employeeId });
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const ask = (employeeId: string, amount = "1000") => createAdvanceRequest({}, form({ employeeId, amount, reason: "ظرف طارئ" }));
const approve = (id: string, amount: string, payMonth = MONTH) => approveAdvanceRequest({}, form({ id, amount, payMonth }));
const move = (id: string, payMonth: string) => moveAdvanceMonth({}, form({ id, payMonth }));
const requestOf = () => prisma.advanceRequest.findFirstOrThrow({ where: { requestedBy: ACTOR } });
const advances = () => prisma.deduction.findMany({ where: { employeeId: empA, type: "advance", date: new Date(`${DAY}T00:00:00.000Z`) } });

async function cleanUp() {
  await prisma.deduction.deleteMany({ where: { type: "advance", date: { in: [utc(DAY), utc(NEXT_DAY)] } } });
  await prisma.advanceRequest.deleteMany({ where: { requestedBy: ACTOR } });
  await prisma.payrollPeriod.deleteMany({ where: { year: 2019, month: 1 } });
  await prisma.auditLogEntry.deleteMany({ where: { userName: ACTOR } });
}

afterAll(async () => {
  if (sampleDb) await cleanUp();
  await prisma.$disconnect();
});

describe("an employee can reach the requests page", () => {
  it("self-service accounts get «الطلبات»", () => {
    expect(allowedNavPaths(user({ role: "employee" }))).toContain("/requests");
  });
});

describe.skipIf(!sampleDb)("advance requests", () => {
  beforeEach(cleanUp);

  it("an employee asks for himself only; nothing is deducted while pending", async () => {
    session = worker(empA);
    expect(await ask(empB)).toHaveProperty("error");
    expect(await ask(empA)).toMatchObject({ success: true });
    expect(await requestOf()).toMatchObject({ employeeId: empA, requestedAmount: 1000, status: "pending", approvedAmount: null });
    expect(await advances()).toEqual([]);
  });

  it("the admin approves a smaller amount: one deduction of the approved amount only", async () => {
    session = worker(empA);
    await ask(empA);
    const { id } = await requestOf();
    session = admin();
    expect(await approve(id, "500")).toMatchObject({ success: true });
    expect(await requestOf()).toMatchObject({ status: "approved", requestedAmount: 1000, approvedAmount: 500 });
    expect((await advances()).map((d) => d.amount)).toEqual([500]);
    // deciding twice posts nothing more
    expect(await approve(id, "500")).toHaveProperty("error");
    expect(await advances()).toHaveLength(1);
  });

  it("two approvals at once post a single deduction", async () => {
    session = worker(empA);
    await ask(empA);
    const { id } = await requestOf();
    session = admin();
    await Promise.all([approve(id, "400"), approve(id, "600")]);
    expect(await advances()).toHaveLength(1);
  });

  it("a rejected request is never deducted", async () => {
    session = worker(empA);
    await ask(empA);
    const { id } = await requestOf();
    session = admin();
    expect(await rejectAdvanceRequest(id, "لا")).toMatchObject({ success: true });
    expect(await approve(id, "500")).toHaveProperty("error");
    expect(await advances()).toEqual([]);
  });

  it("neither the employee, a supervisor, nor HR deciding their own can approve", async () => {
    session = worker(empA);
    await ask(empA);
    const { id } = await requestOf();
    for (const who of [worker(empA), user({ role: "supervisor", permissions: ["deductions", "requests"] }), user({ role: "hr", permissions: ["deductions"], employeeId: empA })]) {
      session = who;
      expect(await approve(id, "500")).toHaveProperty("error");
    }
    expect(await advances()).toEqual([]);
  });

  it("is not dated into an approved or closed pay month", async () => {
    await prisma.payrollPeriod.create({ data: { label: "يناير 2019", year: 2019, month: 1, status: "closed" } });
    session = worker(empA);
    await ask(empA);
    const { id } = await requestOf();
    session = admin();
    expect(await approve(id, "500", LOCKED_MONTH)).toHaveProperty("error");
    expect(await requestOf()).toMatchObject({ status: "pending" });
  });

  it("the admin moves an approved advance to another open month; nobody else, and never into a settled one", async () => {
    session = worker(empA);
    await ask(empA);
    const { id } = await requestOf();
    session = admin();
    expect(await move(id, NEXT_MONTH)).toHaveProperty("error"); // still pending
    await approve(id, "500");
    session = user({ role: "hr", permissions: ["deductions", "requests"] });
    expect(await move(id, NEXT_MONTH)).toHaveProperty("error");
    session = admin();
    await prisma.payrollPeriod.create({ data: { label: "يناير 2019", year: 2019, month: 1, status: "approved" } });
    expect(await move(id, LOCKED_MONTH)).toHaveProperty("error");
    expect(await advances()).toHaveLength(1);

    expect(await move(id, NEXT_MONTH)).toMatchObject({ success: true });
    expect(await advances()).toEqual([]);
    const { deductionId, deductionDate } = await requestOf();
    expect(deductionDate).toEqual(utc(NEXT_DAY));
    expect(await prisma.deduction.findUniqueOrThrow({ where: { id: deductionId! } })).toMatchObject({ amount: 500, date: utc(NEXT_DAY) });
  });

  it("an advance can no longer be typed straight into deductions, and only the admin changes an approved one", async () => {
    session = admin();
    expect(await createDeduction({}, form({ employeeId: empA, type: "advance", amount: "50", date: DAY, reason: "يدوي" }))).toHaveProperty("error");
    session = worker(empA);
    await ask(empA);
    const { id } = await requestOf();
    session = admin();
    await approve(id, "500");
    const [posted] = await advances();
    session = user({ role: "hr", permissions: ["deductions"] });
    expect(await updateDeduction({}, form({ id: posted.id, type: "advance", amount: "900", date: DAY, reason: "تعديل" }))).toHaveProperty("error");
    expect(await deleteDeduction(posted.id)).toHaveProperty("error");
    expect((await advances()).map((d) => d.amount)).toEqual([500]);
  });
});
