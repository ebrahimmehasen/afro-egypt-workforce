"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { updateOrgPlacement, updateRankPay } from "@/lib/actions/permissions";
import { useActionFeedback } from "@/hooks/use-action-feedback";
import { useT } from "@/components/providers/locale-provider";
import { RANK_LABEL_KEY } from "@/lib/org-rank";
import type { OrgRank } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

// The owner's two switches for the structure: one person's rank and pay view, and the pay view of a whole rank.

const selectCls = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring";

function Save() {
  const { pending } = useFormStatus();
  const t = useT();
  return (
    <Button type="submit" size="sm" disabled={pending}>
      {pending ? t.common.saving : t.common.save}
    </Button>
  );
}

export function OrgPlacementForm({ userId, rank, hidePay, ranks }: { userId: string; rank: OrgRank; hidePay: boolean | null; ranks: OrgRank[] }) {
  const t = useT();
  const [state, action] = useActionState(updateOrgPlacement, {});
  useActionFeedback(state);
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{t.org.placementTitle}</CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <input type="hidden" name="id" value={userId} />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="orgRank">{t.org.rankLabel}</Label>
            <select id="orgRank" name="orgRank" defaultValue={rank} className={selectCls}>
              {ranks.map((r) => (
                <option key={r} value={r}>
                  {t.org[RANK_LABEL_KEY[r]]}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="hidePay">{t.org.payLabel}</Label>
            <select id="hidePay" name="hidePay" defaultValue={hidePay === null ? "rank" : hidePay ? "hide" : "show"} className={selectCls}>
              <option value="rank">{t.org.payFollowsRank}</option>
              <option value="hide">{t.org.payHidden}</option>
              <option value="show">{t.org.payShown}</option>
            </select>
          </div>
          <Save />
        </form>
      </CardContent>
    </Card>
  );
}

export function RankPayForm({ hidden }: { hidden: Partial<Record<OrgRank, boolean>> }) {
  const t = useT();
  const [state, action] = useActionState(updateRankPay, {});
  useActionFeedback(state);
  const ranks: OrgRank[] = ["executive", "department_manager", "department_supervisor", "employee"];
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{t.org.rankPayTitle}</CardTitle>
        <p className="text-xs text-muted-foreground">{t.org.rankPayHint}</p>
      </CardHeader>
      <CardContent>
        <form action={action} className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {ranks.map((r) => (
              <label key={r} className="flex items-center gap-2 text-sm">
                <Checkbox name={`hide_${r}`} defaultChecked={Boolean(hidden[r])} />
                <span>
                  {t.org[RANK_LABEL_KEY[r]]}: {t.org.payHidden}
                </span>
              </label>
            ))}
          </div>
          <div>
            <Save />
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
