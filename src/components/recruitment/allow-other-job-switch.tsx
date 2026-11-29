"use client";

import { useActionState } from "react";
import { useT } from "@/components/providers/locale-provider";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { useActionFeedback } from "@/hooks/use-action-feedback";
import { setAllowOtherJob } from "@/lib/actions/recruitment";

/** The switch that adds an "Another job" choice to the public application form. Default off. */
export function AllowOtherJobSwitch({ initial }: { initial: boolean }) {
  const t = useT();
  const c = t.recruitment.admin.recruitmentCard;
  const [state, formAction] = useActionState(setAllowOtherJob, {});
  useActionFeedback(state, () => undefined);
  return (
    <form action={formAction} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 p-3">
      <label className="flex items-start gap-2 text-sm">
        <Switch name="allowOtherJob" defaultChecked={initial} />
        <span className="flex flex-col">
          <span className="font-medium">{c.allowOtherLabel}</span>
          <span className="text-xs text-muted-foreground">{c.allowOtherHint}</span>
        </span>
      </label>
      <Button type="submit" size="sm">{t.common?.save ?? "OK"}</Button>
    </form>
  );
}
