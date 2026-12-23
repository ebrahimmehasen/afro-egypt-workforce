import { getDb } from "@/lib/data";
import { requireAccess } from "@/lib/auth";
import Link from "next/link";
import { seesPay, viewerScope } from "@/lib/scope";
import { hasPermission } from "@/lib/permissions";
import { formatEGP } from "@/lib/constants";
import { getAttendanceByDepartment } from "@/lib/selectors";
import { getT, format } from "@/lib/i18n";
import { getLocale } from "@/lib/i18n/locale";
import { translateLabel } from "@/lib/i18n/data-labels";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { DepartmentFormDialog } from "@/components/departments/department-form-dialog";
import { DeleteDepartmentButton } from "@/components/departments/delete-department-button";
import { CardActions, ClickableCard } from "@/components/departments/department-card-link";
import { canViewDepartment, visibleDepartments } from "@/lib/department-report";
import { Building2, Users, Wallet, Percent } from "lucide-react";

export default async function DepartmentsPage() {
  const db = await getDb();
  const user = await requireAccess("/departments");
  const t = await getT();
  const locale = await getLocale();
  const scope = viewerScope(user, db.employees);
  // a scoped account (a department manager with assigned departments) reads only: no edit, no payroll cost
  const scoped = !scope.all || !seesPay(scope);
  const canEdit = hasPermission(user, "departments") && scope.all;
  const rates = await getAttendanceByDepartment(scope);

  const managerOptions = db.employees
    .filter((e) => e.status !== "terminated")
    .map((e) => ({ id: e.id, name: e.name, employeeNumber: e.employeeNumber }))
    .sort((a, b) => a.name.localeCompare(b.name, locale === "ar" ? "ar" : "en"));

  const rows = visibleDepartments(db.departments, user).map((dept) => {
    const employees = db.employees.filter((e) => e.departmentId === dept.id);
    const payrollRecords = db.payrollRecords.filter((r) => employees.some((e) => e.id === r.employeeId));
    const cost = payrollRecords.reduce((sum, r) => sum + r.netSalary, 0);
    const rate = rates.find((r) => r.department === dept.name)?.rate ?? 0;
    return { dept, employeeCount: employees.length, cost, rate };
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t.departments.title}
        description={format(t.departments.totalCount, { count: rows.length })}
        actions={canEdit ? <DepartmentFormDialog employees={managerOptions} /> : null}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map(({ dept, employeeCount, cost, rate }) => {
          // a department inside the account's departments opens its report (/departments/[id])
          const reportHref = canViewDepartment(scope, user, dept.id) ? `/departments/${encodeURIComponent(dept.id)}` : null;
          const card = (
          <Card key={dept.id} className={reportHref ? "h-full transition-colors hover:border-primary/50" : undefined}>
            <CardContent className="flex flex-col gap-4 p-5">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Building2 className="h-[18px] w-[18px]" />
                  </div>
                  <div>
                    {reportHref ? (
                      <Link href={reportHref} className="font-semibold text-foreground hover:underline" aria-label={`${t.departmentReport.openReport}: ${translateLabel(dept.name, locale)}`}>
                        {translateLabel(dept.name, locale)}
                      </Link>
                    ) : (
                      <p className="font-semibold text-foreground">{translateLabel(dept.name, locale)}</p>
                    )}
                    <p className="text-xs text-muted-foreground">{dept.managerName ?? "—"}</p>
                  </div>
                </div>
                {canEdit && (
                  <CardActions>
                    <DepartmentFormDialog department={dept} employees={managerOptions} />
                    <DeleteDepartmentButton id={dept.id} name={translateLabel(dept.name, locale)} />
                  </CardActions>
                )}
              </div>
              <div className={`grid gap-2 text-center ${scoped ? "grid-cols-2" : "grid-cols-3"}`}>
                <Stat icon={Users} label={t.departments.statEmployees} value={String(employeeCount)} />
                {/* payroll cost is company-wide eyes only: a scoped department manager does not see it */}
                {!scoped && <Stat icon={Wallet} label={t.departments.statPayrollCost} value={formatEGP(cost, locale)} />}
                <Stat icon={Percent} label={t.departments.statAttendanceRate} value={`${rate}%`} />
              </div>
            </CardContent>
          </Card>
          );
          return reportHref ? (
            <ClickableCard key={dept.id} href={reportHref}>
              {card}
            </ClickableCard>
          ) : (
            card
          );
        })}
      </div>
    </div>
  );
}

function Stat({ icon: Icon, label, value }: { icon: typeof Users; label: string; value: string }) {
  return (
    <div className="flex flex-col items-center gap-1 rounded-lg bg-muted/50 p-2">
      <Icon className="h-4 w-4 text-muted-foreground" />
      <span className="text-xs font-semibold tabular-nums">{value}</span>
      <span className="text-[10px] text-muted-foreground">{label}</span>
    </div>
  );
}
