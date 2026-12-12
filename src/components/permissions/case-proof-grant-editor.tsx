"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { updateCaseProofGrant } from "@/lib/actions/permissions";
import { useActionFeedback } from "@/hooks/use-action-feedback";
import { useT } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";

function SubmitButton() {
  const { pending } = useFormStatus();
  const t = useT();
  return <Button type="submit" size="sm" disabled={pending}>{pending ? t.common.saving : t.common.save}</Button>;
}

/** The one permission an employee account can be given: «إثبات الحالة», for any employee of the company. */
export function CaseProofGrantEditor({
  userId,
  granted,
  departmentIds,
}: {
  userId: string;
  granted: boolean;
  departmentIds: string[];
  /** Kept on the account unchanged. */
  departments?: { id: string; name: string }[];
}) {
  const t = useT();
  const [state, formAction] = useActionState(updateCaseProofGrant, {});
  useActionFeedback(state);
  const [on, setOn] = useState(granted);
  const picked = new Set(departmentIds);

  return (
    <Card>
      <CardContent className="p-5">
        <form action={formAction} className="flex flex-col gap-4">
          <input type="hidden" name="id" value={userId} />
          <label className="flex items-center gap-2 text-sm font-medium">
            <Checkbox name="caseProofGrant" checked={on} onCheckedChange={(v) => setOn(v === true)} />
            <span>{t.permissions.caseProofLabel}</span>
          </label>
          <p className="text-xs text-muted-foreground">{t.permissions.caseProofHint}</p>
          {/* the departments the account is linked to are kept as they are: the permission itself is company-wide */}
          {[...picked].map((d) => <input key={d} type="hidden" name={`dept_${d}`} value="on" />)}
          <div className="flex justify-end">
            <SubmitButton />
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
