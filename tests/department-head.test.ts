import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { User } from "@/lib/types";
import {
  resolveHeadAccess,
  hrViewCaseProofs,
  employeeFieldVisibility,
} from "@/lib/department-head/access";
import { HEAD_BASIC_FIELD_KEYS } from "@/lib/department-head/config";
import { canUseCaseProof, canViewCaseProofNav, hrCaseProofDepartments } from "@/lib/case-proof/audience";
import { canApprove, canReviewRequest, allowedNavPaths } from "@/lib/permissions";

// ---------------------------------------------------------------------------------------------------------
// Pure logic: defaults, each switch on/off, department scope, approval refusal helpers. No database.
// ---------------------------------------------------------------------------------------------------------

describe("resolveHeadAccess: defaults preserve today's behaviour", () => {
  it("a supervisor with no headAccess at all gets every default", () => {
    const access = resolveHeadAccess({ headAccess: null });
    expect(access).toEqual({
      canRaiseCaseProof: true,
      canViewEmployees: true,
      canViewPay: false,
      canViewAttendance: true,
      employeeDataLevel: "full",
      basicFields: [],
    });
  });

  it("each switch can be set independently, unknown basicFields entries are dropped", () => {
    const access = resolveHeadAccess({
      headAccess: { canRaiseCaseProof: false, canViewPay: true, canViewAttendance: false, employeeDataLevel: "basic", basicFields: ["department", "bogus", "status"] },
    });
    expect(access).toEqual({ canRaiseCaseProof: false, canViewEmployees: true, canViewPay: true, canViewAttendance: false, employeeDataLevel: "basic", basicFields: ["department", "status"] });
  });

  it("every field on the fixed list round-trips", () => {
    const access = resolveHeadAccess({ headAccess: { employeeDataLevel: "basic", basicFields: [...HEAD_BASIC_FIELD_KEYS] } });
    expect(access.basicFields).toEqual([...HEAD_BASIC_FIELD_KEYS]);
  });
});

describe("hrViewCaseProofs: default ON for HR, irrelevant for every other role", () => {
  it("defaults true for hr with no headAccess", () => {
    expect(hrViewCaseProofs({ role: "hr", headAccess: null })).toBe(true);
  });
  it("off when the admin switches it off", () => {
    expect(hrViewCaseProofs({ role: "hr", headAccess: { hrViewCaseProofs: false } })).toBe(false);
  });
  it("always false for a non-hr role, even if the JSON claims otherwise", () => {
    expect(hrViewCaseProofs({ role: "supervisor", headAccess: { hrViewCaseProofs: true } })).toBe(false);
    expect(hrViewCaseProofs({ role: "admin", headAccess: { hrViewCaseProofs: true } })).toBe(false);
  });
});

describe("canUseCaseProof / canViewCaseProofNav: the raise switch and the HR read-only switch", () => {
  const sup = (over: Partial<User> = {}): User => ({ id: "u1", name: "x", email: "x@x", role: "supervisor", departmentIds: ["d1"], ...over });

  it("a supervisor with a department keeps today's behaviour (default ON)", () => {
    expect(canUseCaseProof(sup())).toBe(true);
  });
  it("switched off: hides raising entirely, even with a department", () => {
    expect(canUseCaseProof(sup({ headAccess: { canRaiseCaseProof: false } }))).toBe(false);
  });
  it("no department needed: the switch alone decides", () => {
    expect(canUseCaseProof(sup({ departmentIds: [], headAccess: { canRaiseCaseProof: true } }))).toBe(true);
    expect(canUseCaseProof(sup({ departmentIds: [], headAccess: { canRaiseCaseProof: false } }))).toBe(false);
  });
  it("admin: always true, HR alone (no switch): never raises", () => {
    const theAdmin: User = { id: "a", name: "a", email: "a", role: "admin" };
    const plainHr: User = { id: "h", name: "h", email: "h", role: "hr", departmentIds: [] };
    expect(canUseCaseProof(theAdmin)).toBe(true);
    expect(canUseCaseProof(plainHr)).toBe(false);
  });

  it("canViewCaseProofNav: HR reaches the nav only with its own switch on", () => {
    const hrOn: User = { id: "h", name: "h", email: "h", role: "hr", departmentIds: [] };
    const hrOff: User = { id: "h2", name: "h2", email: "h2", role: "hr", departmentIds: [], headAccess: { hrViewCaseProofs: false } };
    expect(canViewCaseProofNav(hrOn)).toBe(true);
    expect(canViewCaseProofNav(hrOff)).toBe(false);
    expect(allowedNavPaths(hrOn)).toContain("/case-proof");
    expect(allowedNavPaths(hrOff)).not.toContain("/case-proof");
  });

  it("a supervisor who raises still reaches the nav; one who can't raise and isn't hr doesn't", () => {
    expect(allowedNavPaths(sup())).toContain("/case-proof");
    expect(allowedNavPaths(sup({ headAccess: { canRaiseCaseProof: false } }))).not.toContain("/case-proof");
  });
});

