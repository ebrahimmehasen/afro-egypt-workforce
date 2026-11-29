"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Search, Users, FileWarning, Fingerprint, Link2Off } from "lucide-react";
import { Employee, Department, Shift } from "@/lib/types";
import { deviceLink } from "@/lib/device-link";
import { getDeviceUserNamesAction } from "@/lib/actions/device-users";
import { unlinkDeviceUserAction } from "@/lib/actions/biometric-device";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MultiSelectFilter } from "@/components/shared/multi-select-filter";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ClickableRow } from "@/components/shared/clickable-row";
import { EmptyState } from "@/components/shared/empty-state";
import { formatEGP } from "@/lib/constants";
import { format } from "@/lib/i18n/format";
import { translateLabel } from "@/lib/i18n/data-labels";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { today } from "@/lib/today";
import type { ProfileFieldVisibility } from "@/lib/department-head/access";

const STATUS_VARIANT: Record<Employee["status"], "success" | "secondary" | "warning" | "destructive"> = {
  active: "success",
  on_leave: "secondary",
  terminated: "destructive",
};

/** True while the employee is still inside their first 3 months (hire date + 3 months hasn't arrived yet). */
function isNewHire(hireDate: string, todayStr: string): boolean {
  const cutoff = new Date(`${hireDate}T00:00:00Z`);
  if (Number.isNaN(cutoff.getTime())) return false;
  cutoff.setUTCMonth(cutoff.getUTCMonth() + 3);
  return todayStr < cutoff.toISOString().slice(0, 10);
}

/** The fingerprint-device column: the name the device itself holds for this employee, or why it isn't shown. */
function DeviceCell({ employee, names }: { employee: Employee; names: Record<string, string> | null }) {
  const t = useT();
  const [pending, startTransition] = useTransition();
  const link = deviceLink(employee.biometricDeviceUserId, names);

  if (link.state === "not_linked") {
    return <span className="text-xs text-muted-foreground">{t.employees.deviceNotLinked}</span>;
  }

  function unlink(deviceUserId: string) {
    startTransition(async () => {
      const res = await unlinkDeviceUserAction(deviceUserId);
      if ("error" in res) toast.error(res.error);
      else toast.success(t.biometricDevice.unlinkRemovalDone);
    });
  }

  return (
    <span className="flex items-center gap-1.5">
      <Fingerprint className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden />
      {link.state === "named" ? (
        <span>{link.name}</span>
      ) : link.state === "missing" ? (
        <>
          <span className="text-xs text-warning">{t.employees.deviceMissingOnDevice}</span>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                className="h-6 w-6"
                disabled={pending}
                onClick={(ev) => ev.stopPropagation()}
                aria-label={t.biometricDevice.unlinkAction}
                title={t.biometricDevice.unlinkAction}
              >
                <Link2Off className="h-3.5 w-3.5" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent onClick={(ev) => ev.stopPropagation()}>
              <AlertDialogHeader>
                <AlertDialogTitle>{t.biometricDevice.unlinkAction}</AlertDialogTitle>
                <AlertDialogDescription>{format(t.biometricDevice.unlinkConfirm, { name: employee.name })}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
                <AlertDialogAction onClick={() => unlink(link.deviceUserId)}>
                  {t.biometricDevice.unlinkAction}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      ) : (
        <span className="text-xs text-muted-foreground">{t.employees.deviceLinked}</span>
      )}
    </span>
  );
}

