import { getDb, getAttendanceLogsForDate } from "@/lib/data";
import { requireAccess } from "@/lib/auth";
import { employeesInScope, viewerScope } from "@/lib/scope";
import { canApprove, hasPermission } from "@/lib/permissions";
import { today, validDay } from "@/lib/today";
import { getT } from "@/lib/i18n";
import { PageHeader } from "@/components/shared/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DailyAttendanceTable } from "@/components/attendance/daily-attendance-table";
import { RawLogsTable } from "@/components/attendance/raw-logs-table";
import { DateNav } from "@/components/attendance/date-nav";
import { ManualAttendanceDialog } from "@/components/attendance/manual-attendance-dialog";
import { attendanceSummary } from "@/lib/attendance-engine";
import { KpiCard } from "@/components/shared/kpi-card";
import { UserCheck, UserX, Clock3, Fingerprint, CalendarClock } from "lucide-react";
import { loadPayContext } from "@/lib/pay-context";
import { loadMidDayInputs, midDayForDay } from "@/lib/mid-day-view";
import type { MidDayAnalysis } from "@/lib/mid-day-exits";
import { exitWindow } from "@/lib/permission-duration";
import { latestAnnotations } from "@/lib/exit-annotation";
import type { ClassifyContext } from "@/components/attendance/classify-exit-dialog";
import { prisma } from "@/lib/prisma";
import { loadReviewForViewer, type ReviewReason } from "@/lib/missing-punch-review";
import { canSeeAbsenceCheck, loadAbsenceCheckForRange } from "@/lib/absence-check";

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; status?: string; tab?: string }>;
}) {
  const { date: dateParam, status: statusParam, tab } = await searchParams;
  // a half-typed or out-of-range date in the address falls back to today instead of hitting the database with it
  const date = validDay(dateParam) ?? today();
  const initialStatus = statusParam ?? "all";
  const db = await getDb();
  const user = await requireAccess("/attendance");
  const t = await getT();
  const canCorrect = hasPermission(user, "attendance");

  const scope = viewerScope(user, db.employees);
  const employees = employeesInScope(scope, db.employees).filter((e) => e.status === "active");
  const employeeIds = new Set(employees.map((e) => e.id));

  // a department head sees attendance details only when the admin switched them on for the account
  const records = scope.flags && !scope.flags.attendance ? [] : db.dailyAttendance.filter((a) => a.date === date && employeeIds.has(a.employeeId));
  const logs = await getAttendanceLogsForDate(date, employeeIds);
  const summary = attendanceSummary(records);

  // the day's exits in the middle of it and timed permissions, read the way the pay rules read them
  const ctx = await loadPayContext();
  const midDayInputs = await loadMidDayInputs(ctx, employees, [date]);
  const midDay: Record<string, MidDayAnalysis> = {};
  const classify: Record<string, ClassifyContext> = {};
  const canClassify = canApprove(user, "leaves");
  // the record-only notes HR left on this day's exits (audit entries, see exit-annotation.ts), shown to everyone
  const notes = latestAnnotations(
    await prisma.auditLogEntry.findMany({
      where: { AND: [{ oldValue: { startsWith: "exit-annotation:v1|" } }, { oldValue: { contains: `|${date}|` } }] },
      select: { oldValue: true, userName: true, timestamp: true, reason: true },
    }),
  );
  for (const r of records) {
    const employee = employees.find((e) => e.id === r.employeeId);
    if (!employee) continue;
    const a = midDayForDay(
      ctx,
      employee,
      { date, actualIn: r.actualIn ? new Date(r.actualIn) : null, actualOut: r.actualOut ? new Date(r.actualOut) : null, corrected: Boolean(r.correctionReason) },
      midDayInputs(r.employeeId, date),
    );
    if (a) {
      midDay[r.id] = a;
      // classifying an exit is offered only to who may approve leaves (admin, or HR holding "leaves"), on a stretch with
      // no permission yet and a return to measure it by; the notes already left on a stretch are shown to everyone
      const windows: ClassifyContext["windows"] = {};
      const annotations: ClassifyContext["annotations"] = {};
      for (const i of a.intervals) {
        const outIso = new Date(i.out).toISOString();
        const note = notes.get(`${r.employeeId}|${date}|${outIso}`);
        if (note) annotations[outIso] = { type: note.type, by: note.by, reason: note.reason };
        if (canClassify && !a.missingPunch && !i.permission && i.back) windows[outIso] = { ...exitWindow(new Date(i.out), new Date(i.back)), back: new Date(i.back).toISOString() };
      }
      if (Object.keys(windows).length > 0 || Object.keys(annotations).length > 0) classify[r.id] = { employeeId: r.employeeId, date, canClassify, windows, annotations };
    }
  }

  // the day's employees that need a punch review (who may approve leaves or attendance): a list, nothing is charged by it
  const review: Record<string, ReviewReason> = {};
  for (const d of await loadReviewForViewer(user, date, date)) review[d.employeeId] = d.reason;
  const canReview = canApprove(user, "attendance");

  // this day's absences HR hasn't confirmed yet (is it real, or a fingerprint problem?) — a list only, see absence-check.ts
  const needsAbsenceCheck: Record<string, boolean> = {};
  if (canSeeAbsenceCheck(user)) {
    for (const d of await loadAbsenceCheckForRange(user, date, date)) needsAbsenceCheck[d.employeeId] = true;
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t.attendance.title}
        description={t.attendance.description}
        actions={canCorrect ? <ManualAttendanceDialog employees={employees} /> : null}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <DateNav date={date} />
        <div className="grid grid-cols-3 gap-2 sm:flex sm:gap-3">
          <KpiCard label={t.attendance.present} value={summary.present + summary.late + summary.earlyLeave} icon={UserCheck} tone="success" href={`/attendance?date=${date}&status=present`} />
          <KpiCard label={t.attendance.late} value={summary.late} icon={Clock3} tone="warning" href={`/attendance?date=${date}&status=late`} />
          <KpiCard label={t.attendance.absent} value={summary.absent} icon={UserX} tone="destructive" href={`/attendance?date=${date}&status=absent`} />
          <KpiCard label={t.attendance.onLeave} value={summary.leave} icon={CalendarClock} tone="primary" href={`/attendance?date=${date}&status=leave`} />
          <KpiCard label={t.attendance.missingPunch} value={summary.missingPunch} icon={Fingerprint} tone="warning" href={`/attendance?date=${date}&status=missing_punch`} />
        </div>
      </div>

      <Tabs defaultValue={tab === "raw" ? "raw" : "daily"}>
        <TabsList>
          <TabsTrigger value="daily">{t.attendance.dailyTab}</TabsTrigger>
          <TabsTrigger value="raw">{t.attendance.rawTab}</TabsTrigger>
        </TabsList>
        <TabsContent value="daily">
          <DailyAttendanceTable
            key={`${date}:${initialStatus}`}
            records={records}
            employees={employees}
            departments={db.departments}
            canCorrect={canCorrect}
            initialStatus={initialStatus}
            midDay={midDay}
            classify={classify}
            review={review}
            canReview={canReview}
            needsAbsenceCheck={needsAbsenceCheck}
          />
        </TabsContent>
        <TabsContent value="raw">
          <RawLogsTable logs={logs} employees={employees} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
