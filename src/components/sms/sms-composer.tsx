"use client";

import { useActionState, useState } from "react";
import { useLocale } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useActionFeedback } from "@/hooks/use-action-feedback";
import { sendSms } from "@/lib/actions/sms";
import { MAX_SMS_BODY } from "@/lib/sms/audience";

interface Opt { id: string; name: string }
interface Props {
  employees: Opt[];
  departments: Opt[];
  categories: Opt[];
  templates: { id: string; title: string; body: string }[];
  providerReady: boolean;
}

const selectCls = "h-9 rounded-md border border-input bg-background px-3 text-sm";

export function SmsComposer({ employees, departments, categories, templates, providerReady }: Props) {
  const ar = useLocale() !== "en";
  const tr = (a: string, e: string) => (ar ? a : e);
  const [state, action, pending] = useActionState(sendSms, {});
  useActionFeedback(state, () => undefined);
  const [kind, setKind] = useState("all");
  const [body, setBody] = useState("");
  const refOptions = kind === "employee" ? employees : kind === "department" ? departments : kind === "category" ? categories : [];
  return (
    <form action={action} className="flex flex-col gap-3" data-testid="sms-composer">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="sms-audience">{tr("المستلمون", "Recipients")}</Label>
          <select id="sms-audience" name="audience" value={kind} onChange={(e) => setKind(e.target.value)} className={selectCls}>
            <option value="all">{tr("كل الموظفين", "All employees")}</option>
            <option value="category">{tr("فئة", "A category")}</option>
            <option value="department">{tr("قسم", "A department")}</option>
            <option value="employee">{tr("موظف واحد", "One employee")}</option>
          </select>
        </div>
        {kind !== "all" && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sms-ref">{tr("اختار", "Choose")}</Label>
            <select id="sms-ref" name="ref" defaultValue="" className={selectCls} required>
              <option value="" disabled>{tr("اختار…", "Choose…")}</option>
              {refOptions.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </div>
        )}
      </div>
      {templates.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="sms-template">{tr("قالب جاهز", "Template")}</Label>
          <select id="sms-template" className={selectCls} defaultValue="" onChange={(e) => { const t = templates.find((x) => x.id === e.target.value); if (t) setBody(t.body); }}>
            <option value="">{tr("بدون قالب", "No template")}</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
          </select>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="sms-body">{tr("نص الرسالة", "Message")}</Label>
        <Textarea id="sms-body" name="body" rows={5} value={body} onChange={(e) => setBody(e.target.value)} maxLength={MAX_SMS_BODY} required />
        <span className="text-xs text-muted-foreground">{body.length}/{MAX_SMS_BODY}</span>
      </div>
      <Button type="submit" disabled={pending} data-testid="sms-submit">
        {providerReady ? tr("إرسال", "Send") : tr("تسجيل في السجل (مش هيتبعت)", "Record in the log (will not be sent)")}
      </Button>
    </form>
  );
}
