"use client";

import { useActionState, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import { Check, Gift, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { deleteAllowance } from "@/lib/actions/allowances";
import { createBonus, decideBonus } from "@/lib/actions/bonus-requests";
import { keepFilledFields, useActionFeedback } from "@/hooks/use-action-feedback";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { formatEGP } from "@/lib/constants";
import { format } from "@/lib/i18n/format";
import { monthKey, type BonusRequestRow } from "@/lib/bonus-requests";
import type { Employee } from "@/lib/types";
import { EmployeePicker } from "@/components/shared/employee-picker";
import { EmptyState } from "@/components/shared/empty-state";
import { RequestStatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

const selectCls = "h-10 rounded-md border border-input bg-background px-3 text-sm";

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  const t = useT();
  return <Button type="submit" disabled={pending}>{pending ? t.common.saving : label}</Button>;
}

/** «مكافأة جديدة»: in force at once for the system admin, a request for HR — the form says which. */
export function BonusFormDialog({ employees, payMonth, canDecide }: { employees: Employee[]; payMonth: { year: number; month: number }; canDecide: boolean }) {
  const t = useT();
  const b = t.bonuses;
  const [open, setOpen] = useState(false);
  const [state, formAction] = useActionState(createBonus, {});
  useActionFeedback(state, () => setOpen(false));
  const bad = (f: string) => (state.fields?.includes(f) ? "border-destructive ring-1 ring-destructive" : "");

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="gold" className="gap-2"><Plus className="h-4 w-4" />{b.add}</Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{b.add}</DialogTitle></DialogHeader>
        <form action={formAction} ref={keepFilledFields} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label>{t.common.employee}</Label>
            <EmployeePicker employees={employees} placeholder={b.pickEmployee} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="bonus-amount">{b.amount}</Label>
            <Input id="bonus-amount" name="amount" type="number" min={1} step={1} dir="ltr" className={bad("amount")} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bonus-month">{b.month}</Label>
              <select id="bonus-month" name="month" defaultValue={String(payMonth.month)} className={`${selectCls} ${bad("month")}`}>
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bonus-year">{b.year}</Label>
              <select id="bonus-year" name="year" defaultValue={String(payMonth.year)} className={selectCls}>
                {[payMonth.year - 1, payMonth.year, payMonth.year + 1].map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="bonus-reason">{b.reason}</Label>
            <Textarea id="bonus-reason" name="reason" rows={3} minLength={3} className={bad("reason")} required />
          </div>
          <p className="text-xs text-muted-foreground">{canDecide ? b.adminHint : b.hrHint}</p>
          <DialogFooter><SubmitButton label={canDecide ? b.add : b.submit} /></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Approve or reject, each behind a confirmation that repeats who and how much. */
function DecideDialog({ r, name, decision }: { r: BonusRequestRow; name: string; decision: "approved" | "rejected" }) {
  const t = useT();
  const locale = useLocale();
  const b = t.bonuses;
  const approve = decision === "approved";
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [pending, startTransition] = useTransition();
  const decide = () =>
    startTransition(async () => {
      const res = await decideBonus(r.id, decision, note);
      if (res.error) toast.error(res.error);
      else {
        toast.success(res.message);
        setOpen(false);
      }
    });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {approve ? (
          <Button size="sm" className="gap-1.5"><Check className="h-4 w-4" />{b.approve}</Button>
        ) : (
          <Button size="sm" variant="outline" className="gap-1.5 text-destructive hover:text-destructive"><X className="h-4 w-4" />{b.reject}</Button>
        )}
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{approve ? b.approveTitle : b.rejectTitle}</DialogTitle></DialogHeader>
        <p className="text-sm">{name} — {formatEGP(r.amount, locale)} — <span dir="ltr">{monthKey(r.year, r.month)}</span></p>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`bonus-note-${decision}-${r.id}`}>{b.note}</Label>
          <Textarea id={`bonus-note-${decision}-${r.id}`} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant={approve ? "default" : "destructive"} disabled={pending} onClick={decide}>{approve ? b.approve : b.reject}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The system admin takes back an approved bonus, after confirming. */
function DeleteDialog({ r, name }: { r: BonusRequestRow & { allowanceId: string }; name: string }) {
  const t = useT();
  const locale = useLocale();
  const b = t.bonuses;
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const remove = () =>
    startTransition(async () => {
      const res = await deleteAllowance(r.allowanceId);
      if (res.error) toast.error(res.error);
      else {
        toast.success(b.deleted);
        setOpen(false);
      }
    });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="gap-1.5 text-destructive hover:text-destructive"><Trash2 className="h-4 w-4" />{b.delete}</Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{b.deleteTitle}</DialogTitle></DialogHeader>
        <p className="text-sm">{name} — {formatEGP(r.amount, locale)} — <span dir="ltr">{monthKey(r.year, r.month)}</span></p>
        <p className="text-sm text-muted-foreground">{b.deleteHint}</p>
        <DialogFooter><Button variant="destructive" disabled={pending} onClick={remove}>{b.delete}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The bonuses by status, the waiting ones first. */
export function BonusesView({ requests, names, canDecide }: { requests: BonusRequestRow[]; names: Record<string, string>; canDecide: boolean }) {
  const t = useT();
  const locale = useLocale();
  const b = t.bonuses;
  const groups = (["pending", "approved", "rejected"] as const).map((status) => ({ status, rows: requests.filter((r) => r.status === status) }));
  return (
    <Tabs defaultValue="pending" className="flex flex-col gap-4">
      <TabsList className="self-start">
        {groups.map((g) => <TabsTrigger key={g.status} value={g.status}>{b[g.status]} ({g.rows.length})</TabsTrigger>)}
      </TabsList>
      {groups.map((g) => (
        <TabsContent key={g.status} value={g.status} className="mt-0">
          {g.rows.length === 0 ? (
            <EmptyState icon={Gift} title={b.empty} />
          ) : (
            <div className="flex flex-col gap-3">
              {g.rows.map((r) => (
                <Card key={r.id} data-testid="bonus-request">
                  <CardContent className="flex flex-col gap-3 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium">{names[r.employeeId] ?? r.employeeId}</span>
                      {r.removed ? <Badge variant="outline">{b.removed}</Badge> : <RequestStatusBadge status={r.status} />}
                    </div>
                    <div className="flex flex-wrap gap-4 text-sm">
                      <span className="font-medium tabular-nums">{formatEGP(r.amount, locale)}</span>
                      <span className="text-muted-foreground">{b.month}: <span dir="ltr">{monthKey(r.year, r.month)}</span></span>
                    </div>
                    <p className="whitespace-pre-wrap text-sm text-foreground">{r.reason}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        {r.requestedBy && `${b.requestedBy}: ${r.requestedBy}`}
                        {r.decidedBy && ` · ${format(r.status === "rejected" ? b.rejectedBy : b.approvedBy, { name: r.decidedBy })}`}
                        {r.decisionNote && ` — ${r.decisionNote}`}
                      </span>
                      {canDecide && r.status === "pending" && (
                        <div className="flex gap-2">
                          <DecideDialog r={r} name={names[r.employeeId] ?? r.employeeId} decision="approved" />
                          <DecideDialog r={r} name={names[r.employeeId] ?? r.employeeId} decision="rejected" />
                        </div>
                      )}
                      {canDecide && r.allowanceId && <DeleteDialog r={{ ...r, allowanceId: r.allowanceId }} name={names[r.employeeId] ?? r.employeeId} />}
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
