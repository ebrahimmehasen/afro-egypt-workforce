import { getDb } from "@/lib/data";
import { requireAccess } from "@/lib/auth";
import { employeesInScope, rowsInScope, viewerScope } from "@/lib/scope";
import { canApprove, hasPermission } from "@/lib/permissions";
import { getT } from "@/lib/i18n";
import { annualLeaveBalance, type LeaveBalance } from "@/lib/leave-balance";
import { today } from "@/lib/today";
import { accrualRuleFor, balanceRule, loadDayKindRule, loadLeaveAccrualSettings, loadScheduleSwitches, trackedAbsentDays } from "@/lib/leave-days";
import { PageHeader } from "@/components/shared/page-header";
import { LeaveFormDialog } from "@/components/leaves/leave-form-dialog";
import { LeavesTable } from "@/components/leaves/leaves-table";
import { PermissionDayRules } from "@/components/leaves/leave-form-dialog";
import { LeaveDaysView } from "@/components/leaves/leave-days-view";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { leaveDayRows } from "@/lib/leave-day-rows";
import type { DayKindOf } from "@/lib/leave-balance";
import { loadPayContext, rulesFor, scheduleFor } from "@/lib/pay-context";
import { at, dayTimes } from "@/lib/pay-engine";
import { permissionKind, type PermissionKind } from "@/lib/mid-day-exits";

export default async function LeavesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  const db = await getDb();
  const user = await requireAccess("/leaves");
  const t = await getT();

  const scope = viewerScope(user, db.employees);
  const employees = employeesInScope(scope, db.employees);
  const leaves = rowsInScope(scope, db.leaves);

  // Each visible employee's annual-leave balance, worked out now from the hire date and their annual leaves.
  const day = today();
  const dayKindOf = await loadDayKindRule();
  const switches = await loadScheduleSwitches();
  const accrual = await loadLeaveAccrualSettings();
  const balances: Record<string, LeaveBalance> = {};
  const kindOfEmployee: Record<string, DayKindOf> = {};
  for (const e of employees) {
    const own = leaves.filter((l) => l.employeeId === e.id);
    const att = db.dailyAttendance.filter((a) => a.employeeId === e.id);
    const rule = balanceRule({ rotating: switches.rotating.has(e.id), ignoreHolidays: switches.ignoreHolidays.has(e.id), creditHolidays: switches.creditHolidays }, dayKindOf, { hireDate: e.hireDate, asOf: day, leaves: own, attendance: att });
    kindOfEmployee[e.id] = rule.kindOf;
    balances[e.id] = annualLeaveBalance({
      hireDate: e.hireDate,
      leaves: own,
      absentDays: trackedAbsentDays(att, rule.restDays),
      asOf: day,
      kindOf: rule.kindOf,
      earnedOffDays: rule.earnedOffDays,
      ...accrualRuleFor(accrual, e.nationalId),
      excusedNotFromBalance: accrual.excusedNotFromBalance,
    });
  }

  const sorted = [...leaves].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

  // Each visible employee's times, so the form can say how a permission will be treated, and each timed
  // permission's kind (temporary / leaving early) for the table — by the same rule the pay engine applies.
  const ctx = await loadPayContext();
  const dayRules: Record<string, PermissionDayRules> = {};
  for (const e of employees) {
    const rules = rulesFor(ctx, e);
    dayRules[e.id] = { schedule: scheduleFor(ctx, e), rules: { thursdayRuleEnabled: rules.thursdayRuleEnabled, thursdayWorkEnd: rules.thursdayWorkEnd } };
  }
  const permissionKinds: Record<string, PermissionKind> = {};
  for (const l of leaves) {
    const e = db.employees.find((x) => x.id === l.employeeId);
    if (l.type !== "permission" || !l.startTime || !l.durationMinutes || !e) continue;
    const schedule = scheduleFor(ctx, e);
    permissionKinds[l.id] = permissionKind(at(l.from, l.startTime, schedule.start), l.durationMinutes, dayTimes(l.from, schedule, rulesFor(ctx, e)).end);
  }

  // the day-by-day view: each leave split into its days, with each employee's own day kinds (weekly off, holidays)
  const dayRows = leaves.flatMap((l) => leaveDayRows(l, kindOfEmployee[l.employeeId] ?? dayKindOf));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t.leaves.title}
        description={t.leaves.description}
        actions={<LeaveFormDialog employees={employees} balances={balances} dayRules={dayRules} />}
      />
      <Tabs defaultValue={tab === "days" ? "days" : "list"} className="flex flex-col gap-4">
        <TabsList className="w-fit">
          <TabsTrigger value="list">{t.leaves.dayView.tabList}</TabsTrigger>
          <TabsTrigger value="days">{t.leaves.dayView.tabDays}</TabsTrigger>
        </TabsList>
        <TabsContent value="list">
          <LeavesTable leaves={sorted} employees={db.employees} canApprove={canApprove(user, "leaves")} canDelete={user.role === "admin"} permissionKinds={permissionKinds} />
        </TabsContent>
        <TabsContent value="days">
          <LeaveDaysView rows={dayRows} employees={employees.map((e) => ({ id: e.id, name: e.name, employeeNumber: e.employeeNumber }))} defaultMonth={day.slice(0, 7)} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
