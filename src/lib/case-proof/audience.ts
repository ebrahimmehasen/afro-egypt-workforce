import type { User } from "@/lib/types";
import { hrViewCaseProofs, resolveHeadAccess } from "@/lib/department-head/access";

// Pure on purpose (no database): the navigation rule in permissions.ts, which the middleware also loads, uses it.
//
// The owner's rule (12 Dec): «إثبات الحالة» is a permission, not a department thing. Whoever the admin gives it to may raise
// a case about ANY employee. A raiser only sends: once sent, the case is out of his sight (he never sees anyone else's cases,
// and not his own sent ones either). Every sent case goes to HR, and HR or the system admin accepts or rejects it.

type Who = Pick<User, "role" | "departmentIds" | "headAccess">;

/**
 * Who may RAISE a case: the system admin, any account the admin granted «إثبات الحالة» (headAccess.caseProofGrant, any role),
 * and a department supervisor whose own "raise case proofs" switch is on. For any employee of the company.
 */
export function canUseCaseProof(user: Who): boolean {
  if (user.role === "admin") return true;
  if (user.headAccess?.caseProofGrant === true) return true;
  return user.role === "supervisor" && resolveHeadAccess(user).canRaiseCaseProof;
}

/** Who sees every sent case and accepts or rejects it: the system admin, and HR (unless HR's own view switch was turned off). */
export function isCaseProofReviewer(user: Pick<User, "role" | "headAccess">): boolean {
  return user.role === "admin" || hrViewCaseProofs(user);
}

/** Who may open /case-proof at all: the raisers (to send) and the reviewers. */
export function canViewCaseProofNav(user: Who): boolean {
  return canUseCaseProof(user) || isCaseProofReviewer(user);
}

/** Kept for callers of the old department rule: a raiser reaches every department now (`null`), anyone else none. */
export function caseProofDepartments(user: Who): string[] | null {
  return canUseCaseProof(user) ? null : [];
}

/** May this user raise a case about someone in this department? Any department, for a raiser. */
export function canUseDepartment(user: Who, departmentId: string): boolean {
  void departmentId;
  return canUseCaseProof(user);
}

/** HR's reach over sent cases: the whole company (`null`) for a reviewer, nothing (`[]`) otherwise. */
export function hrCaseProofDepartments(user: Who): string[] | null {
  return user.role === "hr" && isCaseProofReviewer(user) ? null : [];
}
