import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAccess } from "@/lib/auth";
import { canUseCaseProof, canViewCaseProofNav, isCaseProofReviewer } from "@/lib/case-proof/audience";
import { employeesForCaseProof } from "@/lib/case-proof/access";
import { loadCaseProofs } from "@/lib/case-proof/data";
import { getT } from "@/lib/i18n";
import { getLocale } from "@/lib/i18n/locale";
import { APP_TIME_ZONE, intlLocale } from "@/lib/i18n/format";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CaseProofFlow } from "@/components/case-proof/case-proof-flow";
import { CASE_PROOF_SEVERITY_BADGE, CASE_PROOF_STATUS_BADGE } from "@/lib/case-proof/config";

export default async function CaseProofPage() {
  const user = await requireAccess("/case-proof");
  // the admin, a department supervisor with the raise switch on, or an HR account with its view switch on (read-only)
  if (!canViewCaseProofNav(user)) redirect("/dashboard");
  const canRaise = canUseCaseProof(user);
  const reviewer = isCaseProofReviewer(user);
  const t = await getT();
  const locale = await getLocale();
  const c = t.caseProof;
  const [employees, loaded] = await Promise.all([employeesForCaseProof(user), loadCaseProofs(user)]);
  // the ones waiting for a decision first
  const cases = [...loaded].sort((a, b) => Number(b.status === "raised") - Number(a.status === "raised"));
  const dateFmt = new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: "medium", timeStyle: "short", timeZone: APP_TIME_ZONE });

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={c.title} description={c.subtitle} />
      <p className="rounded-lg border-2 border-warning/60 bg-warning/10 px-3 py-2 text-sm font-medium" data-testid="case-proof-no-effect">{c.noEffect}</p>
      {canRaise && <CaseProofFlow showAi={user.role === "admin"} employees={employees.map((e) => ({ id: e.id, name: e.name, employeeNumber: e.employeeNumber }))} />}
      {!reviewer && <p className="rounded-lg border bg-card p-3 text-sm text-muted-foreground" data-testid="case-proof-sender-hint">{c.senderHint}</p>}
      {reviewer && !canRaise && <p className="rounded-lg border bg-card p-3 text-sm text-muted-foreground" data-testid="case-proof-readonly">{c.readOnlyHint}</p>}

      {(reviewer || cases.length > 0) && <h2 className="mt-2 font-semibold">{reviewer ? c.list : c.myDrafts}</h2>}
      {!reviewer && cases.length === 0 ? null : cases.length === 0 ? (
        <p className="rounded-lg border bg-card p-6 text-center text-sm text-muted-foreground">{c.emptyList}</p>
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{c.columns.employee}</TableHead>
                <TableHead>{c.columns.department}</TableHead>
                <TableHead>{c.columns.by}</TableHead>
                <TableHead>{c.columns.date}</TableHead>
                <TableHead>{c.columns.status}</TableHead>
                <TableHead>{c.columns.severity}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cases.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-medium"><Link className="hover:underline" href={`/case-proof/${row.id}`}>{row.employees.map((e) => e.name).join("، ")}</Link></TableCell>
                  <TableCell>{[...new Set(row.employees.map((e) => e.departmentName))].join("، ")}</TableCell>
                  <TableCell>{row.createdByName}</TableCell>
                  <TableCell>{dateFmt.format(row.createdAt)}</TableCell>
                  <TableCell><Badge variant={CASE_PROOF_STATUS_BADGE[row.status]}>{c.statuses[row.status]}</Badge></TableCell>
                  <TableCell>
                    {row.severity ? <Badge variant={CASE_PROOF_SEVERITY_BADGE[row.severity]}>{c.severities[row.severity]}</Badge> : <span className="text-xs text-muted-foreground">{c.severityNotSet}</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
