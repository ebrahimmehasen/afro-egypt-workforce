import { describe, expect, it } from "vitest";
import { type GrantHolder, assignableRanks, canManageAccount, cascadeRevoke, grantableKeys, managesPermissions, nextGrants, rankForRole, rankOf, resolvePayHidden } from "@/lib/org-rank";
import { allowedNavPaths, canAccess, canFileBonuses, hasPermission, PERMISSION_KEYS } from "@/lib/permissions";
import { seesPay, viewerScope } from "@/lib/scope";
import { employeeFieldVisibility } from "@/lib/department-head/access";
import { buildOrgChart, matchesSearch } from "@/lib/org-chart";
import type { Department, Employee, User } from "@/lib/types";

// The company structure, layered permissions and hiding pay (owner, 23 Dec 2026).

const acct = (id: string, role: User["role"], orgRank: User["orgRank"] = null, permissions: string[] = []) => ({ id, name: id, role, orgRank, permissions });
const owner = acct("owner", "admin", "owner");
const owner2 = acct("owner2", "admin", "owner");
const exec = acct("exec", "hr", "executive", ["employees", "leaves", "payroll"]);
const manager = acct("mgr", "staff", "department_manager", ["employees", "leaves"]);
const manager2 = acct("mgr2", "staff", "department_manager", ["leaves"]);
const sup = acct("sup", "supervisor", "department_supervisor", ["leaves"]);
const clerk = acct("clerk", "hr", "employee", ["leaves"]);

describe("ranks", () => {
  it("every system admin is an owner, whatever is stored; no rank reads as an employee", () => {
    expect(rankOf({ role: "admin", orgRank: "employee" })).toBe("owner");
    expect(rankOf({ role: "hr", orgRank: null })).toBe("employee");
    expect(rankOf({ role: "hr", orgRank: "owner" })).toBe("employee");
    expect(rankForRole("admin")).toBe("owner");
    expect(rankForRole("supervisor")).toBe("department_supervisor");
    expect(rankForRole("hr", "executive")).toBe("executive");
  });

  it("only a higher rank manages an account: never oneself, a peer, anyone above, or an owner", () => {
    expect(canManageAccount(owner, exec)).toBe(true);
    expect(canManageAccount(exec, manager)).toBe(true);
    expect(canManageAccount(manager, sup)).toBe(true);
    expect(canManageAccount(manager, manager2)).toBe(false); // peer
    expect(canManageAccount(manager, exec)).toBe(false); // above
    expect(canManageAccount(exec, exec)).toBe(false); // himself
    expect(canManageAccount(owner, owner2)).toBe(false); // owners are fixed
    expect(canManageAccount(sup, clerk)).toBe(false); // a supervisor manages nobody's permissions
    expect(managesPermissions(sup)).toBe(false);
    expect(managesPermissions(manager)).toBe(true);
  });

  it("nobody gives a rank at or above his own; the owner rank comes only with the admin role", () => {
    expect(assignableRanks(owner)).toEqual(["executive", "department_manager", "department_supervisor", "employee"]);
    expect(assignableRanks(manager)).toEqual(["department_supervisor", "employee"]);
  });

  it("a permission is given only by someone who holds it", () => {
    expect(grantableKeys(owner, PERMISSION_KEYS)).toEqual(PERMISSION_KEYS);
    expect(grantableKeys(manager, PERMISSION_KEYS)).toEqual(["employees", "leaves"]);
  });
});

describe("taking a permission away goes down the line", () => {
  const holders: GrantHolder[] = [
    { id: "mgr", name: "مدير", permissions: ["leaves", "employees"], grants: { leaves: "exec", employees: "exec" } },
    { id: "sup", name: "مشرف", permissions: ["leaves"], grants: { leaves: "mgr" } },
    { id: "clerk", name: "موظف", permissions: ["leaves"], grants: { leaves: "sup" } },
    { id: "other", name: "تاني", permissions: ["leaves"], grants: { leaves: "owner" } },
  ];

  it("revoking from the manager takes it from the supervisor he gave it to, and from whoever that one gave it to", () => {
    expect(cascadeRevoke(holders, "mgr", ["leaves"])).toEqual([
      { id: "sup", name: "مشرف", keys: ["leaves"] },
      { id: "clerk", name: "موظف", keys: ["leaves"] },
    ]);
  });

  it("someone who got it from elsewhere keeps it; a key not revoked stays", () => {
    expect(cascadeRevoke(holders, "mgr", ["employees"])).toEqual([]);
    expect(cascadeRevoke(holders, "clerk", ["leaves"])).toEqual([]);
  });

  it("records who gave each permission, keeping the first giver of one that stays", () => {
    expect(nextGrants({ leaves: "owner" }, ["leaves"], ["leaves", "employees"], "mgr")).toEqual({ leaves: "owner", employees: "mgr" });
  });
});

