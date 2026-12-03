"use client";

import { useActionState } from "react";
import { MessageSquare } from "lucide-react";
import { useLocale } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useActionFeedback } from "@/hooks/use-action-feedback";
import { saveApprovalSmsTemplates } from "@/lib/actions/sms";
import { APPROVAL_SMS_EVENTS, MAX_APPROVAL_SMS, type ApprovalSmsEvent } from "@/lib/sms/approval";

const LABELS: Record<ApprovalSmsEvent, [string, string]> = {
  leave_approved: ["بعد الموافقة على إجازة", "After a leave is approved"],
  leave_rejected: ["بعد رفض إجازة", "After a leave is rejected"],
  overtime_approved: ["بعد الموافقة على إضافي", "After overtime is approved"],
  overtime_rejected: ["بعد رفض إضافي", "After overtime is rejected"],
};

/** Settings: the SMS an employee gets after a decision about their request. Each one is a switch (off by default). */
export function ApprovalSmsSection({ rows, canManage }: { rows: { eventKey: ApprovalSmsEvent; body: string; enabled: boolean }[]; canManage: boolean }) {
  const ar = useLocale() !== "en";
  const tr = (a: string, e: string) => (ar ? a : e);
  const [state, action] = useActionState(saveApprovalSmsTemplates, {});
  useActionFeedback(state);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><MessageSquare className="h-5 w-5 text-primary" />{tr("رسائل الموظف بعد القرار", "SMS to the employee after a decision")}</CardTitle>
        <CardDescription>
          {tr("بعد كل موافقة أو رفض يخص الموظف. اكتب النص كما تحب، وتقدر تستخدم {name} {type} {from} {to} {hours} {by}. مقفولة افتراضياً، ومزود الرسائل لسه مش متوصل: بتتسجل في سجل الرسائل بس.", "After every decision about the employee. Edit the text; you may use {name} {type} {from} {to} {hours} {by}. Off by default, and no provider is connected yet: messages are only recorded in the SMS log.")}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} className="flex flex-col gap-4">
          <fieldset disabled={!canManage} className="flex flex-col gap-4">
            {rows.map((r) => (
              <div key={r.eventKey} className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor={`ap-${r.eventKey}`}>{tr(...LABELS[r.eventKey])}</Label>
                  <label className="flex items-center gap-2 text-sm"><Switch name={`enabled_${r.eventKey}`} defaultChecked={r.enabled} />{tr("مفعّل", "On")}</label>
                </div>
                <Textarea id={`ap-${r.eventKey}`} name={`body_${r.eventKey}`} defaultValue={r.body} rows={2} maxLength={MAX_APPROVAL_SMS} required />
              </div>
            ))}
          </fieldset>
          {canManage && <div><Button type="submit">{tr("حفظ", "Save")}</Button></div>}
        </form>
      </CardContent>
    </Card>
  );
}
export { APPROVAL_SMS_EVENTS };