describe("hrCaseProofDepartments: company-wide convention, empty when the switch is off", () => {
  it("empty departmentIds means company-wide (null)", () => {
    expect(hrCaseProofDepartments({ role: "hr", departmentIds: [] })).toBeNull();
  });
  it("HR reviews the whole company, whatever departments are on the account", () => {
    expect(hrCaseProofDepartments({ role: "hr", departmentIds: ["d1", "d2"] })).toBeNull();
  });
  it("[] (no access) when the switch is off, or the role isn't hr", () => {
    expect(hrCaseProofDepartments({ role: "hr", departmentIds: [], headAccess: { hrViewCaseProofs: false } })).toEqual([]);
    expect(hrCaseProofDepartments({ role: "admin", departmentIds: [] })).toEqual([]);
  });
});

describe("employeeFieldVisibility: unrestricted for every role but a department head", () => {
  it("admin/hr/employee: always every field, regardless of any headAccess JSON", () => {
    for (const role of ["admin", "hr", "employee", "staff"] as const) {
      expect(employeeFieldVisibility({ role, headAccess: { employeeDataLevel: "basic", canViewPay: false } })).toEqual({
        showDepartment: true, showJobTitle: true, showShift: true, showHireDate: true, showStatus: true,
        showPhone: true, showPersonalSection: true, showPay: true, showAttendance: true,
      });
    }
  });

  it("a supervisor with no headAccess: full level, pay off (new default), attendance on (today's default)", () => {
    const v = employeeFieldVisibility({ role: "supervisor", headAccess: null });
    expect(v).toMatchObject({ showDepartment: true, showJobTitle: true, showShift: true, showPersonalSection: true, showPay: false, showAttendance: true });
  });

  it("basic level with only two fields chosen: just those two, shift and the personal section always hidden, pay/attendance follow their own switches", () => {
    const v = employeeFieldVisibility({
      role: "supervisor",
      headAccess: { employeeDataLevel: "basic", basicFields: ["department", "status"], canViewPay: true, canViewAttendance: false },
    });
    expect(v).toEqual({
      showDepartment: true, showJobTitle: false, showShift: false, showHireDate: false, showStatus: true,
      showPhone: false, showPersonalSection: false, showPay: true, showAttendance: false,
    });
  });
});