describe("hiding employees' pay", () => {
  it("the person's own setting wins over the rank's; never for an owner", () => {
    expect(resolvePayHidden({ role: "hr", orgRank: "executive", hidePay: null }, { executive: true })).toBe(true);
    expect(resolvePayHidden({ role: "hr", orgRank: "executive", hidePay: false }, { executive: true })).toBe(false);
    expect(resolvePayHidden({ role: "hr", orgRank: "employee", hidePay: true }, {})).toBe(true);
    expect(resolvePayHidden({ role: "admin", orgRank: "owner", hidePay: true }, { owner: true })).toBe(false);
  });

  const hrPayroll: User = { id: "h", name: "h", email: "h@x", role: "hr", permissions: ["payroll", "workforce_cost", "employees", "reports"], departmentIds: [] };
  const hidden: User = { ...hrPayroll, payHidden: true };

  it("an account with pay hidden loses the money pages even when granted them", () => {
    expect(hasPermission(hrPayroll, "payroll")).toBe(true);
    expect(hasPermission(hidden, "payroll")).toBe(false);
    expect(hasPermission(hidden, "workforce_cost")).toBe(false);
    expect(hasPermission(hidden, "employees")).toBe(true);
    expect(canAccess(hidden, "/payroll")).toBe(false);
    expect(canAccess(hidden, "/workforce-cost")).toBe(false);
    expect(allowedNavPaths(hidden)).not.toContain("/bonuses");
    expect(canFileBonuses(hidden)).toBe(false);
  });

  it("every page reading the scope or the field rules sees no pay", () => {
    const emps = [{ id: "E1", departmentId: "D1" }];
    expect(seesPay(viewerScope(hrPayroll, emps))).toBe(true);
    expect(seesPay(viewerScope(hidden, emps))).toBe(false);
    expect(employeeFieldVisibility(hidden).showPay).toBe(false);
    const head: User = { id: "s", name: "s", email: "s@x", role: "supervisor", permissions: ["leaves"], departmentIds: ["D1"], headAccess: { canViewPay: true }, payHidden: true };
    expect(seesPay(viewerScope(head, emps))).toBe(false);
    expect(employeeFieldVisibility(head).showPay).toBe(false);
  });

  it("an employee's own payslip stays his (self-service is not a granted page)", () => {
    const self: User = { id: "e", name: "e", email: "e@x", role: "employee", permissions: [], payHidden: true };
    expect(canAccess(self, "/payroll")).toBe(true);
  });
});

describe("the tree", () => {
  const emp = (id: string, departmentId: string, extra: Partial<Employee> = {}) =>
    ({ id, name: `م ${id}`, employeeNumber: `N-${id}`, departmentId, jobTitle: "عامل", status: "active", basicSalary: 9999, ...extra }) as Employee;
  const employees = [emp("A", "D1"), emp("B", "D1"), emp("C", "D2"), emp("S", "D1", { jobTitle: "رئيس قسم" }), emp("X", "GONE"), emp("T", "D2", { status: "terminated" })];
  const departments: Department[] = [
    { id: "D1", name: "التنجيد" },
    { id: "D2", name: "الدهانات", managerId: "T" },
    { id: "D3", name: "النقل" },
  ];
  const accounts = [
    { id: "u1", name: "Eng. Zakaria", role: "admin" as const, orgRank: "owner" as const, active: true, employeeId: null },
    { id: "u2", name: "سامح", role: "supervisor" as const, orgRank: "department_supervisor" as const, active: true, employeeId: "S" },
  ];
  const chart = buildOrgChart({ accounts, employees, departments, supervisors: new Map([["D1", ["S"]]]), scope: { all: true } });

  it("owners on top, the executive seat vacant, supervisors under a vacant manager", () => {
    expect(chart.owners.map((o) => o.name)).toEqual(["Eng. Zakaria"]);
    expect(chart.executives).toEqual([]);
    const d1 = chart.departments.find((d) => d.id === "D1")!;
    expect(d1.manager).toBeNull();
    expect(d1.supervisors.map((s) => s.id)).toEqual(["S"]);
    expect(d1.employees.map((e) => e.id).sort()).toEqual(["A", "B"]);
  });

  it("a manager who left is a vacant seat; an empty department still shows; a lost department's people are unassigned", () => {
    expect(chart.departments.find((d) => d.id === "D2")!.manager).toBeNull();
    expect(chart.departments.some((d) => d.id === "D3")).toBe(true);
    expect(chart.unassigned.map((p) => p.id)).toEqual(["X"]);
  });

  it("never carries pay", () => {
    expect(JSON.stringify(chart)).not.toMatch(/9999|basicSalary|salary/i);
  });

  it("a scoped viewer gets only the departments he reaches", () => {
    const scoped = buildOrgChart({ accounts, employees, departments, supervisors: new Map([["D1", ["S"]]]), scope: { all: false, ids: new Set(["A", "B", "S"]) } });
    expect(scoped.departments.map((d) => d.id)).toEqual(["D1"]);
    expect(scoped.unassigned).toEqual([]);
  });

  it("search folds Arabic letter forms", () => {
    expect(matchesSearch({ id: "1", name: "أحمد" }, "احمد")).toBe(true);
    expect(matchesSearch({ id: "1", name: "سامح", jobTitle: "رئيس قسم التنجيد" }, "التنجيد")).toBe(true);
    expect(matchesSearch({ id: "1", name: "سامح" }, "")).toBe(false);
  });
});

describe("the department report with pay hidden", () => {
  it("leaves out every money section, even for an account granted all of them", async () => {
    const { reportSections } = await import("@/lib/department-report");
    const user = { role: "hr" as const, permissions: ["overtime", "deductions", "payroll", "workforce_cost", "requests", "employees"] };
    expect(reportSections(user)).toMatchObject({ overtime: true, deductions: true, payroll: true, cost: true });
    expect(reportSections({ ...user, payHidden: true })).toEqual({ overtime: false, deductions: false, payroll: false, cost: false, requests: true, documents: true });
  });
});

describe("one's own pay stays visible", () => {
  it("an employee account under a hidden rank keeps its own pay scope", () => {
    const self: User = { id: "e", name: "e", email: "e@x", role: "employee", permissions: [], employeeId: "E1", payHidden: true };
    const scope = viewerScope(self, [{ id: "E1", departmentId: "D1" }, { id: "E2", departmentId: "D1" }]);
    expect(seesPay(scope)).toBe(true);
    expect(scope.all).toBe(false);
  });
});
