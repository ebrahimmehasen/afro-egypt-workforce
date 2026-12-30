import { prisma } from "@/lib/prisma";
import { requireAccess } from "@/lib/auth";
import { getDb } from "@/lib/data";
import { getT } from "@/lib/i18n";
import { canApprove, hasPermission, isSelfService } from "@/lib/permissions";
import { employeesInScope, inScope, viewerScope } from "@/lib/scope";
import { dayStr } from "@/lib/serialize";
import { visibleWorkRequests, type WorkRequestRow } from "@/lib/work-requests";
import { advancePayState, openPayMonths, payMonthKey, suggestedPayMonth, type AdvanceRequestRow } from "@/lib/advance-requests";
import { payPeriodOf } from "@/lib/pay-rules";
import { localDay, today } from "@/lib/today";
import { loadPayContext, rulesFor, scheduleFor } from "@/lib/pay-context";
import { at, dayTimes } from "@/lib/pay-engine";
import { permissionKind } from "@/lib/mid-day-exits";
import type { PermissionDayRules } from "@/components/leaves/leave-form-dialog";
import { PageHeader } from "@/components/shared/page-header";
import { WorkRequestsView, WorkRequestDialog } from "@/components/requests/work-requests-view";
import { AdvanceRequestsView, AdvanceRequestDialog } from "@/components/requests/advance-requests-view";
import { PermissionRequestsView, PermissionRequestDialog, type PermissionRequestRow } from "@/components/requests/permission-requests-view";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/**
 * الطلبات: work requests ("سهر" or anything else, a record only) filed by a supervisor or HR, advances («السلف»), which reach
 * pay only once approved, and permissions («الإذن»), decided by the system admin. A self-service account sees and files only
 * its own advances and permissions here. ?tab= opens a tab (notifications link to it).
 */
export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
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
  const [advanceRows, periods, ctx] = await Promise.all([
    prisma.advanceRequest.findMany({ orderBy: [{ createdAt: "desc" }] }),
    prisma.payrollPeriod.findMany({ select: { year: true, month: true, status: true } }),
    loadPayContext(),
  ]);
  const startDay = ctx.payPeriodStartDay;
  const months = openPayMonths(periods, today(), startDay);
  // the pay month is read off the deduction itself: it can be edited or deleted on /deductions after the approval
  const posted = await prisma.deduction.findMany({ where: { id: { in: advanceRows.flatMap((r) => r.deductionId ?? []) } }, select: { id: true, date: true } });
  const deductionDays = new Map(posted.map((d) => [d.id, dayStr(d.date)]));
  const advances: AdvanceRequestRow[] = advanceRows
    .filter((r) => r.employeeId === user.employeeId || (handlesOthers && inScope(scope, r.employeeId)))
    .map((r) => {
      const day = deductionDays.get(r.deductionId ?? "") ?? null;
      return {
        id: r.id,
        employeeId: r.employeeId,
        requestedAmount: r.requestedAmount,
        approvedAmount: r.approvedAmount,
        reason: r.reason,
        status: r.status,
        requestedBy: r.requestedBy,
        decidedBy: r.decidedBy,
        decisionNote: r.decisionNote,
        payMonth: day ? payMonthKey(payPeriodOf(day, startDay)) : null,
        payState: r.status === "approved" ? advancePayState(day, periods, startDay) : null,
        suggestedMonth: r.status === "pending" ? suggestedPayMonth(months, localDay(r.createdAt), startDay) : null,
        createdAt: r.createdAt.toISOString(),
      };
    });

  // who can be named on a new request: the viewer's own workers, still working here (archive = terminated)
  const working = db.employees.filter((e) => e.status !== "terminated");
  const option = (e: (typeof working)[number]) => ({ value: e.id, label: `${e.name} — ${e.employeeNumber}` });
  const choosable = employeesInScope(scope, working).map(option);
  const names = Object.fromEntries(db.employees.map((e) => [e.id, e.name]));
  const canSubmit = !selfService && hasPermission(user, "requests");
  // an advance: for any worker in scope with "requests"; otherwise only for oneself
  const advanceFor = canSubmit ? choosable : working.filter((e) => e.id === user.employeeId).map(option);

  // permissions: the same audience as the advances. They are the timed permissions the attendance and pay rules read.
  const employeeOf = new Map(db.employees.map((e) => [e.id, e]));
  const permissions: PermissionRequestRow[] = db.leaves
    .filter((l) => l.type === "permission" && (l.employeeId === user.employeeId || (handlesOthers && inScope(scope, l.employeeId))))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .map((l) => {
      const e = employeeOf.get(l.employeeId);
      const schedule = e && scheduleFor(ctx, e);
      const timed = e && schedule && l.startTime && l.durationMinutes;
      return {
        id: l.id,
        employeeId: l.employeeId,
        date: l.from,
        startTime: l.startTime ?? null,
        durationMinutes: l.durationMinutes ?? null,
        kind: timed ? permissionKind(at(l.from, l.startTime!, schedule.start), l.durationMinutes!, dayTimes(l.from, schedule, rulesFor(ctx, e)).end) : null,
        reason: l.reason,
        status: l.status,
        decidedBy: l.approvedBy ?? null,
      };
    });
  const dayRules: Record<string, PermissionDayRules> = {};
  for (const o of advanceFor) {
    const e = employeeOf.get(o.value)!;
    const rules = rulesFor(ctx, e);
    dayRules[e.id] = { schedule: scheduleFor(ctx, e), rules: { thursdayRuleEnabled: rules.thursdayRuleEnabled, thursdayWorkEnd: rules.thursdayWorkEnd } };
  }
  const { tab } = await searchParams;
  const advancesView = <AdvanceRequestsView requests={advances} names={names} canDecide={canApprove(user, "deductions")} canMove={user.role === "admin"} months={months} />;

  const permissionsView = <PermissionRequestsView requests={permissions} names={names} canDecide={user.role === "admin"} />;
  const first = selfService ? "advances" : "work";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t.workRequests.title}
        description={selfService ? t.advanceRequests.ownDescription : t.workRequests.description}
        actions={
          <div className="flex flex-wrap gap-2">
            {advanceFor.length > 0 && <AdvanceRequestDialog employees={advanceFor} />}
            {advanceFor.length > 0 && <PermissionRequestDialog employees={advanceFor} dayRules={dayRules} />}
            {canSubmit && <WorkRequestDialog employees={choosable} />}
          </div>
        }
      />
      <Tabs key={tab} defaultValue={tab === "permissions" || tab === "advances" ? tab : first} className="flex flex-col gap-4">
        <TabsList className="self-start">
          {!selfService && <TabsTrigger value="work">{t.advanceRequests.tabWork}</TabsTrigger>}
          <TabsTrigger value="advances">
            {t.advanceRequests.tabAdvances} ({advances.filter((r) => r.status === "pending").length})
          </TabsTrigger>
          <TabsTrigger value="permissions">
            {t.permissionRequests.tab} ({permissions.filter((r) => r.status === "pending").length})
          </TabsTrigger>
        </TabsList>
        {!selfService && (
          <TabsContent value="work">
            <WorkRequestsView requests={requests} names={names} canDecide={canApprove(user, "requests")} />
          </TabsContent>
        )}
        <TabsContent value="advances">{advancesView}</TabsContent>
        <TabsContent value="permissions">{permissionsView}</TabsContent>
      </Tabs>
    </div>
  );
}
