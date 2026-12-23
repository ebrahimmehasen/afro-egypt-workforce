import { getDb } from "@/lib/data";
import { requireAccess } from "@/lib/auth";
import { employeesInScope, rowsInScope, seesPay, viewerScope } from "@/lib/scope";
import { getT } from "@/lib/i18n";
import { getLocale } from "@/lib/i18n/locale";
import { translateLabel } from "@/lib/i18n/data-labels";
import { PageHeader } from "@/components/shared/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AttendanceReport } from "@/components/reports/attendance-report";
import { OvertimeReport } from "@/components/reports/overtime-report";
import { DeductionsReport } from "@/components/reports/deductions-report";
import { PayrollReport } from "@/components/reports/payroll-report";
import { currentYearMonth } from "@/lib/today";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; from?: string; to?: string; status?: string }>;
}) {
  const db = await getDb();
  const user = await requireAccess("/reports");
  const t = await getT();
  const locale = await getLocale();
  const ym = currentYearMonth();
  const period =
    db.payrollPeriods.find((p) => p.year === ym.year && p.month === ym.month) ?? db.payrollPeriods[0];

  const scope = viewerScope(user, db.employees);
  const employees = employeesInScope(scope, db.employees);
  const dailyAttendance = rowsInScope(scope, db.dailyAttendance);
  // hidden pay: the money tabs are left out, and overtime keeps its hours without amounts
  const showPay = seesPay(scope);
  const overtime = rowsInScope(scope, db.overtime).map((o) => (showPay ? o : { ...o, hourlyRate: 0, amount: 0, originalAmount: undefined }));
  const deductions = rowsInScope(scope, db.deductions);
  const payrollRecords = rowsInScope(
    scope,
    period ? db.payrollRecords.filter((r) => r.periodId === period.id) : [],
  );

  const sp = await searchParams;
  const initialTab = !showPay && (sp.tab === "payroll" || sp.tab === "deductions") ? "attendance" : (sp.tab ?? "attendance");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t.reports.title} description={t.reports.description} />

      <Tabs key={initialTab} defaultValue={initialTab}>
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="attendance">{t.reports.tabAttendance}</TabsTrigger>
          <TabsTrigger value="overtime">{t.reports.tabOvertime}</TabsTrigger>
          {showPay && <TabsTrigger value="deductions">{t.reports.tabDeductions}</TabsTrigger>}
          {showPay && <TabsTrigger value="payroll">{t.reports.tabPayroll}</TabsTrigger>}
        </TabsList>

        <TabsContent value="attendance">
          <AttendanceReport
            key={`${sp.from ?? ""}:${sp.to ?? ""}:${sp.status ?? ""}`}
            records={dailyAttendance}
            employees={employees}
            departments={db.departments}
            initialFrom={sp.from}
            initialTo={sp.to}
            initialStatus={sp.status}
          />
        </TabsContent>
        <TabsContent value="overtime">
          <OvertimeReport records={overtime} employees={employees} />
        </TabsContent>
        {showPay && <TabsContent value="deductions">
          <DeductionsReport deductions={deductions} employees={employees} />
        </TabsContent>}
        {showPay && <TabsContent value="payroll">
          <PayrollReport records={payrollRecords} employees={employees} periodLabel={translateLabel(period?.label ?? "-", locale)} />
        </TabsContent>}
      </Tabs>
    </div>
  );
}
