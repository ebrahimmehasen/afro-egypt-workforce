import type { User } from "@/lib/types";
import { HEAD_BASIC_FIELD_KEYS, type HeadBasicFieldKey } from "@/lib/department-head/config";

// Pure, session-only (no database): canUseCaseProof in case-proof/audience.ts, which middleware loads, reads this.

export interface HeadAccess {
  canRaiseCaseProof: boolean;
  canViewEmployees: boolean;
  canViewPay: boolean;
  canViewAttendance: boolean;
  employeeDataLevel: "full" | "basic";
  basicFields: HeadBasicFieldKey[];
}

const DEFAULTS: HeadAccess = {
  canRaiseCaseProof: true,
  canViewEmployees: true,
  canViewPay: false,
  canViewAttendance: true,
  employeeDataLevel: "full",
  basicFields: [],
};

/**
 * A department head's (role supervisor) effective switches — every default picked to preserve what an existing
 * account could already do today. Ignored for every other role (callers only ever consult it for a supervisor).
 */
export function resolveHeadAccess(user: Pick<User, "headAccess">): HeadAccess {
  const raw = user.headAccess ?? {};
  return {
    canRaiseCaseProof: raw.canRaiseCaseProof ?? DEFAULTS.canRaiseCaseProof,
    canViewEmployees: raw.canViewEmployees ?? DEFAULTS.canViewEmployees,
    canViewPay: raw.canViewPay ?? DEFAULTS.canViewPay,
    canViewAttendance: raw.canViewAttendance ?? DEFAULTS.canViewAttendance,
    employeeDataLevel: raw.employeeDataLevel === "basic" ? "basic" : "full",
    basicFields: Array.isArray(raw.basicFields)
      ? raw.basicFields.filter((f): f is HeadBasicFieldKey => (HEAD_BASIC_FIELD_KEYS as readonly string[]).includes(f))
      : [],
  };
}

/** HR's own "view raised case-proofs" switch — default ON (a raised case goes up to the manager AND HR). */
export function hrViewCaseProofs(user: Pick<User, "role" | "headAccess">): boolean {
  if (user.role !== "hr") return false;
  return user.headAccess?.hrViewCaseProofs ?? true;
}

export interface ProfileFieldVisibility {
  showDepartment: boolean;
  showJobTitle: boolean;
  showShift: boolean;
  showHireDate: boolean;
  showStatus: boolean;
  showPhone: boolean;
  /** nationalId, qualification, militaryStatus, address — never shown to a "basic" head. */
  showPersonalSection: boolean;
  /** basicSalary, allowances, payroll/overtime/deductions figures — gated by canViewPay, independent of data level. */
  showPay: boolean;
  /** fingerprint link, attendance tab — gated by canViewAttendance, independent of data level. */
  showAttendance: boolean;
}

const FULL_VISIBILITY: ProfileFieldVisibility = {
  showDepartment: true,
  showJobTitle: true,
  showShift: true,
  showHireDate: true,
  showStatus: true,
  showPhone: true,
  showPersonalSection: true,
  showPay: true,
  showAttendance: true,
};

/**
 * What an employee list/profile viewer may see. Unrestricted for every role but a department head (supervisor):
 * pay and attendance are gated by their own switches regardless of data level; the rest of the fixed field list
 * is gated by HEAD_BASIC_FIELD_KEYS only when the level is "basic" ("full" sees them exactly like today).
 */
export function employeeFieldVisibility(user: Pick<User, "role" | "headAccess"> & Partial<Pick<User, "payHidden">>): ProfileFieldVisibility {
  if (user.payHidden && user.role !== "supervisor") return { ...FULL_VISIBILITY, showPay: false };
  if (user.role !== "supervisor") return FULL_VISIBILITY;
  const access = resolveHeadAccess(user);
  const basic = access.employeeDataLevel === "basic";
  const has = (k: HeadBasicFieldKey) => !basic || access.basicFields.includes(k);
  return {
    showDepartment: has("department"),
    showJobTitle: has("jobTitle"),
    showShift: !basic,
    showHireDate: has("hireDate"),
    showStatus: has("status"),
    showPhone: has("phone"),
    showPersonalSection: !basic,
    showPay: access.canViewPay && !user.payHidden,
    showAttendance: access.canViewAttendance,
  };
}
