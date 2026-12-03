"use client";

import { useActionState } from "react";
import { useT } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { generateCvSummary, type CvSummaryState } from "@/lib/actions/recruitment";
import { Sparkles } from "lucide-react";

/** The drafted AI brief of one application, for HR/admin only. Rendered only when the Settings switch is on. The draft is
 *  generated on demand (a click, never on page view), shown next to its source note, and never stored or treated as a decision. */
export function CvSummaryPanel({ applicationId }: { applicationId: string }) {
  const t = useT();
  const c = t.recruitment.admin.cvSummary;
  const [state, formAction, pending] = useActionState<CvSummaryState, FormData>(generateCvSummary, {});
  return (
    <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <div className="flex items-center gap-2">
        <h2 className="font-semibold">{c.title}</h2>
        <Badge variant="outline">{c.draftBadge}</Badge>
      </div>
      <p className="text-xs text-muted-foreground">{c.intro}</p>
      <form action={formAction}>
        <input type="hidden" name="applicationId" value={applicationId} />
        <Button type="submit" size="sm" variant="outline" className="gap-1.5" disabled={pending}>
          <Sparkles className="h-3.5 w-3.5" />
          {pending ? c.generating : c.generate}
        </Button>
      </form>
      {state.summary && (
        <>
          <p className="whitespace-pre-wrap rounded-md border bg-muted/30 p-3 text-sm">{state.summary}</p>
          {state.flagged && <p className="text-xs font-medium text-amber-600">{c.flagged}</p>}
        </>
      )}
      {state.reason === "not_configured" && <p className="text-xs text-muted-foreground">{c.notConfigured}</p>}
      {state.reason && state.reason !== "not_configured" && state.reason !== "off" && <p className="text-xs text-destructive">{c.failed}</p>}
      {state.error && <p className="text-xs text-destructive">{state.error}</p>}
      <p className="text-xs text-muted-foreground">{c.sourceNote}</p>
    </section>
  );
}
