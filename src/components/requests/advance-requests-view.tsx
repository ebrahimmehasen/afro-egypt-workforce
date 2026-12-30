"use client";

import { useActionState, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import { CalendarClock, Check, Plus, Wallet, X } from "lucide-react";
import { toast } from "sonner";
import { approveAdvanceRequest, createAdvanceRequest, moveAdvanceMonth, rejectAdvanceRequest } from "@/lib/actions/advance-requests";
import { keepFilledFields, useActionFeedback } from "@/hooks/use-action-feedback";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { format, monthYearLabel } from "@/lib/i18n/format";
import { parsePayMonth, type AdvanceRequestRow, type PayMonthKey } from "@/lib/advance-requests";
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

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  const t = useT();
  return <Button type="submit" disabled={pending}>{pending ? t.common.saving : label}</Button>;
}

/** «طلب سلفة»: who it is for (fixed when only oneself can be named), how much and why. */
export function AdvanceRequestDialog({ employees }: { employees: Option[] }) {
  const t = useT();
  const a = t.advanceRequests;
  const [open, setOpen] = useState(false);
  const [employeeId, setEmployeeId] = useState(employees.length === 1 ? employees[0].value : "");
  const [state, formAction] = useActionState(createAdvanceRequest, {});
  useActionFeedback(state, () => setOpen(false));
  const bad = (f: string) => (state.fields?.includes(f) ? "border-destructive ring-1 ring-destructive" : "");

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="gap-2"><Plus className="h-4 w-4" />{a.add}</Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{a.add}</DialogTitle></DialogHeader>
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
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="adv-amount">{a.amount}</Label>
            <Input id="adv-amount" name="amount" type="number" min={1} step={1} dir="ltr" className={bad("amount")} required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="adv-reason">{a.reason}</Label>
            <Textarea id="adv-reason" name="reason" rows={3} className={bad("reason")} required />
          </div>
          <p className="text-xs text-muted-foreground">{a.pendingHint}</p>
          <DialogFooter><SubmitButton label={a.submit} /></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function useMonthLabel() {
  const locale = useLocale();
  return (key: PayMonthKey) => {
    const { year, month } = parsePayMonth(key);
    return monthYearLabel(year, month, locale);
  };
}

/** «تتخصم من مرتب شهر»: the pay month the advance is taken from, among those still open. */
function PayMonthField({ id, months, initial, invalid }: { id: string; months: PayMonthKey[]; initial: PayMonthKey | null; invalid: boolean }) {
  const a = useT().advanceRequests;
  const label = useMonthLabel();
  const [month, setMonth] = useState(initial ?? "");
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{a.payMonth}</Label>
      <Select name="payMonth" value={month} onValueChange={setMonth}>
        <SelectTrigger id={id} className={invalid ? "border-destructive ring-1 ring-destructive" : ""}><SelectValue /></SelectTrigger>
        <SelectContent>
          {months.map((m) => <SelectItem key={m} value={m}>{label(m)}</SelectItem>)}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">{a.payMonthHint}</p>
    </div>
  );
}

/** The approver sets the amount (starting from what was asked) and the pay month it is taken from. */
function ApproveDialog({ r, months }: { r: AdvanceRequestRow; months: PayMonthKey[] }) {
  const t = useT();
  const a = t.advanceRequests;
  const [open, setOpen] = useState(false);
  const [state, formAction] = useActionState(approveAdvanceRequest, {});
  useActionFeedback(state, () => setOpen(false));
  const bad = (f: string) => (state.fields?.includes(f) ? "border-destructive ring-1 ring-destructive" : "");
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-1.5"><Check className="h-4 w-4" />{a.approve}</Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{a.approveTitle}</DialogTitle></DialogHeader>
        <form action={formAction} ref={keepFilledFields} className="flex flex-col gap-4">
          <input type="hidden" name="id" value={r.id} />
          <p className="text-sm text-muted-foreground">{format(a.asked, { amount: r.requestedAmount })}</p>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`ap-amount-${r.id}`}>{a.approvedAmount}</Label>
            <Input id={`ap-amount-${r.id}`} name="amount" type="number" min={1} step={1} dir="ltr" defaultValue={r.requestedAmount} className={bad("amount")} required />
          </div>
          <PayMonthField id={`ap-month-${r.id}`} months={months} initial={r.suggestedMonth} invalid={Boolean(state.fields?.includes("payMonth"))} />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`ap-note-${r.id}`}>{a.note}</Label>
            <Textarea id={`ap-note-${r.id}`} name="note" rows={2} />
          </div>
          <DialogFooter><SubmitButton label={a.approve} /></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The system admin moves an approved advance to another pay month, while neither month is settled. */
