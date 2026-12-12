import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import type { User } from "@/lib/types";
import { canUseCaseProof, isCaseProofReviewer } from "@/lib/case-proof/audience";

// What the pages read. A case can be about one employee or a group (the CaseProofEmployee rows).
//
// Who sees what (owner, 12 Dec):
// - the system admin: every case;
// - HR (a reviewer): every case that was sent, company-wide, plus its own unsent drafts;
// - anyone else who may raise cases: only his OWN unsent drafts, so he can finish them. Once sent, a case leaves his sight.

const employeeSelect = { id: true, name: true, employeeNumber: true, departmentId: true, department: { select: { name: true } } } as const;
const photoSelect = { id: true, position: true } as const;
const include = { links: { include: { employee: { select: employeeSelect } } }, photos: { select: photoSelect, orderBy: { position: "asc" } } } as const;

type Row = Awaited<ReturnType<typeof prisma.caseProof.findMany<{ include: typeof include }>>>[number];
export type CaseEmployee = { id: string; name: string; employeeNumber: string; departmentId: string; departmentName: string };
export type CasePhoto = { id: string; position: number };
export type VisibleCase = Omit<Row, "links" | "photos"> & { employees: CaseEmployee[]; photos: CasePhoto[] };

export type CaseProofStatus = "draft" | "saved" | "raised" | "accepted" | "rejected";

/** The rows this user may see at all, as a where clause; null = none. */
function audienceFor(user: User): Prisma.CaseProofWhereInput | null {
  if (user.role === "admin") return {};
  if (isCaseProofReviewer(user)) return { OR: [{ status: { not: "draft" } }, { createdById: user.id }] };
  if (canUseCaseProof(user)) return { createdById: user.id, status: "draft" };
  return null;
}

/** Who reads what the AI made of the photos: the system admin only. */
export const seesCaseAi = (user: Pick<User, "role">) => user.role === "admin";

/** The photo rows are never scoped per employee (a case's photos are not employee-specific), only never leaking the photoKey itself. */
function shape(row: Row, seesAi: boolean): VisibleCase {
  const { links, photos, ...rest } = row;
  const employees = links
    .map((l) => ({ id: l.employee.id, name: l.employee.name, employeeNumber: l.employee.employeeNumber, departmentId: l.employee.departmentId, departmentName: l.employee.department.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  // the AI analysis is for the system admin only (board, 10 Dec): nobody else's page, tab or audit entry carries it
  return { ...rest, ...(seesAi ? {} : { aiDraft: null, aiGenerated: false }), employees, photos };
}

export async function loadCaseProofs(user: User, opts: { employeeId?: string; status?: CaseProofStatus | CaseProofStatus[] } = {}): Promise<VisibleCase[]> {
  const audience = audienceFor(user);
  if (!audience) return [];
  const wanted = opts.status == null ? null : Array.isArray(opts.status) ? opts.status : [opts.status];
  const rows = await prisma.caseProof.findMany({
    where: {
      AND: [audience, wanted ? { status: { in: wanted } } : {}, opts.employeeId ? { links: { some: { employeeId: opts.employeeId } } } : {}],
    },
    include,
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  return rows.map((r) => shape(r, seesCaseAi(user)));
}

/** One case, only if this user may see it (otherwise null, the same as a case that does not exist). */
export async function loadCaseProof(user: User, id: string): Promise<VisibleCase | null> {
  const audience = audienceFor(user);
  if (!audience) return null;
  const row = await prisma.caseProof.findFirst({ where: { AND: [{ id }, audience] }, include });
  return row ? shape(row, seesCaseAi(user)) : null;
}

/**
 * The case-proof tab of one employee's profile: for the reviewers (the admin and HR) only — a raiser does not see cases once
 * sent. Sent cases only, never an unsaved draft, including group cases the employee is part of.
 */
export async function loadEmployeeCaseProofTab(user: User, employee: { id: string; departmentId: string }): Promise<{ show: boolean; cases: VisibleCase[] }> {
  if (!isCaseProofReviewer(user)) return { show: false, cases: [] };
  return { show: true, cases: await loadCaseProofs(user, { employeeId: employee.id, status: ["saved", "raised", "accepted", "rejected"] }) };
}

/** Who may change a case's text and photos: the admin at any time; whoever made it, only while it is an unsent draft. */
export const canEditCaseProof = (user: Pick<User, "id" | "role">, createdById: string, status: CaseProofStatus) =>
  user.role === "admin" || (user.id === createdById && status === "draft");

/** Who may accept or reject a case: a reviewer, while the case is waiting. */
export const canReviewCaseProof = (user: Pick<User, "role" | "headAccess">, status: CaseProofStatus) => isCaseProofReviewer(user) && status === "raised";
