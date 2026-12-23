"use client";

import { useFormStatus } from "react-dom";
import { useActionState, useState } from "react";
import { Plus, Pencil } from "lucide-react";
import { createDepartment, updateDepartment } from "@/lib/actions/departments";
import { useActionFeedback, keepFilledFields } from "@/hooks/use-action-feedback";
import { useT } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";
import { Department } from "@/lib/types";

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  const t = useT();
  return <Button type="submit" disabled={pending}>{pending ? t.common.saving : label}</Button>;
}

const selectCls = "h-10 rounded-md border border-input bg-background px-3 text-sm";

export interface ManagerOption {
  id: string;
  name: string;
  employeeNumber: string;
}

export function DepartmentFormDialog({
  department,
  employees,
}: {
  department?: Department;
  employees: ManagerOption[];
}) {
  const t = useT();
  // Blank when the head was cleared or is no longer selectable (e.g. terminated),
  // so the form forces a real pick.
  const currentManager = employees.some((e) => e.id === department?.managerId) ? department?.managerId : "";
  const [open, setOpen] = useState(false);
  const action = department ? updateDepartment : createDepartment;
  const [state, formAction] = useActionState(action, {});
  useActionFeedback(state, () => setOpen(false));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {department ? (
          <Button variant="ghost" size="icon" aria-label={t.common.edit}><Pencil className="h-4 w-4" /></Button>
        ) : (
          <Button className="gap-2"><Plus className="h-4 w-4" />{t.departments.addDepartment}</Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{department ? t.departments.editDepartment : t.departments.addDepartment}</DialogTitle>
        </DialogHeader>
        <form action={formAction} ref={keepFilledFields} className="flex flex-col gap-4">
          {department && <input type="hidden" name="id" value={department.id} />}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="name">{t.departments.formName}</Label>
            <Input id="name" name="name" defaultValue={department?.name} required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="managerId">{t.departments.formManager}</Label>
            <select id="managerId" name="managerId" defaultValue={currentManager} className={selectCls}>
              <option value="">{t.org.managerVacant}</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>{e.name} — {e.employeeNumber}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>{t.org.supervisorsField}</Label>
            <p className="text-xs text-muted-foreground">{t.org.supervisorsHint}</p>
            <div className="flex max-h-48 flex-col gap-2 overflow-y-auto rounded-md border border-input p-2">
              {employees.map((e) => (
                <label key={e.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="supervisorIds" value={e.id} defaultChecked={department?.supervisorIds?.includes(e.id)} className="h-4 w-4 accent-primary" />
                  <span>{e.name} — {e.employeeNumber}</span>
                </label>
              ))}
            </div>
          </div>
          <DialogFooter>
            <SubmitButton label={department ? t.common.save : t.common.add} />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
