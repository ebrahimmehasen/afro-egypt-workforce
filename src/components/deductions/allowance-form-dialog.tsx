"use client";

import { EmployeePicker } from "@/components/shared/employee-picker";
import { useFormStatus } from "react-dom";
import { useActionState, useState } from "react";
import { Plus } from "lucide-react";
import { createAllowance } from "@/lib/actions/allowances";
import { useActionFeedback, keepFilledFields } from "@/hooks/use-action-feedback";
import { useT } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { AllowanceType, Employee } from "@/lib/types";

function SubmitButton() {
  const { pending } = useFormStatus();
  const t = useT();
  return <Button type="submit" disabled={pending}>{pending ? t.common.saving : t.deductions.submitAllowance}</Button>;
}

// a bonus is made on its own page (/bonuses)
const ALLOWANCE_TYPES: AllowanceType[] = ["transport", "meal", "fixed", "incentive"];

export function AllowanceFormDialog({ employees }: { employees: Employee[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<AllowanceType>("incentive");
  const [state, formAction] = useActionState(createAllowance, {});
  useActionFeedback(state, () => setOpen(false));

  const typeLabels: Record<AllowanceType, string> = {
    transport: t.allowanceTypes.transport,
    meal: t.allowanceTypes.meal,
    fixed: t.allowanceTypes.fixed,
    incentive: t.allowanceTypes.incentive,
    bonus: t.allowanceTypes.bonus,
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="gold" className="gap-2"><Plus className="h-4 w-4" />{t.deductions.addAllowance}</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{t.deductions.dialogAllowanceTitle}</DialogTitle></DialogHeader>
        <form action={formAction} ref={keepFilledFields} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label>{t.common.employee}</Label>
            <EmployeePicker employees={employees} defaultValue={employees[0]?.id} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>{t.deductions.formType}</Label>
            <Select name="type" value={type} onValueChange={(v) => setType(v as AllowanceType)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {ALLOWANCE_TYPES.map((value) => (
                  <SelectItem key={value} value={value}>{typeLabels[value]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{t.deductions.recurringHint}</p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="amount">{t.deductions.formAmount}</Label>
            <Input id="amount" name="amount" type="number" min={1} required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="notes">{t.common.optionalNotes}</Label>
            <Textarea id="notes" name="notes" />
          </div>
          <DialogFooter><SubmitButton /></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
