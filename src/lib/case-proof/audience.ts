import type { User } from "@/lib/types";
import { hrViewCaseProofs, resolveHeadAccess } from "@/lib/department-head/access";

// Pure on purpose (no database): the navigation rule in permissions.ts, which the middleware also loads, uses it.

/**
 * Who may RAISE/edit case proofs: the system admin (the manager), a department supervisor with that switch on, and any
 * other account the admin has granted «إثبات الحالة» to (headAccess.caseProofGrant — kept apart from the page
 * permissions, so granting it never takes an account out of self-service). Nobody else: no menu entry, and the page, the
 * routes and every action check this on the server. HR's read-only view of RAISED cases is `canViewCaseProofNav`, not this.
 *
 * A granted HR or staff account with no department listed reaches every department (what /users shows for it); a granted
 * employee account, like a supervisor, reaches only the departments listed, and none means no access.
 *
 * A supervisor's reach is the departments listed on his account (`departmentIds`, the field that already exists), and only
 * those. Unlike the general `viewerScope`, an EMPTY list does not mean "the whole company" here, and a supervisor with no page
 * grants is not narrowed to himself: a supervisor with no department listed has no case-proof access, and this tool never
 * widens anyone's reach. A supervisor may also have this switched off on his own account (headAccess.canRaiseCaseProof),
 * which hides the page, nav entry, routes and actions for him exactly as if he had no department.
 */
export function canUseCaseProof(user: Pick<User, "role" | "departmentIds" | "headAccess">): boolean {
  if (user.role === "admin") return true;
  const listed = (user.departmentIds?.length ?? 0) > 0;
  if (user.role === "supervisor") return listed && resolveHeadAccess(user).canRaiseCaseProof;
  if (user.headAccess?.caseProofGrant !== true) return false;
  return listed || user.role === "hr" || user.role === "staff";
}

/**
 * Who may open /case-proof at all: everyone `canUseCaseProof` already covers, plus an HR account with its own
 * "view case-proofs" switch on — read-only, never raising, editing, approving or discarding anything.
 */
export function canViewCaseProofNav(user: Pick<User, "role" | "departmentIds" | "headAccess">): boolean {
  return canUseCaseProof(user) || hrViewCaseProofs(user);
}

/**
 * The departments an HR account may see RAISED cases for: `null` is company-wide (an empty `departmentIds`, the same
 * convention `viewerScope` uses for hr/supervisor "اداري" accounts); `[]` for anyone else, or when the switch is off.
 */
export function hrCaseProofDepartments(user: Pick<User, "role" | "departmentIds" | "headAccess">): string[] | null {
  if (user.role !== "hr" || !hrViewCaseProofs(user)) return [];
  const ids = user.departmentIds ?? [];
  return ids.length === 0 ? null : ids;
}

/** The departments this user may create and see cases for: `null` is every department (the admin). */
export function caseProofDepartments(user: Pick<User, "role" | "departmentIds" | "headAccess">): string[] | null {
  if (user.role === "admin") return null;
  if (!canUseCaseProof(user)) return [];
  const ids = user.departmentIds ?? [];
  // only a granted HR or staff account can get here with none listed: every department
  return ids.length === 0 ? null : [...ids];
}

/** May this user touch a case about someone in this department? (Pure, for rows already loaded.) */
export function canUseDepartment(user: Pick<User, "role" | "departmentIds" | "headAccess">, departmentId: string): boolean {
  if (!canUseCaseProof(user)) return false;
  const departments = caseProofDepartments(user);
  return departments === null || departments.includes(departmentId);
}