export function EmployeesTable({
  employees,
  departments,
  shifts,
  incompleteDocIds = [],
  photoUrls = {},
  view,
}: {
  employees: Employee[];
  departments: Department[];
  shifts: Shift[];
  incompleteDocIds?: string[];
  /** employee id → the personal photo uploaded under Documents */
  photoUrls?: Record<string, string>;
  /** Which columns this viewer may see — unrestricted for every role but a "basic" department head. */
  view?: ProfileFieldVisibility;
}) {
  const showDepartment = view?.showDepartment ?? true;
  const showJobTitle = view?.showJobTitle ?? true;
  const showShift = view?.showShift ?? true;
  const showStatus = view?.showStatus ?? true;
  const showPay = view?.showPay ?? true;
  const showAttendance = view?.showAttendance ?? true;
  const t = useT();
  const locale = useLocale();
  const incompleteDocs = new Set(incompleteDocIds);
  const todayStr = today();
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [tenureFilter, setTenureFilter] = useState<string[]>([]);
  // The names the fingerprint device itself holds. Asked for after the list is on screen, never
  // before it: the device is on the factory network and can be slow or off, and the roster must
  // not wait for it. Until (or unless) they arrive, a linked employee just reads "مربوط".
  const [deviceNames, setDeviceNames] = useState<Record<string, string> | null>(null);

  useEffect(() => {
    let cancelled = false;
    getDeviceUserNamesAction()
      .then((res) => {
        if (!cancelled && "names" in res) setDeviceNames(res.names);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const STATUS_LABEL: Record<Employee["status"], string> = {
    active: t.employees.statusActive,
    on_leave: t.employees.statusOnLeave,
    terminated: t.employees.statusTerminated,
  };

  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d.name])), [departments]);
  const shiftMap = useMemo(() => new Map(shifts.map((s) => [s.id, s.name])), [shifts]);

  const filtered = useMemo(() => {
    return employees.filter((e) => {
      const matchesSearch =
        !search ||
        e.name.toLowerCase().includes(search.toLowerCase()) ||
        e.employeeNumber.toLowerCase().includes(search.toLowerCase());
      const matchesDept = deptFilter.length === 0 || deptFilter.includes(e.departmentId);
      const matchesStatus = statusFilter.length === 0 || statusFilter.includes(e.status);
      const matchesTenure =
        tenureFilter.length === 0 || tenureFilter.includes(isNewHire(e.hireDate, todayStr) ? "new" : "established");
      return matchesSearch && matchesDept && matchesStatus && matchesTenure;
    });
  }, [employees, search, deptFilter, statusFilter, tenureFilter, todayStr]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t.employees.searchPlaceholder}
            className="ps-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <MultiSelectFilter
          className="sm:w-48"
          placeholder={t.common.allDepartments}
          selected={deptFilter}
          onChange={setDeptFilter}
          options={departments.map((d) => ({ value: d.id, label: translateLabel(d.name, locale) }))}
        />
        <MultiSelectFilter
          className="sm:w-44"
          placeholder={t.common.allStatuses}
          selected={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: "active", label: t.employees.statusActive },
            { value: "on_leave", label: t.employees.statusOnLeave },
            { value: "terminated", label: t.employees.statusTerminated },
          ]}
        />
        <MultiSelectFilter
          className="sm:w-52"
          placeholder={t.employees.tenureAll}
          selected={tenureFilter}
          onChange={setTenureFilter}
          options={[
            { value: "new", label: t.employees.tenureNew },
            { value: "established", label: t.employees.tenureEstablished },
          ]}
        />
      </div>

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="h-3 w-3 rounded-sm border border-gold-400/50 bg-gold-400/25" />
        {t.employees.newHireLegend}
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={Users} title={t.employees.noMatch} description={t.employees.noMatchDesc} />
      ) : (
        <div className="overflow-hidden rounded-xl border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t.employees.colId}</TableHead>
                <TableHead className="w-12"><span className="sr-only">{t.employees.colPhoto}</span></TableHead>
                <TableHead>{t.employees.colName}</TableHead>
                {showDepartment && <TableHead>{t.employees.colDepartment}</TableHead>}
                {showJobTitle && <TableHead>{t.employees.colJobTitle}</TableHead>}
                {showAttendance && <TableHead>{t.employees.colDevice}</TableHead>}
                {showShift && <TableHead>{t.employees.colShift}</TableHead>}
                {showPay && <TableHead>{t.employees.colBasicSalary}</TableHead>}
                {showStatus && <TableHead>{t.employees.colStatus}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((e) => (
                <ClickableRow
                  key={e.id}
                  href={`/employees/${e.employeeNumber}`}
                  className={isNewHire(e.hireDate, todayStr) ? "bg-gold-400/15 hover:bg-gold-400/25" : undefined}
                >
                  <TableCell dir="ltr" className="font-mono text-xs tabular-nums">{e.employeeNumber}</TableCell>
                  <TableCell className="w-12 pe-0">
                    <Avatar className="h-8 w-8">
                      {photoUrls[e.id] && <AvatarImage src={photoUrls[e.id]} alt="" loading="lazy" className="object-cover" />}
                      <AvatarFallback className="text-xs">{e.name.slice(0, 1)}</AvatarFallback>
                    </Avatar>
                  </TableCell>
                  <TableCell className="font-medium">
                    <span className="flex items-center gap-1.5">
                      {/* a real link keeps keyboard and middle-click working; the row click covers the rest */}
                      <Link
                        href={`/employees/${e.employeeNumber}`}
                        onClick={(ev) => ev.stopPropagation()}
                        className="hover:underline"
                      >
                        {e.name}
                      </Link>
                      {incompleteDocs.has(e.id) && (
                        <FileWarning className="h-3.5 w-3.5 text-warning" aria-label={t.documents.incomplete} />
                      )}
                    </span>
                  </TableCell>
                  {showDepartment && <TableCell>{translateLabel(deptMap.get(e.departmentId) ?? "", locale)}</TableCell>}
                  {showJobTitle && <TableCell>{translateLabel(e.jobTitle, locale)}</TableCell>}
                  {showAttendance && <TableCell><DeviceCell employee={e} names={deviceNames} /></TableCell>}
                  {showShift && <TableCell>{translateLabel(shiftMap.get(e.shiftId) ?? "", locale)}</TableCell>}
                  {showPay && <TableCell className="tabular-nums">{formatEGP(e.basicSalary, locale)}</TableCell>}
                  {showStatus && <TableCell><Badge variant={STATUS_VARIANT[e.status]}>{STATUS_LABEL[e.status]}</Badge></TableCell>}
                </ClickableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
