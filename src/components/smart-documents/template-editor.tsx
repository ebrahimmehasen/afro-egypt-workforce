"use client";

import { useActionState, useRef, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useLocale } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useActionFeedback } from "@/hooks/use-action-feedback";
import { addStarterTemplates, deleteTemplate, saveTemplate } from "@/lib/actions/smart-documents";
import { PLACEHOLDERS } from "@/lib/smart-documents/render";

export interface TemplateView {
  id: string;
  title: string;
  body: string;
  active: boolean;
}

/** Create or edit one template. The field buttons insert {{field}} where the cursor is. */
export function TemplateDialog({ template }: { template?: TemplateView }) {
  const locale = useLocale();
  const ar = locale !== "en";
  const tr = (a: string, e: string) => (ar ? a : e);
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(saveTemplate, {});
  useActionFeedback(state, () => setOpen(false));
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const insert = (key: string) => {
    const el = bodyRef.current;
    if (!el) return;
    const token = `{{${key}}}`;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    el.setRangeText(token, start, end, "end");
    el.focus();
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {template ? (
          <Button size="sm" variant="outline" className="gap-1.5"><Pencil className="h-3.5 w-3.5" />{tr("تعديل", "Edit")}</Button>
        ) : (
          <Button size="sm" className="gap-1.5"><Plus className="h-4 w-4" />{tr("نموذج جديد", "New template")}</Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{template ? tr("تعديل النموذج", "Edit template") : tr("نموذج جديد", "New template")}</DialogTitle></DialogHeader>
        <form action={action} className="flex flex-col gap-3">
          {template && <input type="hidden" name="id" value={template.id} />}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tpl-title">{tr("عنوان الورقة", "Paper title")}</Label>
            <Input id="tpl-title" name="title" defaultValue={template?.title ?? ""} required maxLength={191} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tpl-body">{tr("نص الورقة", "Text of the paper")}</Label>
            <p className="text-xs text-muted-foreground">{tr("اضغط على اسم الحقل ليتحط في النص، وهيتملى ببيانات الموظف وقت الطباعة.", "Click a field name to put it in the text; it is filled with the employee's data when printed.")}</p>
            <div className="flex flex-wrap gap-1.5" data-testid="placeholder-buttons">
              {PLACEHOLDERS.map((p) => (
                <Button key={p.key} type="button" size="sm" variant="secondary" className="h-7 px-2 text-xs" onClick={() => insert(p.key)}>
                  {ar ? p.ar : p.en}
                </Button>
              ))}
            </div>
            <Textarea id="tpl-body" name="body" ref={bodyRef} defaultValue={template?.body ?? ""} required rows={14} maxLength={200000} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch name="active" defaultChecked={template?.active ?? true} />
            {tr("متاح للطباعة", "Available to print")}
          </label>
          <Button type="submit" disabled={pending}>{tr("حفظ", "Save")}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteTemplateButton({ id }: { id: string }) {
  const locale = useLocale();
  const [state, action, pending] = useActionState(deleteTemplate, {});
  useActionFeedback(state, () => undefined);
  return (
    <form action={action} onSubmit={(e) => { if (!confirm(locale === "en" ? "Delete this template? Papers already printed are kept." : "حذف النموذج؟ الأوراق المطبوعة قبل كده هتفضل محفوظة.")) e.preventDefault(); }}>
      <input type="hidden" name="id" value={id} />
      <Button type="submit" size="sm" variant="outline" disabled={pending} className="gap-1.5 text-destructive"><Trash2 className="h-3.5 w-3.5" />{locale === "en" ? "Delete" : "حذف"}</Button>
    </form>
  );
}

export function StarterTemplatesButton() {
  const locale = useLocale();
  const [state, action, pending] = useActionState(addStarterTemplates, {});
  useActionFeedback(state, () => undefined);
  return (
    <form action={action}>
      <Button type="submit" size="sm" variant="outline" disabled={pending}>{locale === "en" ? "Add starter templates" : "إضافة نماذج جاهزة"}</Button>
    </form>
  );
}
