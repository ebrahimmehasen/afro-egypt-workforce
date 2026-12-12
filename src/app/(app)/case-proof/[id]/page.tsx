import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Sparkles } from "lucide-react";
import { requireAccess } from "@/lib/auth";
import { canViewCaseProofNav } from "@/lib/case-proof/audience";
import { canEditCaseProof, canReviewCaseProof, loadCaseProof } from "@/lib/case-proof/data";
import { CaseReviewForm } from "@/components/case-proof/case-review-form";
import { getT } from "@/lib/i18n";
import { getLocale } from "@/lib/i18n/locale";
import { APP_TIME_ZONE, intlLocale } from "@/lib/i18n/format";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CasePhotos, CaseTextForm } from "@/components/case-proof/case-proof-flow";
import { CASE_PROOF_SEVERITY_BADGE, CASE_PROOF_STATUS_BADGE } from "@/lib/case-proof/config";

export default async function CaseProofDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAccess("/case-proof");
  if (!canViewCaseProofNav(user)) redirect("/dashboard");
  const t = await getT();
  const locale = await getLocale();
  const c = t.caseProof;
  const { id } = await params;
  // a case outside the viewer's departments is "not found", the same as one that does not exist
  const row = await loadCaseProof(user, id);
  if (!row) notFound();
  const dateFmt = new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: "medium", timeStyle: "short", timeZone: APP_TIME_ZONE });
  const canEdit = canEditCaseProof(user, row.createdById, row.status);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={`${c.title} — ${row.employees.map((e) => e.name).join("، ")}`}
        description={`${[...new Set(row.employees.map((e) => e.departmentName))].join("، ")} — ${row.createdByName} — ${dateFmt.format(row.createdAt)}`}
        actions={<Button asChild variant="outline"><Link href="/case-proof">{c.back}</Link></Button>}
      />
      <div className="grid gap-4 rounded-xl border bg-card p-4 md:grid-cols-2">
        <CasePhotos caseId={row.id} photos={row.photos} canEdit={canEdit} initialDraft={row.aiDraft} showAi={user.role === "admin"} />
        <div className="flex flex-col gap-3">
          <p className="text-sm" data-testid="case-employees">
            <span className="text-muted-foreground">{c.forEmployees} </span>
            {row.employees.map((e, i) => (
              <span key={e.id}>
                {i > 0 && "، "}
                <Link className="hover:underline" href={`/case-proof/employee/${e.id}`}>{e.name}</Link>
              </span>
            ))}
          </p>
          <div className="flex flex-wrap gap-2">
            <Badge variant={CASE_PROOF_STATUS_BADGE[row.status]}>{c.statuses[row.status]}</Badge>
            {row.aiGenerated && <Badge variant="outline" className="gap-1"><Sparkles className="h-3 w-3" />{c.aiBadgeSaved}</Badge>}
          </div>
          {row.reviewedAt && (
            <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm" data-testid="case-review-result">
              {c.statuses[row.status]} — {row.reviewedByName} — {dateFmt.format(row.reviewedAt)}
              {row.reviewNote && <span className="mt-1 block whitespace-pre-wrap text-muted-foreground">{row.reviewNote}</span>}
            </p>
          )}
          {canReviewCaseProof(user, row.status) && <CaseReviewForm id={row.id} />}
          {canEdit ? (
            <CaseTextForm
              id={row.id}
              initial={row.finalText ?? row.aiDraft ?? ""}
              aiGenerated={row.status === "draft" && row.aiGenerated}
              initialSeverity={row.severity}
              initialLossPercent={row.estimatedLossPercent}
            />
          ) : (
            <>
              <p className="whitespace-pre-wrap text-sm">{row.finalText ?? c.noText}</p>
              <div className="flex flex-wrap items-center gap-3 text-sm" data-testid="case-severity-readonly">
                <span className="text-muted-foreground">{c.severityLabel}:</span>
                {row.severity ? <Badge variant={CASE_PROOF_SEVERITY_BADGE[row.severity]}>{c.severities[row.severity]}</Badge> : <span>{c.severityNotSet}</span>}
                <span className="text-muted-foreground">{c.estimatedLossLabel}:</span>
                <span>{row.estimatedLossPercent != null ? `${row.estimatedLossPercent}%` : c.estimatedLossNotSet}</span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
