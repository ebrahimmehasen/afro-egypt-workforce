import { beforeEach, describe, expect, it, vi } from "vitest";
import { ar } from "@/lib/i18n/dictionaries/ar";
import type { User } from "@/lib/types";

/**
 * A supervisor never deletes a leave or a deduction. These call the real server actions with a faked session and
 * database. Everyone else keeps what they had: leave deletion is the admin's alone, and a deduction delete by a
 * non-admin account still waits for the admin as a change request.
 */
let session: User | null = null;
let directEdit = false;
let advanceDeduction = false;
const calls = { leaveDelete: 0, deductionDelete: 0, changeRequests: 0 };

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ getSession: async () => session }));
vi.mock("@/lib/attendance-effects", () => ({ scheduleAttendanceEffects: () => {} }));
vi.mock("@/lib/attendance-service", () => ({ recalculateRange: async () => {} }));
vi.mock("@/lib/sms/queue-approval", () => ({ queueApprovalSms: async () => {} }));
vi.mock("@/lib/scope", () => ({ canViewEmployee: async () => true }));
vi.mock("@/lib/audit", () => ({
  recordChangeAs: async (_actor: string, _meta: unknown, run: (tx: unknown) => Promise<unknown>) =>
    run({
      leave: { delete: async () => void calls.leaveDelete++ },
      deduction: { delete: async () => void calls.deductionDelete++, update: async () => void calls.deductionDelete++ },
    }),
  writeAudit: async () => {},
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    leave: { findUnique: async () => ({ id: "L1", employeeId: "E1", type: "annual", status: "pending", from: new Date("2030-01-01"), to: new Date("2030-01-02"), employee: { employeeNumber: "PROD-001" } }) },
    deduction: { findUnique: async () => ({ id: "D1", employeeId: "E1", type: advanceDeduction ? "advance" : "penalty", amount: 100, systemKey: null }) },
    advanceRequest: { findUnique: async () => ({ id: "A1" }) },
    user: { findUnique: async () => ({ directEdit, active: true }) },
    changeRequest: { create: async () => void calls.changeRequests++ },
  },
}));

const { deleteLeave } = await import("@/lib/actions/leaves");
const { deleteDeduction } = await import("@/lib/actions/deductions");

const account = (role: User["role"], extra: Partial<User> = {}): User => ({ id: `U-${role}`, name: `test-${role}`, email: `${role}@x`, role, permissions: ["leaves", "deductions"] as User["permissions"], ...extra });
const supervisor = () => account("supervisor", { departmentIds: ["d1"] });

beforeEach(() => {
  session = null;
  directEdit = false;
  advanceDeduction = false;
  calls.leaveDelete = calls.deductionDelete = calls.changeRequests = 0;
});

describe("a supervisor cannot delete", () => {
  it("not a leave", async () => {
    session = supervisor();
    expect(await deleteLeave("L1")).toEqual({ error: ar.validation.notAllowed });
    expect(calls.leaveDelete).toBe(0);
  });

  it("not a deduction, with or without direct edit: nothing deleted and no request filed", async () => {
    session = supervisor();
    for (const direct of [false, true]) {
      directEdit = direct;
      expect(await deleteDeduction("D1")).toEqual({ error: ar.validation.deleteNotSupervisor });
    }
    expect(calls.deductionDelete + calls.changeRequests).toBe(0);
  });
});

describe("everyone else is as before", () => {
  it("the admin deletes both, an advance deduction included", async () => {
    session = account("admin", { permissions: [] });
    expect(await deleteLeave("L1")).toMatchObject({ success: true });
    expect(await deleteDeduction("D1")).toMatchObject({ success: true });
    advanceDeduction = true;
    expect(await deleteDeduction("D1")).toMatchObject({ success: true });
    expect([calls.leaveDelete, calls.deductionDelete]).toEqual([1, 2]);
  });

  it("HR still cannot delete a leave, and HR's deduction delete still waits for the admin", async () => {
    session = account("hr");
    expect(await deleteLeave("L1")).toEqual({ error: ar.validation.notAllowed });
    await deleteDeduction("D1");
    expect([calls.leaveDelete, calls.deductionDelete, calls.changeRequests]).toEqual([0, 0, 1]);
    advanceDeduction = true;
    expect(await deleteDeduction("D1")).toEqual({ error: ar.validation.advanceLocked });
  });
});
