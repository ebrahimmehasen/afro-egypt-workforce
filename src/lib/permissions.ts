import { Role, User } from "@/lib/types";
import { canViewCaseProofNav } from "@/lib/case-proof/audience";
import { managesPermissions } from "@/lib/org-rank";

/**
 * Grantable page permissions. admin/employee never consult this list (see
 * `hasPermission`); it only governs hr/supervisor "اداري" accounts, which are
 * empty by default and populated one-by-one from /permissions by an admin.
 */
export const PERMISSION_DEFS = [
  { key: "employees", path: "/employees" },
  { key: "departments", path: "/departments" },
  { key: "shifts", path: "/shifts" },
  { key: "attendance", path: "/attendance" },
  { key: "leaves", path: "/leaves" },
  { key: "missions", path: "/missions" },
  { key: "overtime", path: "/overtime" },
  { key: "deductions", path: "/deductions" },
  { key: "payroll", path: "/payroll" },
  { key: "reports", path: "/reports" },
  { key: "workforce_cost", path: "/workforce-cost" },
  { key: "audit_log", path: "/audit-log" },
  { key: "settings", path: "/settings" },
  { key: "biometric_device", path: "/biometric-device" },
  /** work requests ("سهر" and others) for the workers of one's department — see src/lib/actions/work-requests.ts */
  { key: "requests", path: "/requests" },
] as const;

export type PermissionKey = (typeof PERMISSION_DEFS)[number]["key"];
export const PERMISSION_KEYS: PermissionKey[] = PERMISSION_DEFS.map((p) => p.key);

// /users, /permissions, /change-requests and /evaluation are never grantable — admin only (HR approving leaves or
// deductions also opens /change-requests, for those requests only — see allowedNavPaths). (/biometric-device is a
// grantable page like the rest: it comes in through PERMISSION_DEFS.)
const ADMIN_NAV = [
  "/dashboard", ...PERMISSION_DEFS.map((p) => p.path),
  "/users", "/permissions", "/change-requests", "/evaluation",
];
// "/requests": an employee files and follows his own advance («سلفة») there
const EMPLOYEE_NAV = ["/dashboard", "/attendance", "/leaves", "/payroll", "/requests"];

type SessionLike = Pick<User, "role" | "permissions"> & Partial<Pick<User, "departmentIds" | "headAccess" | "payHidden" | "orgRank">>;

/**
 * The pages that are all about money: an account whose pay view is hidden (owner, 23 Dec 2026: by rank or by person)
 * loses them even when granted, so no salary, total or cost reaches it through a page, a report or an export.
 */
export const PAY_PERMISSIONS: readonly PermissionKey[] = ["payroll", "workforce_cost"];

/**
 * Self-service accounts see only their own data (own attendance, leaves,
 * payslip) and can file a leave request: every `employee` account, plus any
 * hr/supervisor/staff account the admin hasn't granted a single permission yet.
 * The moment an admin grants something on /permissions, the account leaves
 * self-service and is governed by its grants (and department scope) instead.
 */
export function isSelfService(user: SessionLike): boolean {
  if (user.role === "admin") return false;
  if (user.role === "employee") return true;
  return !Array.isArray(user.permissions) || user.permissions.length === 0;
}

/** Does this user hold the given granular permission? admin: always. self-service: never. */
export function hasPermission(user: SessionLike, key: PermissionKey): boolean {
  if (user.role === "admin") return true;
  if (isSelfService(user)) return false;
  if (user.payHidden && PAY_PERMISSIONS.includes(key)) return false;
  return Array.isArray(user.permissions) && user.permissions.includes(key);
}

/** The pages a user can open: their role's pages, plus the bonuses for the admin and HR, plus Case proof for the admin, a department head with the switch on, and an HR account with its view switch on (see canViewCaseProofNav). */
export function allowedNavPaths(user: SessionLike): string[] {
  const base = canFileBonuses(user) ? [...basePaths(user), "/bonuses"] : basePaths(user);
  return canViewCaseProofNav(user) ? [...base, "/case-proof"] : base;
}

function basePaths(user: SessionLike): string[] {
  if (user.role === "admin") return ADMIN_NAV;
  if (isSelfService(user)) return EMPLOYEE_NAV;
  const granted = PERMISSION_DEFS.filter((p) => hasPermission(user, p.key)).map((p) => p.path);
  // HR approving leaves or deductions reviews those requests on /change-requests (only those — see the page)
  // an executive or a department manager manages the permissions of the accounts below him (src/lib/org-rank.ts)
  return ["/dashboard", ...granted, ...(reviewsRequests(user) ? ["/change-requests"] : []), ...(managesPermissions(user) ? ["/users"] : [])];
}

