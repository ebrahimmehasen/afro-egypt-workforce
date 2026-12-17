import { prisma } from "@/lib/prisma";
import { requireAccess } from "@/lib/auth";
import { getDb } from "@/lib/data";
import { getT } from "@/lib/i18n";
import { canDecideBonuses } from "@/lib/permissions";
import { employeesInScope, rowsInScope, viewerScope } from "@/lib/scope";
import { loadPayContext } from "@/lib/pay-context";
import { payPeriodOf } from "@/lib/pay-rules";
import { today } from "@/lib/today";
import { bonusRows } from "@/lib/bonus-requests";
import { PageHeader } from "@/components/shared/page-header";
import { BonusesView, BonusFormDialog } from "@/components/bonuses/bonuses-view";

/** المكافآت: made by the system admin (in force at once) or by HR (in force once the system admin approves it). */
export default async function BonusesPage() {
  const user = await requireAccess("/bonuses");
  const [t, db, ctx, requests] = await Promise.all([
    getT(),
    getDb(),
    loadPayContext(),
    prisma.bonusRequest.findMany({ orderBy: { createdAt: "desc" } }),
  ]);
  const scope = viewerScope(user, db.employees);
  const employees = employeesInScope(scope, db.employees);
  const canDecide = canDecideBonuses(user);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t.nav.bonuses}
        description={canDecide ? t.bonuses.adminDescription : t.bonuses.hrDescription}
        actions={
          <BonusFormDialog
            employees={employees.filter((e) => e.status !== "terminated")}
            payMonth={payPeriodOf(today(), ctx.payPeriodStartDay)}
            canDecide={canDecide}
          />
        }
      />
      <BonusesView
        requests={rowsInScope(scope, bonusRows(requests, db.allowances))}
        names={Object.fromEntries(employees.map((e) => [e.id, e.name]))}
        canDecide={canDecide}
      />
    </div>
  );
}
