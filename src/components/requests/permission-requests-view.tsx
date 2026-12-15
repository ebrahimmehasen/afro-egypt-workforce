"use client";

import { useActionState, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import { Check, Clock, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { createPermissionRequest, decideLeave } from "@/lib/actions/leaves";
import { keepFilledFields, useActionFeedback } from "@/hooks/use-action-feedback";
import { useT } from "@/components/providers/locale-provider";
import { format } from "@/lib/i18n/format";
import { type PayTypeRules, at, dayTimes, isTime } from "@/lib/pay-engine";
import { permissionKind } from "@/lib/mid-day-exits";
import { today } from "@/lib/today";
import type { PermissionDayRules } from "@/components/leaves/leave-form-dialog";
import { PermissionDurationPicker } from "@/components/leaves/permission-duration-picker";
import { PunchReminder } from "@/components/leaves/punch-reminder";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { RequestStatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";

type Option = { value: string; label: string };

export interface PermissionRequestRow {
  id: string;
  employeeId: string;
  date: string;
  /** Null on an old permission filed without a time: it is for the rest of the day. */
  startTime: string | null;
  durationMinutes: number | null;
  kind: "temporary" | "early_leave" | null;
  reason: string;
  status: "pending" | "approved" | "rejected";
  decidedBy: string | null;
}

const clock = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

function SubmitButton() {
  const { pending } = useFormStatus();
  const t = useT();
  return <Button type="submit" disabled={pending}>{pending ? t.common.saving : t.permissionRequests.submit}</Button>;
}

/** «طلب إذن»: who it is for (fixed when only oneself can be named), the day, when he leaves, for how long and why. */
export function PermissionRequestDialog({ employees, dayRules }: { employees: Option[]; dayRules: Record<string, PermissionDayRules> }) {
  const t = useT();
  const p = t.permissionRequests;
  const [open, setOpen] = useState(false);
  const [employeeId, setEmployeeId] = useState(employees.length === 1 ? employees[0].value : "");
  const [date, setDate] = useState(today());
  const [startTime, setStartTime] = useState("");
  const [minutes, setMinutes] = useState<number | null>(null);
  const [state, formAction] = useActionState(createPermissionRequest, {});
  useActionFeedback(state, () => setOpen(false));
  const bad = (f: string) => (state.fields?.includes(f) ? "border-destructive ring-1 ring-destructive" : "");

  // the same rule the server and the pay engine apply: ending before the day does, it is temporary; else leaving early
  const kindLine = (() => {
    const r = dayRules[employeeId];
    if (!r || !date || !isTime(startTime) || !minutes) return t.leaves.kindUnknown;
    const start = at(date, startTime, r.schedule.start);
    return permissionKind(start, minutes, dayTimes(date, r.schedule, r.rules as PayTypeRules).end) === "early_leave"
      ? t.leaves.kindEarlyLeave
      : format(t.leaves.kindTemporary, { back: clock(new Date(start.getTime() + minutes * 60_000)) });
  })();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="gap-2"><Plus className="h-4 w-4" />{p.add}</Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{p.add}</DialogTitle></DialogHeader>
        <form action={formAction} ref={keepFilledFields} className="flex flex-col gap-4">
          {employees.length === 1 ? (
            <input type="hidden" name="employeeId" value={employees[0].value} />
          ) : (
            <div className="flex flex-col gap-1.5">
              <Label>{t.common.employee}</Label>
              <Select name="employeeId" value={employeeId} onValueChange={setEmployeeId}>
                <SelectTrigger className={bad("employeeId")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {employees.map((e) => <SelectItem key={e.value} value={e.value}>{e.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="perm-date">{t.leaves.formDate}</Label>
              <Input id="perm-date" name="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={bad("date")} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="perm-start">{t.leaves.formStartTime}</Label>
              <Input id="perm-start" name="startTime" type="time" dir="ltr" value={startTime} onChange={(e) => setStartTime(e.target.value)} className={bad("startTime")} required />
            </div>
          </div>
          <PermissionDurationPicker startTime={startTime} onMinutesChange={setMinutes} />
          <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
            <p className="font-medium text-foreground">{kindLine}</p>
            <p className="mt-1 text-muted-foreground">{t.leaves.kindHint}</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="perm-reason">{t.leaves.formReason}</Label>
            <Textarea id="perm-reason" name="reason" rows={2} className={bad("reason")} required />
          </div>
          <PunchReminder own={employees.length === 1} />
          <p className="text-xs text-muted-foreground">{p.pendingHint}</p>
          <DialogFooter><SubmitButton /></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The permissions by status, pending first. Only the system admin decides one. */
export function PermissionRequestsView({ requests, names, canDecide }: { requests: PermissionRequestRow[]; names: Record<string, string>; canDecide: boolean }) {
  const t = useT();
  const p = t.permissionRequests;
  const [busy, startTransition] = useTransition();
  const decide = (id: string, decision: "approved" | "rejected") =>
    startTransition(async () => {
      const r = await decideLeave(id, decision);
      if (r.error) toast.error(r.error);
      else toast.success(decision === "approved" ? p.approvedMessage : p.rejectedMessage);
    });
  const groups = (["pending", "approved", "rejected"] as const).map((status) => ({ status, rows: requests.filter((r) => r.status === status) }));
  return (
    <Tabs defaultValue="pending" className="flex flex-col gap-4">
      <TabsList className="self-start">
        {groups.map((g) => (
          <TabsTrigger key={g.status} value={g.status}>{p[g.status]} ({g.rows.length})</TabsTrigger>
        ))}
      </TabsList>
      {groups.map((g) => (
        <TabsContent key={g.status} value={g.status} className="mt-0">
          {g.rows.length === 0 ? (
            <EmptyState icon={Clock} title={p.noRecords} />
          ) : (
            <div className="flex flex-col gap-3">
              {g.rows.map((r) => (
                <Card key={r.id} data-testid="permission-request">
                  <CardContent className="flex flex-col gap-3 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium">{names[r.employeeId] ?? r.employeeId}</span>
                      <RequestStatusBadge status={r.status} />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                      <span dir="ltr">{r.date}</span>
                      <span>{r.startTime && r.durationMinutes ? format(p.time, { start: r.startTime, minutes: r.durationMinutes }) : p.restOfDay}</span>
                      {r.kind && <Badge variant="outline">{r.kind === "early_leave" ? t.leaves.typeEarlyLeave : t.leaves.typeTemporary}</Badge>}
                    </div>
                    {r.reason && <p className="whitespace-pre-wrap text-sm text-foreground">{r.reason}</p>}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{r.status === "pending" ? p.waiting : r.decidedBy ? `${t.advanceRequests.decidedBy}: ${r.decidedBy}` : ""}</span>
                      {canDecide && r.status === "pending" && (
                        <div className="flex gap-2">
                          <Button size="sm" className="gap-1.5" disabled={busy} onClick={() => decide(r.id, "approved")}><Check className="h-4 w-4" />{t.advanceRequests.approve}</Button>
                          <Button size="sm" variant="outline" className="gap-1.5 text-destructive hover:text-destructive" disabled={busy} onClick={() => decide(r.id, "rejected")}><X className="h-4 w-4" />{t.advanceRequests.reject}</Button>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      ))}
    </Tabs>
  );
}