export function canAccess(user: SessionLike, path: string): boolean {
  // every signed-in account has its own notifications page
  if (path === "/notifications") return true;
  // the assistant's page belongs to whoever may use the assistant, not to a page permission
  if (path === "/smart-assistant") return canUseAssistant(user);
  return allowedNavPaths(user).some((p) => path === p || path.startsWith(`${p}/`));
}

/**
 * The page permission every gated write needs, by its action key's prefix: an account can only change — or even
 * ask to change — what sits on a page it was granted. Work schedules check their own (settings vs /shifts).
 */
const ACTION_PERMISSIONS: Record<string, PermissionKey> = {
  employees: "employees",
  departments: "departments",
  shifts: "shifts",
  attendance: "attendance",
  leaves: "leaves",
  missions: "missions",
  overtime: "overtime",
  deductions: "deductions",
  allowances: "deductions",
  payroll: "payroll",
  settings: "settings",
  biometric: "biometric_device",
};

export function actionPermission(actionKey: string): PermissionKey | null {
  return ACTION_PERMISSIONS[actionKey.split(".")[0]] ?? null;
}

/**
 * Requests only the system admin or HR may approve — a leave or excuse decision, and a deduction (penalty,
 * advance…) — with the permission each needs. Nobody else's request skips that approval, "direct edit" included.
 */
export const HR_APPROVALS: Record<string, PermissionKey> = {
  "leaves.decide": "leaves",
  "deductions.create": "deductions",
};

/** The system admin, or an HR ("الموارد البشرية") account holding that page's permission. */
export function canApprove(user: SessionLike, permission: PermissionKey): boolean {
  if (user.role === "admin") return true;
  return user.role === "hr" && hasPermission(user, permission);
}

/** Whether `user` may approve / reject a pending change request with this action key: the admin any; HR the HR_APPROVALS ones. */
export function canReviewRequest(user: SessionLike, actionKey: string): boolean {
  if (user.role === "admin") return true;
  const permission = HR_APPROVALS[actionKey];
  return Boolean(permission && canApprove(user, permission));
}

/** Whether `user` reviews any requests at all (the admin, or HR approving leaves or deductions). */
export function reviewsRequests(user: SessionLike): boolean {
  return Object.values(HR_APPROVALS).some((p) => canApprove(user, p));
}

/** Who opens /bonuses and makes a bonus: the system admin, or a working HR account (one granted something), whose bonus waits for the admin. */
export function canFileBonuses(user: SessionLike): boolean {
  return user.role === "admin" || (user.role === "hr" && !isSelfService(user) && !user.payHidden);
}

/** A bonus is approved or rejected by the system admin alone, never by HR. */
export function canDecideBonuses(user: SessionLike): boolean {
  return user.role === "admin";
}

/** Only a true admin manages logins and permission grants — never delegable. */
export function canManageUsers(role: Role): boolean {
  return role === "admin";
}

export function canManagePermissions(role: Role): boolean {
  return role === "admin";
}

/** The fingerprint-device page and its actions: admin, or an account granted "جهاز البصمة". */
export function canUseBiometricDevice(user: SessionLike): boolean {
  return hasPermission(user, "biometric_device");
}

/** Roles whose access is governed by the per-user permissions checklist. */
export function isStaffRole(role: Role): boolean {
  return role === "hr" || role === "supervisor" || role === "staff";
}

/**
 * Upload / replace / delete an employee's documents and signed acknowledgments.
 * Deliberately narrower than the general "employees" permission: never
 * delegable to a supervisor, and an hr-tagged "اداري" account still needs the
 * "employees" grant itself (an empty-permissions account holds no access by
 * role alone).
 */
export function canManageEmployeeFiles(user: SessionLike): boolean {
  if (user.role === "admin") return true;
  if (user.role !== "hr") return false;
  return hasPermission(user, "employees");
}

/**
 * The virtual assistant reads the whole system (pay, attendance, national IDs), so it belongs to the admin
 * alone: no grant, department scope or "اداري" account ever reaches it. Every assistant action re-checks this
 * on the server; hiding the button is not the protection.
 */
export function canUseAssistant(user: SessionLike): boolean {
  return user.role === "admin";
}

/**
 * Job applications, the jobs they are for and the public form's configuration: the system admin, or an HR account holding the
 * "employees" grant. The same audience as the employee files, deliberately no wider: a supervisor or department head
 * never sees applicants, and no new permission exists for it.
 */
export function canManageApplications(user: SessionLike): boolean {
  return canManageEmployeeFiles(user);
}
