import { prisma } from "@/lib/prisma";
import type { User } from "@/lib/types";
import { canUseCaseProof, canUseDepartment, caseProofDepartments, hrCaseProofDepartments } from "@/lib/case-proof/audience";

// What the pages read. A case can be about one employee or a group (the CaseProofEmployee rows). It is visible to the admin, to
// a supervisor when at least one employee it is attached to is in a department on his account (by the employee's CURRENT
// department), and — RAISED cases only — to an HR account with its view switch on, department-scoped the same way. A supervisor
// or HR viewer is shown only the linked employees inside their own departments, never the others' names.

const employeeSelect = { id: true, name: true, employeeNumber: true, departmentId: true, department: { select: { name: true } } } as const;
const photoSelect = { id: true, position: true } as const;
const include = { links: { include: { employee: { select: employeeSelect } } }, photos: { select: photoSelect, orderBy: { position: "asc" } } } as const;

type Row = Awaited<ReturnType<typeof prisma.caseProof.findMany<{ include: typeof include }>>>[number];
export type CaseEmployee = { id: string; name: string; employeeNumber: string; departmentId: string; departmentName: string };
export type CasePhoto = { id: string; position: number };
export type VisibleCase = Omit<Row, "links" | "photos"> & { employees: CaseEmployee[]; photos: CasePhoto[] };

type Audience = { departments: string[] | null; onlyStatus?: "raised" };

/** Who may see anything at all, and under what department/status narrowing — the raiser audience (admin/supervisor,
 * every status), or HR's read-only audience (raised cases only, department-scoped by hrCaseProofDepartments). */
function audienceFor(user: User): Audience | null {
  if (canUseCaseProof(user)) return { departments: caseProofDepartments(user) };
  if (user.role === "hr") {
    const departments = hrCaseProofDepartments(user); // [] literally means the switch is off
    if (Array.isArray(departments) && departments.length === 0) return null;
    return { departments, onlyStatus: "raised" };
  }
  return null;
}

/** Who reads what the AI made of the photos: the system admin only. */
export const seesCaseAi = (user: Pick<User, "role">) => user.role === "admin";

/** The linked employees this user may see (all for the admin, only their own departments' otherwise). The photo rows are
 * never scoped per employee (a case's photos are not employee-specific), only never leaking the photoKey itself. */
function shape(row: Row, departments: string[] | null, seesAi: boolean): VisibleCase {
  const { links, photos, ...rest } = row;
  const employees = links
    .map((l) => ({ id: l.employee.id, name: l.employee.name, employeeNumber: l.employee.employeeNumber, departmentId: l.employee.departmentId, departmentName: l.employee.department.name }))
    .filter((e) => departments === null || departments.includes(e.departmentId))
    .sort((a, b) => a.name.localeCompare(b.name));
  // the AI analysis is for the system admin only (board, 10 Dec): nobody else's page, tab or audit entry carries it
  return { ...rest, ...(seesAi ? {} : { aiDraft: null, aiGenerated: false }), employees, photos };
}

const visibleWhere = (departments: string[] | null) =>
  departments === null ? {} : { links: { some: { employee: { departmentId: { in: departments } } } } };

type CaseProofStatus = "draft" | "saved" | "raised";

export async function loadCaseProofs(user: User, opts: { employeeId?: string; status?: CaseProofStatus | CaseProofStatus[] } = {}): Promise<VisibleCase[]> {
  const audience = audienceFor(user);
  if (!audience) return [];
  const { departments, onlyStatus } = audience;
  const wanted = opts.status == null ? null : Array.isArray(opts.status) ? opts.status : [opts.status];
  if (onlyStatus && wanted && !wanted.includes(onlyStatus)) return [];
  const statusFilter = onlyStatus ? { status: onlyStatus } : wanted ? { status: { in: wanted } } : {};
  const rows = await prisma.caseProof.findMany({
    where: {
      ...visibleWhere(departments),
      ...statusFilter,
      ...(opts.employeeId ? { links: { some: { employeeId: opts.employeeId, ...(departments === null ? {} : { employee: { departmentId: { in: departments } } }) } } } : {}),
    },
    include,
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  return rows.map((r) => shape(r, departments, seesCaseAi(user)));
}

/** One case, only if this user may see it (otherwise null, the same as a case that does not exist). */
export async function loadCaseProof(user: User, id: string): Promise<VisibleCase | null> {
  const audience = audienceFor(user);
  if (!audience) return null;
  const { departments, onlyStatus } = audience;
  const row = await prisma.caseProof.findFirst({ where: { id, ...visibleWhere(departments), ...(onlyStatus ? { status: onlyStatus } : {}) }, include });
  return row ? shape(row, departments, seesCaseAi(user)) : null;
}

/**
 * The case-proof tab of one employee's profile: shown to the admin and to the supervisor of the employee's department, and
 * absent (no tab, no data) for HR, an employee, and everyone else. `employeeId` is the employee's database id (the profile
 * route is /employees/[id] with that id, not the EMP code). Finalized cases only (saved, or raised by a department head),
 * never an unsaved draft, including group cases the employee is part of.
 */
export async function loadEmployeeCaseProofTab(user: User, employee: { id: string; departmentId: string }): Promise<{ show: boolean; cases: VisibleCase[] }> {
  if (!canUseDepartment(user, employee.departmentId)) return { show: false, cases: [] };
  return { show: true, cases: await loadCaseProofs(user, { employeeId: employee.id, status: ["saved", "raised"] }) };
}

/** Who may change a case's text: the admin, or the supervisor who made it (a co-supervisor only reads it). */
export const canEditCaseProof = (user: Pick<User, "id" | "role">, createdById: string) => user.role === "admin" || user.id === createdById;
