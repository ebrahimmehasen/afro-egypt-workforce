import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { requireAccess } from "@/lib/auth";
import { getDb } from "@/lib/data";
import { getT } from "@/lib/i18n";
import { getLocale } from "@/lib/i18n/locale";
import { translateLabel } from "@/lib/i18n/data-labels";
import { prisma } from "@/lib/prisma";
import { viewerScope } from "@/lib/scope";
import { buildOrgChart } from "@/lib/org-chart";
import { PageHeader } from "@/components/shared/page-header";
import { OrgChartView } from "@/components/org-chart/org-chart-view";

// «الهيكل الوظيفي» (owner, 23 Dec 2026): the whole structure for whoever opens the employees page, cut to the people
// that account may see, and never with pay.
export const dynamic = "force-dynamic";

export default async function OrgChartPage() {
  const user = await requireAccess("/employees");
  const [db, t, locale, accounts, supervisors] = await Promise.all([
    getDb(),
    getT(),
    getLocale(),
    prisma.user.findMany({ select: { id: true, name: true, role: true, orgRank: true, active: true, employeeId: true } }),
    prisma.departmentSupervisor.findMany({ select: { departmentId: true, employeeId: true } }),
  ]);
  const byDept = new Map<string, string[]>();
  for (const s of supervisors) byDept.set(s.departmentId, [...(byDept.get(s.departmentId) ?? []), s.employeeId]);
  const chart = buildOrgChart({
    accounts,
    employees: db.employees,
    departments: db.departments.map((d) => ({ ...d, name: translateLabel(d.name, locale) })),
    supervisors: byDept,
    scope: viewerScope(user, db.employees),
  });

  return (
    <div className="flex flex-col gap-4">
      <Link href="/employees" className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowRight className="h-4 w-4 rtl:rotate-180" />
        {t.nav.employees}
      </Link>
      <PageHeader title={t.org.title} description={t.org.description} />
      <OrgChartView chart={chart} />
    </div>
  );
}
