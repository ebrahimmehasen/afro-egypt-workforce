import { describe, expect, it } from "vitest";
import { canUseCaseProof, canUseDepartment, caseProofDepartments } from "@/lib/case-proof/audience";
import { allowedNavPaths, isSelfService } from "@/lib/permissions";
import type { HeadAccessSettings, Role } from "@/lib/types";

/** «إثبات الحالة» is a permission the admin can give to any account, not only a department head. */
const who = (role: Role, departmentIds: string[] = [], headAccess: HeadAccessSettings | null = null) => ({ role, departmentIds, headAccess, permissions: [] as string[] });
const grant = { caseProofGrant: true };

describe("case proof as a permission", () => {
  it("nobody gets it without the grant (the admin and department heads as before)", () => {
    for (const role of ["hr", "staff", "employee"] as Role[]) expect(canUseCaseProof(who(role, ["d1"]))).toBe(false);
    expect(canUseCaseProof(who("admin"))).toBe(true);
    expect(canUseCaseProof(who("supervisor", ["d1"]))).toBe(true);
    expect(canUseCaseProof(who("supervisor", ["d1"], { canRaiseCaseProof: false }))).toBe(false);
    // the grant is the permission itself: no department needed
    expect(canUseCaseProof(who("supervisor", [], grant))).toBe(true);
  });

  it("the grant opens the page to HR, staff and an employee, for any employee of the company (owner, 12 Dec)", () => {
    for (const role of ["hr", "staff", "employee"] as Role[]) {
      const user = who(role, ["d1"], grant);
      expect(canUseCaseProof(user)).toBe(true);
      expect(allowedNavPaths(user)).toContain("/case-proof");
      expect(caseProofDepartments(user)).toBeNull();
      expect(canUseDepartment(user, "d2")).toBe(true);
    }
  });

  it("with no department listed, every granted account still reaches every employee", () => {
    for (const role of ["hr", "staff", "employee"] as Role[]) {
      expect(canUseCaseProof(who(role, [], grant))).toBe(true);
      expect(caseProofDepartments(who(role, [], grant))).toBeNull();
    }
  });

  it("does not take an account out of self-service, so it keeps its own leaves and payslip", () => {
    const user = who("employee", ["d1"], grant);
    expect(isSelfService(user)).toBe(true);
    expect(allowedNavPaths(user)).toEqual(expect.arrayContaining(["/leaves", "/payroll", "/case-proof"]));
    expect(isSelfService(who("staff", [], grant))).toBe(true);
  });
});
