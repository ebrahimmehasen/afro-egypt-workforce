"use client";

import { useMemo, useState } from "react";
import { CalendarDays } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { RequestStatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { leaveTypeLabel } from "@/lib/i18n/labels";
import { format } from "@/lib/i18n/format";
import { filterEmployees } from "@/lib/employee-search";
import { rowsOfMonth, type LeaveDayRow } from "@/lib/leave-day-rows";
import type { LeaveType, RequestStatus } from "@/lib/types";

/**
 * The leaves page "day by day": every day of every leave in the month, one row per employee per day, with what kind of day
 * it is (a working day, the weekly day off, an official holiday) and whether the leave counts it. Read-only; it shows the
 * same rows the list does, split by day with the balance's own rules (see leave-day-rows.ts).
 */
export function LeaveDaysView({
  rows,
  employees,
  defaultMonth,
}: {
  rows: LeaveDayRow[];
  employees: { id: string; name: string; employeeNumber: string }[];
  /** yyyy-MM */
  defaultMonth: string;
}) {
  const t = useT();
  const d = t.leaves.dayView;
  const [month, setMonth] = useState(defaultMonth);
  const [query, setQuery] = useState("");
  const byId = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const shown = useMemo(() => {
    const ids = query.trim() ? new Set(filterEmployees(employees, query).map((e) => e.id)) : null;
    return rowsOfMonth(rows, month).filter((r) => !ids || ids.has(r.employeeId));
  }, [rows, employees, month, query]);
  const countedDays = shown.filter((r) => r.counted && r.status !== "rejected").length;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs text-muted-foreground" htmlFor="leave-days-month">{d.month}</label>
          <Input id="leave-days-month" type="month" dir="ltr" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-44" />
        </div>
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.common.searchByName} className="max-w-xs" aria-label={t.common.searchByName} />
        <span className="text-sm text-muted-foreground" data-testid="leave-days-total">{format(d.total, { days: countedDays })}</span>
      </div>
      {shown.length === 0 ? (
        <EmptyState icon={CalendarDays} title={d.empty} />
      ) : (
        <div className="overflow-hidden rounded-xl border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{d.colDate}</TableHead>
                <TableHead>{d.colDay}</TableHead>
                <TableHead>{t.leaves.colEmployee}</TableHead>
                <TableHead>{t.leaves.colType}</TableHead>
                <TableHead>{d.colKind}</TableHead>
                <TableHead>{d.colCounted}</TableHead>
                <TableHead>{t.leaves.colStatus}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((r) => {
                const e = byId.get(r.employeeId);
                const weekday = d.weekdays[new Date(`${r.date}T00:00:00Z`).getUTCDay()];
                return (
                  <TableRow key={r.key} data-testid="leave-day-row">
                    <TableCell dir="ltr" className="tabular-nums">{r.date}</TableCell>
                    <TableCell>{weekday}</TableCell>
                    <TableCell>
                      <div className="font-medium">{e?.name ?? "-"}</div>
                      {e && <div dir="ltr" className="text-xs text-muted-foreground">{e.employeeNumber}</div>}
                    </TableCell>
                    <TableCell>{leaveTypeLabel(r.type as LeaveType, t)}</TableCell>
                    <TableCell>{d.kinds[r.kind]}</TableCell>
                    <TableCell>{r.counted ? <Badge variant="secondary">{d.counted}</Badge> : <span className="text-xs text-muted-foreground">{d.notCounted}</span>}</TableCell>
                    <TableCell><RequestStatusBadge status={r.status as RequestStatus} /></TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
