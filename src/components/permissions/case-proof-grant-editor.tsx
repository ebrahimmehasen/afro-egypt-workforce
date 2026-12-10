"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { updateCaseProofGrant } from "@/lib/actions/permissions";
import { useActionFeedback } from "@/hooks/use-action-feedback";
import { useT } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

function SubmitButton() {
  const { pending } = useFormStatus();
  const t = useT();
  return <Button type="submit" size="sm" disabled={pending}>{pending ? t.common.saving : t.common.save}</Button>;
}

/** The one permission an employee account can be given: «إثبات الحالة», for the departments picked. */
export function CaseProofGrantEditor({
  userId,
  granted,
  departmentIds,
  departments,
}: {
  userId: string;
  granted: boolean;
  departmentIds: string[];
  departments: { id: string; name: string }[];
}) {
  const t = useT();
  const [state, formAction] = useActionState(updateCaseProofGrant, {});
  useActionFeedback(state);
  const [on, setOn] = useState(granted);
  const [picked, setPicked] = useState<Set<string>>(new Set(departmentIds));
  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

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
          <div className="flex flex-col gap-2 border-t border-border pt-3">
            <Label className="text-xs text-muted-foreground">{t.permissions.departmentsLabel}</Label>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
              {departments.map((d) => (
                <label key={d.id} className="flex items-center gap-2 text-sm">
                  <Checkbox name={`dept_${d.id}`} checked={picked.has(d.id)} onCheckedChange={() => toggle(d.id)} />
                  <span>{d.name}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex justify-end">
            <SubmitButton />
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
