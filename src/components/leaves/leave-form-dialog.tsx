"use client";

import { EmployeePicker } from "@/components/shared/employee-picker";
import { useFormStatus } from "react-dom";
import { useActionState, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { createLeave } from "@/lib/actions/leaves";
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
import { Employee, LeaveType } from "@/lib/types";
import { NEW_LEAVE_TYPES } from "@/lib/leave-types";
import type { LeaveBalance } from "@/lib/leave-balance";
import { LeaveBalanceCard } from "@/components/leaves/leave-balance-card";
import { PermissionDurationPicker } from "@/components/leaves/permission-duration-picker";
import { PunchReminder } from "@/components/leaves/punch-reminder";
import { today } from "@/lib/today";
import { format } from "@/lib/i18n/format";
import { PayTypeRules, ScheduleTimes, at, dayTimes, isTime } from "@/lib/pay-engine";
import { permissionKind } from "@/lib/mid-day-exits";
import { useAssistantDraft } from "@/components/assistant/draft-provider";
import { AssistantDraftNotice } from "@/components/assistant/draft-notice";
import { typeIntoField } from "@/lib/assistant/type-into";
import type { DraftValues } from "@/lib/assistant/drafts";

function SubmitButton() {
  const { pending } = useFormStatus();
  const t = useT();
  return <Button type="submit" disabled={pending}>{pending ? t.common.saving : t.leaves.submitRequest}</Button>;
}

// "mission" is no longer offered here — missions are their own thing now (see /missions). Older approved
// mission leave rows keep working exactly as before (full-day, no deduction); this just stops new ones.
// "غياب بعذر" is no longer offered for new requests (Dec 1); records filed earlier keep showing and counting as before
// "بدون أجر" is no longer offered for new requests (Dec 2); records filed earlier keep showing and counting as before
// «الإذن» is no longer offered (board, 9 Dec); see leave-types.ts. The server refuses it too.
const LEAVE_TYPES: LeaveType[] = NEW_LEAVE_TYPES;

/** An employee's working times and Thursday rule, for telling a temporary permission from leaving early. */
export type PermissionDayRules = { schedule: ScheduleTimes; rules: Pick<PayTypeRules, "thursdayRuleEnabled" | "thursdayWorkEnd"> };

const clock = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export function LeaveFormDialog({
  employees,
  balances = {},
  dayRules = {},
}: {
  employees: Employee[];
  /** employee id → annual-leave balance, for the employees this viewer can see */
  balances?: Record<string, LeaveBalance>;
  /** employee id → their working times, for showing how a permission will be treated */
  dayRules?: Record<string, PermissionDayRules>;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [employeeId, setEmployeeId] = useState(employees[0]?.id ?? "");
  const [type, setType] = useState<LeaveType>("annual");
  const [date, setDate] = useState(today());
  const [startTime, setStartTime] = useState("");
  // the minutes the duration picker comes to (null until it has some)
  const [duration, setDuration] = useState<number | null>(null);
  const isPermission = type === "permission";

  // The same rule the server and the pay engine apply: ending before the day does, it is temporary; else leaving early.
  const kindLine = (() => {
    const r = dayRules[employeeId];
    const minutes = duration ?? 0;
    if (!r || !isTime(startTime) || !(minutes > 0)) return t.leaves.kindUnknown;
    const start = at(date, startTime, r.schedule.start);
    const end = dayTimes(date, r.schedule, r.rules as PayTypeRules).end;
    return permissionKind(start, minutes, end) === "early_leave"
      ? t.leaves.kindEarlyLeave
      : format(t.leaves.kindTemporary, { back: clock(new Date(start.getTime() + minutes * 60_000)) });
  })();
  const [state, formAction] = useActionState(createLeave, {});
  useActionFeedback(state, () => {
    setOpen(false);
    setSeed(null);
  });

  // a form the assistant filled in: open the dialog with it, typing the reason in; the admin still presses submit
  const { values: draft, clear } = useAssistantDraft("leave");
  const [seed, setSeed] = useState<DraftValues | null>(null);
  useEffect(() => {
    if (!draft) return;
    if (typeof draft.employeeId === "string" && employees.some((e) => e.id === draft.employeeId)) setEmployeeId(draft.employeeId);
    if (typeof draft.type === "string" && LEAVE_TYPES.includes(draft.type as LeaveType)) setType(draft.type as LeaveType);
    setSeed(draft);
    setOpen(true);
    clear();
    if (typeof draft.reason === "string") typeIntoField("reason", draft.reason);
  }, [draft, clear, employees]);

  const leaveTypeLabels: Record<LeaveType, string> = {
    annual: t.leaveTypes.annual,
    casual: t.leaveTypes.casual,
    sick: t.leaveTypes.sick,
    unpaid: t.leaveTypes.unpaid,
    mission: t.leaveTypes.mission,
    permission: t.leaveTypes.permission,
    excused_absence: t.leaveTypes.excusedAbsence,
    day_by_day: t.leaveTypes.dayByDay,
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setSeed(null); }}>
      <DialogTrigger asChild>
        <Button className="gap-2"><Plus className="h-4 w-4" />{t.leaves.requestNew}</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{t.leaves.dialogTitle}</DialogTitle></DialogHeader>
        {seed && <AssistantDraftNotice />}
        <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">{t.leaves.noticeHint}</p>
        <form action={formAction} ref={keepFilledFields} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label>{t.common.employee}</Label>
            <EmployeePicker employees={employees} value={employeeId} onValueChange={setEmployeeId} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>{t.leaves.formType}</Label>
            <Select name="type" value={type} onValueChange={(v) => setType(v as LeaveType)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {LEAVE_TYPES.map((value) => (
                  <SelectItem key={value} value={value}>{leaveTypeLabels[value]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {type === "annual" && balances[employeeId] && <LeaveBalanceCard balance={balances[employeeId]} />}
          {isPermission ? (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="from">{t.leaves.formDate}</Label>
                  <Input id="from" name="from" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
                  {/* a permission is for one day */}
                  <input type="hidden" name="to" value={date} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="startTime">{t.leaves.formStartTime}</Label>
                  <Input id="startTime" name="startTime" type="time" dir="ltr" value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
                </div>
              </div>
              <PermissionDurationPicker startTime={startTime} onMinutesChange={setDuration} />
              <PunchReminder />
              <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
                <p className="font-medium text-foreground">{kindLine}</p>
                <p className="mt-1 text-muted-foreground">{t.leaves.kindHint}</p>
              </div>
            </>
          ) : (
            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="from">{t.leaves.formFrom}</Label>
                <Input id="from" name="from" type="date" defaultValue={typeof seed?.from === "string" ? seed.from : today()} required />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="to">{t.leaves.formTo}</Label>
                <Input id="to" name="to" type="date" defaultValue={typeof seed?.to === "string" ? seed.to : today()} required />
              </div>
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reason">{t.leaves.formReason} <span className="text-xs font-normal text-muted-foreground">({t.common.optional})</span></Label>
            <Textarea id="reason" name="reason" />
          </div>
          <DialogFooter><SubmitButton /></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
