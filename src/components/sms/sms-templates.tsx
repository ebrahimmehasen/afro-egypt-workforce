"use client";

import { useActionState, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useLocale } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useActionFeedback } from "@/hooks/use-action-feedback";
import { addStarterSmsTemplates, deleteSmsTemplate, saveSmsTemplate } from "@/lib/actions/sms";
import { MAX_SMS_BODY } from "@/lib/sms/audience";

export function SmsTemplateDialog({ template }: { template?: { id: string; title: string; body: string } }) {
  const ar = useLocale() !== "en";
  const tr = (a: string, e: string) => (ar ? a : e);
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(saveSmsTemplate, {});
  useActionFeedback(state, () => setOpen(false));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {template ? (
          <Button size="sm" variant="outline" className="gap-1.5"><Pencil className="h-3.5 w-3.5" />{tr("تعديل", "Edit")}</Button>
        ) : (
          <Button size="sm" className="gap-1.5"><Plus className="h-4 w-4" />{tr("قالب جديد", "New template")}</Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>{template ? tr("تعديل القالب", "Edit template") : tr("قالب جديد", "New template")}</DialogTitle></DialogHeader>
        <form action={action} className="flex flex-col gap-3">
          {template && <input type="hidden" name="id" value={template.id} />}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="smst-title">{tr("العنوان", "Title")}</Label>
            <Input id="smst-title" name="title" defaultValue={template?.title ?? ""} required maxLength={120} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="smst-body">{tr("نص الرسالة", "Message")}</Label>
            <Textarea id="smst-body" name="body" defaultValue={template?.body ?? ""} rows={5} required maxLength={MAX_SMS_BODY} />
          </div>
          <Button type="submit" disabled={pending}>{tr("حفظ", "Save")}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteSmsTemplateButton({ id }: { id: string }) {
  const ar = useLocale() !== "en";
  const [state, action, pending] = useActionState(deleteSmsTemplate, {});
  useActionFeedback(state, () => undefined);
  return (
    <form action={action} onSubmit={(e) => { if (!confirm(ar ? "حذف القالب؟" : "Delete this template?")) e.preventDefault(); }}>
      <input type="hidden" name="id" value={id} />
      <Button type="submit" size="sm" variant="outline" disabled={pending} className="gap-1.5 text-destructive"><Trash2 className="h-3.5 w-3.5" />{ar ? "حذف" : "Delete"}</Button>
    </form>
  );
}

export function StarterSmsTemplatesButton() {
  const ar = useLocale() !== "en";
  const [state, action, pending] = useActionState(addStarterSmsTemplates, {});
  useActionFeedback(state, () => undefined);
  return (
    <form action={action}><Button type="submit" size="sm" variant="outline" disabled={pending}>{ar ? "إضافة قوالب جاهزة" : "Add starter templates"}</Button></form>
  );
}
