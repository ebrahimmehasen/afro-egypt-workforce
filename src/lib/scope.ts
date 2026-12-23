import { Employee, User } from "@/lib/types";
import { resolveHeadAccess } from "@/lib/department-head/access";
import { hasPermission, isSelfService } from "@/lib/permissions";
import { Store } from "@/lib/store";
import { prisma } from "@/lib/prisma";

/**
 * Row-level visibility — the single seam for "what may this user see?".
 *
 * `{ all: true }`  → the whole company (admin / hr).
 * `{ all: false }` → only employees whose id is in `ids` (a department-scoped
 *                    account sees its departments, a self-service account —
 *                    employee, or staff with no grants — sees only themselves).
 *
 * Every read entry point takes a `Scope` as its first argument, so a scoped
 * read cannot be forgotten. Build one with `viewerScope(user, employees)`.
 */
export type Scope = ({ all: true } | { all: false; ids: ReadonlySet<string> }) & {
  /** Department-head switches for pay and attendance (read only, see HeadAccess). Absent for everyone but a department head. */
  flags?: { pay: boolean; attendance: boolean };
};

export function viewerScope(user: User, allEmployees: Pick<Employee, "id" | "departmentId">[]): Scope {
  const base = baseScope(user, allEmployees);
  // pay hidden by the owner (rank or person): the same pay switch a department head has, turned off. It hides other
  // people's pay; an employee's own self-service scope is only himself, so it stays as it is.
  if (user.payHidden && user.role !== "supervisor" && !isSelfService(user)) return { ...base, flags: { pay: false, attendance: true } };
  if (user.role !== "supervisor") return base;
  // a department head: the per-account switches only narrow what he already reached, never widen it
  const head = resolveHeadAccess(user);
  const narrowed: Scope = head.canViewEmployees ? base : { all: false, ids: new Set() };
  return { ...narrowed, flags: { pay: head.canViewPay && !user.payHidden, attendance: head.canViewAttendance } };
}

function baseScope(user: User, allEmployees: Pick<Employee, "id" | "departmentId">[]): Scope {
  if (user.role === "admin") return { all: true };
  if (isSelfService(user)) {
    return user.employeeId ? { all: false, ids: new Set([user.employeeId]) } : { all: false, ids: new Set() };
  }
  // hr/supervisor "اداري" — scoped by the free department list an admin granted
  // via /permissions; an empty list means company-wide (the old hr default).
  const departmentIds = user.departmentIds ?? [];
  if (departmentIds.length === 0) return { all: true };
  const deptSet = new Set(departmentIds);
  const ids = allEmployees.filter((e) => deptSet.has(e.departmentId)).map((e) => e.id);
  return { all: false, ids: new Set(ids) };
}

export function inScope(scope: Scope, employeeId: string): boolean {
  return scope.all || scope.ids.has(employeeId);
}

/** The all-vs-scoped half of viewerScope, without loading employees. Write paths that only a company-wide account
 *  may use (managing departments) check this, so a department-scoped manager is refused on the server, not only
 *  in the UI: admin is company-wide, self-service never is, and for the rest an empty departmentIds is the old
 *  company-wide default exactly as in baseScope. */
export function isCompanyWideScope(user: User): boolean {
  if (user.role === "admin") return true;
  if (isSelfService(user)) return false;
  return (user.departmentIds ?? []).length === 0;
}

/**
 * Same rule as `viewerScope`, for a single employee id, without loading the
 * whole roster — for API routes (e.g. serving an uploaded file) that only
 * ever need one yes/no answer. Only hits the database when the caller is a
 * supervisor (to read the target's department).
 */
export async function canViewEmployee(user: User, employeeId: string): Promise<boolean> {
  if (user.role === "admin") return true;
  if (user.role === "supervisor" && !resolveHeadAccess(user).canViewEmployees) return false;
  if (isSelfService(user)) return user.employeeId === employeeId;
  const departmentIds = user.departmentIds ?? [];
  if (departmentIds.length === 0) return true; // company-wide اداري
  const target = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    select: { departmentId: true },
  });
  return target != null && departmentIds.includes(target.departmentId);
}

/** Narrow an employee list to the scope. */
/**
 * May this user link (or unlink) this employee to a fingerprint-device user? They need the device permission
 * AND the employee must be inside their scope — a department supervisor links only their own department.
 */
export async function canLinkDeviceEmployee(user: User, employeeId: string): Promise<boolean> {
  return hasPermission(user, "biometric_device") && (await canViewEmployee(user, employeeId));
}

export function employeesInScope(scope: Scope, employees: Employee[]): Employee[] {
  const list = scope.all ? employees : employees.filter((e) => scope.ids.has(e.id));
  return seesPay(scope) ? list : list.map(withoutPay);
}

/** Whether pay figures may reach this viewer at all: everyone but a department head without the pay switch. */
export function seesPay(scope: Scope): boolean {
  return !scope.flags || scope.flags.pay;
}

/** An employee without his pay (owner, 23 Dec: workers' pay never reaches a supervisor's browser). */
function withoutPay(e: Employee): Employee {
  return { ...e, basicSalary: 0, dailyRate: undefined, allowances: 0 };
}

/** Narrow any list of employee-keyed rows to the scope. */
export function rowsInScope<T extends { employeeId: string }>(scope: Scope, rows: T[]): T[] {
  return scope.all ? rows : rows.filter((r) => scope.ids.has(r.employeeId));
}

/** A read-model snapshot with every employee-keyed collection narrowed to the scope. */
export function scopedSnapshot(scope: Scope, db: Store): Store {
  const narrowed = narrowSnapshot(scope, db);
  const f = scope.flags;
  if (!f) return narrowed;
  // department-head switches: pay and attendance are read-only views, pay OFF unless the admin turned it on
  return {
    ...narrowed,
    ...(f.pay ? {} : { payrollRecords: [], allowances: [], employees: narrowed.employees.map(withoutPay) }),
    ...(f.attendance ? {} : { dailyAttendance: [] }),
  };
}

function narrowSnapshot(scope: Scope, db: Store): Store {
  if (scope.all) return db;
  return {
    ...db,
    employees: employeesInScope(scope, db.employees),
    dailyAttendance: rowsInScope(scope, db.dailyAttendance),
    leaves: rowsInScope(scope, db.leaves),
    missions: rowsInScope(scope, db.missions),
    overtime: rowsInScope(scope, db.overtime),
    deductions: rowsInScope(scope, db.deductions),
    allowances: rowsInScope(scope, db.allowances),
    payrollRecords: rowsInScope(scope, db.payrollRecords),
    employeeDocuments: rowsInScope(scope, db.employeeDocuments),
    employeeAcknowledgments: rowsInScope(scope, db.employeeAcknowledgments),
  };
}