function MoveDialog({ r, months }: { r: AdvanceRequestRow; months: PayMonthKey[] }) {
  const a = useT().advanceRequests;
  const label = useMonthLabel();
  const [open, setOpen] = useState(false);
  const [state, formAction] = useActionState(moveAdvanceMonth, {});
  useActionFeedback(state, () => setOpen(false));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="gap-1.5"><CalendarClock className="h-4 w-4" />{a.move}</Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{a.moveTitle}</DialogTitle></DialogHeader>
        <form action={formAction} className="flex flex-col gap-4">
          <input type="hidden" name="id" value={r.id} />
          {r.payMonth && <p className="text-sm text-muted-foreground">{format(a.takenFrom, { month: label(r.payMonth) })}</p>}
          <PayMonthField id={`mv-month-${r.id}`} months={months} initial={months[0] ?? null} invalid={Boolean(state.fields?.includes("payMonth"))} />
          <DialogFooter><SubmitButton label={a.move} /></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RejectButton({ id }: { id: string }) {
  const t = useT();
  const a = t.advanceRequests;
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [pending, startTransition] = useTransition();
  const reject = () =>
    startTransition(async () => {
      const r = await rejectAdvanceRequest(id, note);
      if (r.error) toast.error(r.error);
      else {
        toast.success(r.message);
        setOpen(false);
      }
    });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="gap-1.5 text-destructive hover:text-destructive"><X className="h-4 w-4" />{a.reject}</Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{a.rejectTitle}</DialogTitle></DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`rj-note-${id}`}>{a.note}</Label>
          <Textarea id={`rj-note-${id}`} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="destructive" disabled={pending} onClick={reject}>{a.reject}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The advances by status, pending first. */
export function AdvanceRequestsView({
  requests,
  names,
  canDecide,
  canMove,
  months,
}: {
  requests: AdvanceRequestRow[];
  names: Record<string, string>;
  canDecide: boolean;
  /** the system admin, who alone changes an approved advance */
  canMove: boolean;
  /** the pay months still open to deduct from */
  months: PayMonthKey[];
}) {
  const t = useT();
  const a = t.advanceRequests;
  const label = useMonthLabel();
  const groups = (["pending", "approved", "rejected"] as const).map((status) => ({ status, rows: requests.filter((r) => r.status === status) }));
  return (
    <Tabs defaultValue="pending" className="flex flex-col gap-4">
      <TabsList className="self-start">
        {groups.map((g) => (
          <TabsTrigger key={g.status} value={g.status}>{a[g.status]} ({g.rows.length})</TabsTrigger>
        ))}
      </TabsList>
      {groups.map((g) => (
        <TabsContent key={g.status} value={g.status} className="mt-0">
          {g.rows.length === 0 ? (
            <EmptyState icon={Wallet} title={a.noRecords} />
          ) : (
            <div className="flex flex-col gap-3">
              {g.rows.map((r) => (
                <Card key={r.id} data-testid="advance-request">
                  <CardContent className="flex flex-col gap-3 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium">{names[r.employeeId] ?? r.employeeId}</span>
                      <RequestStatusBadge status={r.status} />
                    </div>
                    <div className="flex flex-wrap gap-4 text-sm">
                      <span>{format(a.asked, { amount: r.requestedAmount })}</span>
                      {r.approvedAmount !== null && <span className="font-medium">{format(a.approvedFor, { amount: r.approvedAmount })}</span>}
                      {r.payMonth && <span className="font-medium">{format(a.takenFrom, { month: label(r.payMonth) })}</span>}
                      {r.payState && (
                        <span className={r.payState === "removed" ? "text-destructive" : r.payState === "waiting" ? "text-warning" : "text-success"}>{a.payStates[r.payState]}</span>
                      )}
                    </div>
                    <p className="whitespace-pre-wrap text-sm text-foreground">{r.reason}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        {a.requestedBy}: {r.requestedBy}
                        {r.decidedBy && ` · ${a.decidedBy}: ${r.decidedBy}`}
                        {r.decisionNote && ` — ${r.decisionNote}`}
                      </span>
                      {canDecide && r.status === "pending" && (
                        <div className="flex gap-2">
                          <ApproveDialog r={r} months={months} />
                          <RejectButton id={r.id} />
                        </div>
                      )}
                      {canMove && r.payMonth && months.includes(r.payMonth) && <MoveDialog key={r.payMonth} r={r} months={months.filter((m) => m !== r.payMonth)} />}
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
