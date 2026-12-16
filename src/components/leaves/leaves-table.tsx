"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Check, X, CalendarDays, Printer } from "lucide-react";
import { Leave, Employee } from "@/lib/types";
import { decideLeave } from "@/lib/actions/leaves";
import { leaveTypeLabel } from "@/lib/i18n/labels";
import { useT } from "@/components/providers/locale-provider";
import { RequestStatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { EditLeaveButton } from "@/components/leaves/edit-leave-button";
import { DeleteLeaveButton } from "@/components/leaves/delete-leave-button";
import { EmptyState } from "@/components/shared/empty-state";
import { Badge } from "@/components/ui/badge";
import { format } from "@/lib/i18n/format";
import { Input } from "@/components/ui/input";
import { filterEmployees } from "@/lib/employee-search";

export function LeavesTable({
  leaves: allLeaves,
  employees,
  canApprove,
  canDelete,
  permissionKinds = {},
}: {
  leaves: Leave[];
  employees: Employee[];
  canApprove: boolean;
  canDelete: boolean;
  /** leave id → how a timed permission is treated */
  permissionKinds?: Record<string, "temporary" | "early_leave">;
}) {
  const t = useT();
  const empMap = new Map(employees.map((e) => [e.id, e]));
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const ids = new Set(filterEmployees(employees, query).map((e) => e.id));
    return query.trim() ? allLeaves.filter((l) => ids.has(l.employeeId)) : allLeaves;
  }, [allLeaves, employees, query]);
  const leaves = shown;

  if (allLeaves.length === 0) {
    return <EmptyState icon={CalendarDays} title={t.leaves.noRequests} />;
  }

  function decide(id: string, decision: "approved" | "rejected") {
    startTransition(async () => {
      const res = await decideLeave(id, decision);
      if (res?.error) toast.error(res.error);
      else toast.success(decision === "approved" ? t.leaves.approved : t.leaves.rejected);
    });
  }

  return (
    <div className="flex flex-col gap-3">
    <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.common.searchByName} className="max-w-xs" aria-label={t.common.searchByName} />
    <div className="overflow-hidden rounded-xl border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t.leaves.colEmployee}</TableHead>
            <TableHead>{t.leaves.colType}</TableHead>
            <TableHead>{t.leaves.colFrom}</TableHead>
            <TableHead>{t.leaves.colTo}</TableHead>
            <TableHead>{t.leaves.colTime}</TableHead>
            <TableHead>{t.leaves.colReason}</TableHead>
            <TableHead>{t.leaves.colStatus}</TableHead>
            <TableHead>{t.leaves.colApprovedBy}</TableHead>
            <TableHead>{t.leaves.colPaper}</TableHead>
            {(canApprove || canDelete) && <TableHead className="text-end">{t.leaves.colActions}</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {leaves.map((l) => {
            const employee = empMap.get(l.employeeId);
            return (
              <TableRow key={l.id}>
                <TableCell>
                  <div className="font-medium">{employee?.name ?? "-"}</div>
                  {employee && <div dir="ltr" className="text-xs text-muted-foreground">{employee.employeeNumber}</div>}
                </TableCell>
                <TableCell>{leaveTypeLabel(l.type, t)}</TableCell>
                <TableCell>{l.from}</TableCell>
                <TableCell>{l.to}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {l.startTime && l.durationMinutes ? (
                    <div className="flex flex-col gap-1">
                      <span dir="ltr" className="tabular-nums">{format(t.leaves.timeAndDuration, { start: l.startTime, duration: l.durationMinutes })}</span>
                      {permissionKinds[l.id] && (
                        <Badge variant="outline" className="w-fit">{permissionKinds[l.id] === "early_leave" ? t.leaves.typeEarlyLeave : t.leaves.typeTemporary}</Badge>
                      )}
                    </div>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="max-w-[220px] truncate text-muted-foreground">{l.reason}</TableCell>
                <TableCell><RequestStatusBadge status={l.status} /></TableCell>
                <TableCell className="text-muted-foreground">{l.approvedBy ?? "—"}</TableCell>
                <TableCell>
                  {/* the printable paper of this request: the same rows the list shows, so the same people can open it */}
                  <Button asChild size="icon" variant="ghost" title={t.leaves.printPaper}>
                    <a href={`/leave-paper/${l.id}`} target="_blank" rel="noopener noreferrer" aria-label={t.leaves.printPaper}>
                      <Printer className="h-4 w-4" />
                    </a>
                  </Button>
                </TableCell>
                {(canApprove || canDelete) && (
                  <TableCell className="text-end">
                    <div className="flex items-center justify-end gap-1">
                    {canApprove && l.type !== "permission" && l.status !== "rejected" && <EditLeaveButton leave={l} name={employee?.name ?? l.employeeId} />}
                    {/* a permission is decided by the system admin only, the one who can delete */}
                    {l.status === "pending" ? (canApprove && (l.type !== "permission" || canDelete) ? (
                      <div className="flex justify-end gap-1">
                        <Button size="icon" variant="ghost" className="text-success" disabled={pending} onClick={() => decide(l.id, "approved")}>
                          <Check className="h-4 w-4" />
                        </Button>
                        <Button size="icon" variant="ghost" className="text-destructive" disabled={pending} onClick={() => decide(l.id, "rejected")}>
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )) : canDelete ? (
                      <DeleteLeaveButton id={l.id} name={employee?.name ?? l.employeeId} />
                    ) : l.type === "permission" || l.status === "rejected" ? (
                      <span className="text-xs text-muted-foreground">—</span>
                    ) : null}
                    </div>
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
    </div>
  );
}
