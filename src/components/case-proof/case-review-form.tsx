"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import { reviewCaseProof } from "@/lib/actions/case-proof";
import { useActionFeedback } from "@/hooks/use-action-feedback";
import { useT } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

function Buttons() {
  const { pending } = useFormStatus();
  const c = useT().caseProof;
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="submit" name="decision" value="accepted" disabled={pending}>{c.accept}</Button>
      <Button type="submit" name="decision" value="rejected" variant="outline" className="text-destructive" disabled={pending}>{c.reject}</Button>
    </div>
  );
}

/** HR or the system admin: accept or reject a case that is waiting, with an optional note. */
export function CaseReviewForm({ id }: { id: string }) {
  const c = useT().caseProof;
  const router = useRouter();
  const [state, formAction] = useActionState(reviewCaseProof, {});
  useActionFeedback(state, () => router.refresh());
  return (
    <form action={formAction} className="flex flex-col gap-2 rounded-lg border-2 border-warning/60 p-3" data-testid="case-review-form">
      <input type="hidden" name="id" value={id} />
      <p className="text-sm font-medium">{c.reviewTitle}</p>
      <Label htmlFor={`cp-note-${id}`} className="text-xs text-muted-foreground">{c.reviewNoteLabel}</Label>
      <Textarea id={`cp-note-${id}`} name="note" rows={2} maxLength={2000} />
      <Buttons />
    </form>
  );
}
