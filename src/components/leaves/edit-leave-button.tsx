"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Pencil } from "lucide-react";
import { updateLeave } from "@/lib/actions/leaves";
import { keepFilledFields, useActionFeedback } from "@/hooks/use-action-feedback";
import { useT } from "@/components/providers/locale-provider";
import { leaveTypeLabel } from "@/lib/i18n/labels";
import { editableLeaveTypes } from "@/lib/leave-types";
import type { Leave } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

function SubmitButton() {
  const { pending } = useFormStatus();
  const t = useT();
  return <Button type="submit" disabled={pending}>{pending ? t.common.saving : t.common.save}</Button>;
}

function EditLeaveForm({ leave, onDone }: { leave: Leave; onDone: () => void }) {
  const t = useT();
  const [state, formAction] = useActionState(updateLeave, {});
  useActionFeedback(state, onDone);
  return (
    <form action={formAction} ref={keepFilledFields} className="flex flex-col gap-4">
      <input type="hidden" name="id" value={leave.id} />
      <div className="flex flex-col gap-1.5">
        <Label>{t.leaves.formType}</Label>
        <Select name="type" defaultValue={leave.type}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            {editableLeaveTypes(leave.type).map((type) => <SelectItem key={type} value={type}>{leaveTypeLabel(type, t)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`from-${leave.id}`}>{t.leaves.formFrom}</Label>
          <Input id={`from-${leave.id}`} name="from" type="date" defaultValue={leave.from} required />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`to-${leave.id}`}>{t.leaves.formTo}</Label>
          <Input id={`to-${leave.id}`} name="to" type="date" defaultValue={leave.to} required />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`reason-${leave.id}`}>{t.leaves.formReason} <span className="text-xs font-normal text-muted-foreground">({t.common.optional})</span></Label>
        <Textarea id={`reason-${leave.id}`} name="reason" defaultValue={leave.reason} />
      </div>
      {leave.status === "approved" && (
        <p role="note" className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">{t.leaves.editApprovedHint}</p>
      )}
      <DialogFooter><SubmitButton /></DialogFooter>
    </form>
  );
}

/** Correct a leave's type, days or reason: the system admin or HR. The employee and the decision stay as they are. */
export function EditLeaveButton({ leave, name }: { leave: Leave; name: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="icon" variant="ghost" title={t.leaves.editTitle} aria-label={t.leaves.editTitle}><Pencil className="h-4 w-4" /></Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{t.leaves.editTitle} — {name}</DialogTitle></DialogHeader>
        <EditLeaveForm leave={leave} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