describe("heads approve nothing: canApprove / canReviewRequest structurally exclude supervisor", () => {
  const sup: User = { id: "s", name: "s", email: "s", role: "supervisor", departmentIds: ["d1"], permissions: ["leaves", "deductions", "overtime", "requests"] };
  it("never approves a leave or a deduction, however many pages it was granted", () => {
    expect(canApprove(sup, "leaves")).toBe(false);
    expect(canApprove(sup, "deductions")).toBe(false);
    expect(canApprove(sup, "requests")).toBe(false);
  });
  it("never reviews a pending change request", () => {
    expect(canReviewRequest(sup, "leaves.decide")).toBe(false);
    expect(canReviewRequest(sup, "deductions.create")).toBe(false);
  });
  it("admin and hr (with the grant) are unaffected", () => {
    const admin: User = { id: "a", name: "a", email: "a", role: "admin" };
    const hrUser: User = { id: "h", name: "h", email: "h", role: "hr", permissions: ["leaves", "deductions"] };
    expect(canApprove(admin, "leaves")).toBe(true);
    expect(canApprove(hrUser, "leaves")).toBe(true);
    expect(canReviewRequest(hrUser, "deductions.create")).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------
// DB-backed: case-proof raise/visibility flow, overtime-decide refusal, updateUserPermissions persistence.
// ---------------------------------------------------------------------------------------------------------

let session: User | null = null;
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ getSession: async () => session }));
vi.mock("@/lib/case-proof/ai-draft", () => ({ requestCaseSetDraft: async () => ({ ok: false, reason: "not_configured" }) }));

const { saveCaseProof, discardCaseProof } = await import("@/lib/actions/case-proof");
const { POST: upload } = await import("@/app/api/case-proof/route");
const { loadCaseProofs, loadCaseProof } = await import("@/lib/case-proof/data");
const { decideOvertime } = await import("@/lib/actions/overtime");
const { updateUserPermissions } = await import("@/lib/actions/permissions");

const prisma = new PrismaClient();
let hasDb = false;
try {
  hasDb = (await prisma.caseProof.count()) >= 0;
} catch {
  hasDb = false;
}

const TAG = "ZZ-DH";
const ACTOR = `${TAG} actor`;
let deptA = "";
let deptB = "";
let empA = "";
let empB = "";
const createdUserIds: string[] = [];

let uid = 0;
const mk = (over: Partial<User>): User => ({ id: `${TAG}-u${++uid}`, name: ACTOR, email: `${TAG}${uid}@x`, role: "admin", permissions: [], ...over });
const admin = () => mk({ role: "admin" });
const supA = (headAccess: User["headAccess"] = undefined) => mk({ role: "supervisor", departmentIds: [deptA], headAccess });
const hrUser = (headAccess: User["headAccess"] = undefined) => mk({ role: "hr", departmentIds: [], headAccess });

const png = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const request = (fields: Record<string, string | string[]>, file: { bytes: Uint8Array; type: string }) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const one of Array.isArray(v) ? v : [v]) form.append(k, one);
  form.set("photo", new File([file.bytes as BlobPart], "problem.png", { type: file.type }));
  return new Request("http://localhost/api/case-proof", { method: "POST", body: form }) as never;
};
const post = (who: User, employeeId: string) => {
  session = who;
  return upload(request({ employeeId }, { bytes: png(), type: "image/png" }));
};
const saveForm = (text: string) => {
  const f = new FormData();
  f.set("text", text);
  return f;
};

async function cleanup() {
  const rows = await prisma.caseProof.findMany({ where: { createdByName: ACTOR } });
  for (const r of rows) {
    await import("@/lib/case-proof/files").then(({ CASE_PROOF_STORAGE_ROOT }) =>
      import("node:fs/promises").then((fs) => fs.unlink(`${CASE_PROOF_STORAGE_ROOT}/${r.photoKey}`).catch(() => undefined)),
    );
  }
  await prisma.caseProof.deleteMany({ where: { createdByName: ACTOR } });
  await prisma.auditLogEntry.deleteMany({ where: { userName: ACTOR } });
  await prisma.overtime.deleteMany({ where: { employeeId: { in: [empA, empB].filter(Boolean) } } });
  for (const id of createdUserIds) await prisma.user.delete({ where: { id } }).catch(() => undefined);
  await prisma.employee.deleteMany({ where: { employeeNumber: { startsWith: TAG } } });
  await prisma.department.deleteMany({ where: { name: { startsWith: TAG } } });
}

beforeAll(async () => {
  if (!hasDb) return;
  await cleanup();
  const shift = await prisma.shift.findFirst() ?? (await prisma.shift.create({ data: { name: `${TAG} Shift`, startTime: "08:00", endTime: "16:00", workDays: [0, 1, 2, 3, 4] } }));
  deptA = (await prisma.department.create({ data: { name: `${TAG} A` } })).id;
  deptB = (await prisma.department.create({ data: { name: `${TAG} B` } })).id;
  const employee = (n: string, departmentId: string) =>
    prisma.employee
      .create({ data: { employeeNumber: `${TAG}-${n}`, name: `${TAG} Employee ${n}`, departmentId, jobTitle: "x", hireDate: new Date("2018-01-01"), shiftId: shift.id, basicSalary: 6000 } })
      .then((e) => e.id);
  empA = await employee("A", deptA);
  empB = await employee("B", deptB);
});

