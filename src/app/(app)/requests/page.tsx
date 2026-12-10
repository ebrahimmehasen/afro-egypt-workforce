import { prisma } from "@/lib/prisma";
import { requireAccess } from "@/lib/auth";
import { getDb } from "@/lib/data";
import { getT } from "@/lib/i18n";
import { canApprove, hasPermission, isSelfService } from "@/lib/permissions";
import { employeesInScope, inScope, viewerScope } from "@/lib/scope";
import { dayStr } from "@/lib/serialize";
import { visibleWorkRequests, type WorkRequestRow } from "@/lib/work-requests";
import type { AdvanceRequestRow } from "@/lib/advance-requests";
import { PageHeader } from "@/components/shared/page-header";
import { WorkRequestsView, WorkRequestDialog } from "@/components/requests/work-requests-view";
import { AdvanceRequestsView, AdvanceRequestDialog } from "@/components/requests/advance-requests-view";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/**
 * الطلبات: work requests ("سهر" or anything else, a record only) filed by a supervisor or HR, and advances («السلف»),
 * which reach pay only once approved. A self-service account sees and files only its own advances here.
 */
export default async function RequestsPage() {
  const user = await requireAccess("/requests");
  const [t, db] = await Promise.all([getT(), getDb()]);
  const scope = viewerScope(user, db.employees);
  const selfService = isSelfService(user);

  // work requests name several workers: they are not shown to self-service accounts
  const rows = selfService ? [] : await prisma.workRequest.findMany({ orderBy: [{ createdAt: "desc" }] });
  const requests: WorkRequestRow[] = visibleWorkRequests(
    rows.map((r) => ({
      id: r.id,
      type: r.type,
      date: dayStr(r.date),
      fromTime: r.fromTime,
      toTime: r.toTime,
      details: r.details,
      employeeIds: Array.isArray(r.employeeIds) ? (r.employeeIds as string[]) : [],
      status: r.status,
      requestedById: r.requestedById,
      requestedBy: r.requestedBy,
      decidedBy: r.decidedBy,
      decidedAt: r.decidedAt?.toISOString() ?? null,
      decisionNote: r.decisionNote,
      createdAt: r.createdAt.toISOString(),
    })),
    user,
    scope,
  );

  // an advance is pay information: the worker himself, and the accounts that handle money or requests for him
  const handlesOthers = hasPermission(user, "deductions") || hasPermission(user, "requests");
  const advanceRows = await prisma.advanceRequest.findMany({ orderBy: [{ createdAt: "desc" }] });
  const advances: AdvanceRequestRow[] = advanceRows
    .filter((r) => r.employeeId === user.employeeId || (handlesOthers && inScope(scope, r.employeeId)))
    .map((r) => ({
      id: r.id,
      employeeId: r.employeeId,
      requestedAmount: r.requestedAmount,
      approvedAmount: r.approvedAmount,
      reason: r.reason,
      status: r.status,
      requestedBy: r.requestedBy,
      decidedBy: r.decidedBy,
      decisionNote: r.decisionNote,
      deductionDate: r.deductionDate ? dayStr(r.deductionDate) : null,
      createdAt: r.createdAt.toISOString(),
    }));

  // who can be named on a new request: the viewer's own workers, still working here (archive = terminated)
  const working = db.employees.filter((e) => e.status !== "terminated");
  const option = (e: (typeof working)[number]) => ({ value: e.id, label: `${e.name} — ${e.employeeNumber}` });
  const choosable = employeesInScope(scope, working).map(option);
  const names = Object.fromEntries(db.employees.map((e) => [e.id, e.name]));
  const canSubmit = !selfService && hasPermission(user, "requests");
  // an advance: for any worker in scope with "requests"; otherwise only for oneself
  const advanceFor = canSubmit ? choosable : working.filter((e) => e.id === user.employeeId).map(option);
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const advancesView = <AdvanceRequestsView requests={advances} names={names} canDecide={canApprove(user, "deductions")} today={today} />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t.workRequests.title}
        description={selfService ? t.advanceRequests.ownDescription : t.workRequests.description}
        actions={
          <div className="flex flex-wrap gap-2">
            {advanceFor.length > 0 && <AdvanceRequestDialog employees={advanceFor} />}
            {canSubmit && <WorkRequestDialog employees={choosable} />}
          </div>
        }
      />
      {selfService ? (
        advancesView
      ) : (
        <Tabs defaultValue="work" className="flex flex-col gap-4">
          <TabsList className="self-start">
            <TabsTrigger value="work">{t.advanceRequests.tabWork}</TabsTrigger>
            <TabsTrigger value="advances">
              {t.advanceRequests.tabAdvances} ({advances.filter((r) => r.status === "pending").length})
            </TabsTrigger>
          </TabsList>
          <TabsContent value="work">
            <WorkRequestsView requests={requests} names={names} canDecide={canApprove(user, "requests")} />
          </TabsContent>
          <TabsContent value="advances">{advancesView}</TabsContent>
        </Tabs>
      )}
    </div>
  );
}