afterAll(async () => {
  if (hasDb) await cleanup();
  await prisma.$disconnect();
});

beforeEach(() => {
  session = null;
});

describe.skipIf(!hasDb)("case-proof raise/visibility flow", () => {
  it("a department head's first save raises the case; admin and HR (with the switch) see it read-only; another HR account without the switch does not", async () => {
    const head = supA();
    const up = await post(head, empA);
    expect(up.status).toBe(200);
    const { id } = (await up.json()) as { id: string };

    session = head;
    const saved = await saveCaseProof({}, (() => {
      const f = saveForm("مشكلة واضحة في الحضور");
      f.set("id", id);
      return f;
    })());
    expect(saved.success).toBe(true);
    const raw = await prisma.caseProof.findUniqueOrThrow({ where: { id } });
    expect(raw.status).toBe("raised");

    const theAdmin = admin();
    expect((await loadCaseProof(theAdmin, id))?.status).toBe("raised");

    const hrOn = hrUser();
    const seenByHr = await loadCaseProofs(hrOn);
    expect(seenByHr.some((c) => c.id === id)).toBe(true);

    const hrOff = hrUser({ hrViewCaseProofs: false });
    const seenByHrOff = await loadCaseProofs(hrOff);
    expect(seenByHrOff.some((c) => c.id === id)).toBe(false);

    // department scope: an HR account whose departments don't include deptA never sees it
    const hrScopedElsewhere = mk({ role: "hr", departmentIds: [deptB] });
    const seenByOtherDept = await loadCaseProofs(hrScopedElsewhere);
    expect(seenByOtherDept.some((c) => c.id === id)).toBe(false);

    // the same head editing again never reverts "raised" back to "saved"
    session = head;
    const editAgain = await saveCaseProof({}, (() => {
      const f = saveForm("تعديل من نفس الرئيس");
      f.set("id", id);
      return f;
    })());
    expect(editAgain.success).toBe(true);
    expect((await prisma.caseProof.findUniqueOrThrow({ where: { id } })).status).toBe("raised");
  });

  it("the admin's own first save stays 'saved', not 'raised'", async () => {
    const theAdmin = admin();
    const up = await post(theAdmin, empA);
    const { id } = (await up.json()) as { id: string };
    session = theAdmin;
    await saveCaseProof({}, (() => {
      const f = saveForm("حالة من الأدمن مباشرة");
      f.set("id", id);
      return f;
    })());
    expect((await prisma.caseProof.findUniqueOrThrow({ where: { id } })).status).toBe("saved");
  });

  it("switching off headCanRaiseCaseProof hides the raise entirely — the upload route refuses it", async () => {
    const head = supA({ canRaiseCaseProof: false });
    const res = await post(head, empA);
    expect(res.status).toBe(403);
  });

  it("a raised case can never be discarded, same rule as a saved one", async () => {
    const head = supA();
    const up = await post(head, empA);
    const { id } = (await up.json()) as { id: string };
    session = head;
    await saveCaseProof({}, (() => {
      const f = saveForm("xxx");
      f.set("id", id);
      return f;
    })());
    const res = await discardCaseProof(id);
    expect(res.error).toBeTruthy();
  });
});

describe.skipIf(!hasDb)("overtime.decide refuses a department head, even with direct edit", () => {
  it("a supervisor with directEdit and the overtime grant still can't decide", async () => {
    const user = await prisma.user.create({
      data: { name: ACTOR, email: `${TAG}-sup@x`, passwordHash: "x", role: "supervisor", departmentIds: [deptA], permissions: ["overtime"], directEdit: true },
    });
    createdUserIds.push(user.id);
    const ot = await prisma.overtime.create({ data: { id: `${TAG}-OT1`, employeeId: empA, date: new Date("2026-01-05T00:00:00.000Z"), hours: 2, hourlyRate: 50, amount: 100, status: "pending" } });
    session = { id: user.id, name: ACTOR, email: user.email, role: "supervisor", departmentIds: [deptA], permissions: ["overtime"] };
    const res = await decideOvertime(ot.id, "approved");
    expect(res.error).toBeTruthy();
    expect((await prisma.overtime.findUniqueOrThrow({ where: { id: ot.id } })).status).toBe("pending");
  });
});

describe.skipIf(!hasDb)("updateUserPermissions persists headAccess and writes the audit log", () => {
  it("saves the department-head switches and basic fields for a supervisor account", async () => {
    const user = await prisma.user.create({ data: { name: ACTOR, email: `${TAG}-sup2@x`, passwordHash: "x", role: "supervisor", departmentIds: [deptA] } });
    createdUserIds.push(user.id);
    session = { id: "admin-actor", name: ACTOR, email: "a@x", role: "admin" };

    const f = new FormData();
    f.set("id", user.id);
    f.set("active", "true");
    f.set("dept_" + deptA, "on");
    f.set("headCanViewPay", "on");
    f.set("headEmployeeDataLevel", "basic");
    f.set("headBasicField_department", "on");
    f.set("headBasicField_status", "on");
    // headCanRaiseCaseProof and headCanViewAttendance left unchecked: the form submits false for both
    const res = await updateUserPermissions({}, f);
    expect(res.success).toBe(true);

    const saved = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(saved.headAccess).toMatchObject({
      canRaiseCaseProof: false,
      canViewPay: true,
      canViewAttendance: false,
      employeeDataLevel: "basic",
      basicFields: ["department", "status"],
    });

    const entry = await prisma.auditLogEntry.findFirst({ where: { userName: ACTOR }, orderBy: { timestamp: "desc" } });
    expect(entry?.newValue).toContain("basic");
  });

  it("saves the HR view-case-proofs switch for an hr account", async () => {
    const user = await prisma.user.create({ data: { name: ACTOR, email: `${TAG}-hr2@x`, passwordHash: "x", role: "hr", departmentIds: [] } });
    createdUserIds.push(user.id);
    session = { id: "admin-actor", name: ACTOR, email: "a@x", role: "admin" };

    const f = new FormData();
    f.set("id", user.id);
    f.set("active", "true");
    // hrCanViewCaseProofs left unchecked → off
    const res = await updateUserPermissions({}, f);
    expect(res.success).toBe(true);
    const saved = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect((saved.headAccess as { hrViewCaseProofs?: boolean })?.hrViewCaseProofs).toBe(false);
  });
});

import { viewerScope, scopedSnapshot } from "@/lib/scope";
describe("head switches at the scope seam", () => {
  const emps = [{ id: "e1", departmentId: "d1" }, { id: "e2", departmentId: "d2" }];
  const head = (h: object) => ({ role: "supervisor", departmentIds: ["d1"], permissions: ["employees"], headAccess: h }) as never;
  it("defaults: sees own department, no pay, attendance on", () => {
    const s = viewerScope(head({}), emps);
    expect(s.flags).toEqual({ pay: false, attendance: true });
    expect(s.all === false && [...s.ids]).toEqual(["e1"]);
  });
  it("canViewEmployees off sees nobody", () => {
    const s = viewerScope(head({ canViewEmployees: false }), emps);
    expect(s.all === false && s.ids.size).toBe(0);
  });
  it("pay on lifts the flag, admin has no flags", () => {
    expect(viewerScope(head({ canViewPay: true }), emps).flags?.pay).toBe(true);
    expect(viewerScope({ role: "admin" } as never, emps).flags).toBeUndefined();
  });
  it("snapshot drops payroll when pay is off", () => {
    const db = { employees: [], payrollRecords: [{ employeeId: "e1" }], dailyAttendance: [{ employeeId: "e1" }] } as never;
    const out = scopedSnapshot({ all: true, flags: { pay: false, attendance: true } }, db) as never as { payrollRecords: unknown[]; dailyAttendance: unknown[] };
    expect(out.payrollRecords).toEqual([]);
    expect(out.dailyAttendance.length).toBe(1);
  });
});
