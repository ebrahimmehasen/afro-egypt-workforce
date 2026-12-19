import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Building2, Clock, IdCard, Calendar } from "lucide-react";
import { getDb } from "@/lib/data";
import { requireAccess } from "@/lib/auth";
import { inScope, viewerScope } from "@/lib/scope";
import { formatEGP } from "@/lib/constants";
import { getT } from "@/lib/i18n";
import { getLocale } from "@/lib/i18n/locale";
import { translateLabel } from "@/lib/i18n/data-labels";
import { requestStatusLabel, deductionTypeLabel } from "@/lib/i18n/labels";
import { canManageEmployeeFiles, hasPermission } from "@/lib/permissions";
import { employeeFieldVisibility } from "@/lib/department-head/access";
import { loadEmployeeCaseProofTab } from "@/lib/case-proof/data";
import { EmployeeCases } from "@/components/case-proof/employee-cases";
import { defaultRequiredDocumentTypes, inapplicableDocumentTypes, missingDocumentTypes, requiredDocumentTypes } from "@/lib/documents";
import { missingAcknowledgmentKeys, requiredAcknowledgmentKeys } from "@/lib/acknowledgments";
import { EmployeeFormDialog } from "@/components/employees/employee-form-dialog";
import { ArchiveEmployeeButton } from "@/components/employees/archive-employee-button";
import { isArchived, isManuallyArchived } from "@/lib/employee-order";
import { GenerateDocumentCard } from "@/components/smart-documents/generate-card";
import { DocumentsPanel } from "@/components/employees/documents-panel";
import { AcknowledgmentsPanel } from "@/components/employees/acknowledgments-panel";
import { FileWarning } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { PunchHistory } from "@/components/employees/punch-history";
import { employeeAttendance, leaveContext, punchRows } from "@/lib/employee-punch-rows";
import { firstPunchDays } from "@/lib/punch-chunks";
import { prisma } from "@/lib/prisma";
import { dayStr } from "@/lib/serialize";
import { annualLeaveBalance } from "@/lib/leave-balance";
import { accrualRuleFor } from "@/lib/leave-days";
import { LeaveBalanceCard } from "@/components/leaves/leave-balance-card";
import { today } from "@/lib/today";

import { dayPayRows } from "@/lib/day-pay-view";
import { loadMidDayInputs } from "@/lib/mid-day-view";
import { employeeFormOptions, kindOf, loadPayContext, rulesFor, scheduleFor } from "@/lib/pay-context";

export default async function EmployeeProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const db = await getDb();
  const user = await requireAccess("/employees");
  const t = await getT();
  const locale = await getLocale();
  const { id: employeeNumber } = await params;
  const employee = db.employees.find((e) => e.employeeNumber === employeeNumber);
  if (!employee || !inScope(viewerScope(user, db.employees), employee.id)) notFound();

  const department = db.departments.find((d) => d.id === employee.departmentId);
  const shift = db.shifts.find((s) => s.id === employee.shiftId);

  // only the latest days load with the page; older ones come in chunks from the "show older days" button
  const attendance = firstPunchDays(employeeAttendance(db, employee));
  const hasOlderPunches = db.dailyAttendance.filter((a) => a.employeeId === employee.id).length > attendance.length;

  const overtime = db.overtime
    .filter((o) => o.employeeId === employee.id)
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  const deductions = db.deductions
    .filter((d) => d.employeeId === employee.id)
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  const payrollRecords = db.payrollRecords
    .filter((r) => r.employeeId === employee.id)
    .map((r) => ({ record: r, period: db.payrollPeriods.find((p) => p.id === r.periodId) }));

  const documents = db.employeeDocuments.filter((d) => d.employeeId === employee.id);
  // the newest personal photo (images only), shown beside the name
  const photo = documents
    .filter((d) => d.type === "personal_photo" && d.mimeType?.startsWith("image/"))
    .sort((a, b) => (a.uploadedAt < b.uploadedAt ? 1 : -1))[0];
  const acknowledgments = db.employeeAcknowledgments.filter((a) => a.employeeId === employee.id);
  const requiredDocs = requiredDocumentTypes(employee);
  const missingDocs = missingDocumentTypes(documents, requiredDocs);
  const requiredAcks = requiredAcknowledgmentKeys(employee);
  const missingAcks = missingAcknowledgmentKeys(acknowledgments, requiredAcks);
  const missingFilesCount = missingDocs.length + missingAcks.length;
  const canManageDocs = canManageEmployeeFiles(user);
  const smartTemplates = canManageDocs ? await prisma.documentTemplate.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, title: true } }) : [];
  const smartHistory = canManageDocs
    ? (await prisma.generatedDocument.findMany({ where: { employeeId: employee.id }, orderBy: { createdAt: "desc" } })).map((d) => ({ id: d.id, title: d.title, createdBy: d.createdBy, createdAt: dayStr(d.createdAt) }))
    : [];
  // case proofs: the admin and the supervisors of this employee's department only (nobody else sees the tab or the data)
  // (this page is keyed by the employee NUMBER in the URL; the tab reads by the employee's database id, employee.id)
  const { show: showCaseProof, cases: caseProofs } = await loadEmployeeCaseProofTab(user, { id: employee.id, departmentId: employee.departmentId });
  const canEdit = hasPermission(user, "employees");
  const view = employeeFieldVisibility(user);
  const archived = isArchived(employee);
  // Annual-leave balance, worked out now from the hire date, this employee's leaves and the days they were absent
  // (db is already scoped). The same inputs settle, day by day, which absences the balance paid for.
  const { baseDayKind, switches, balanceLeaves, absentDays, todayStr, rule, chargeFor, accrual } = await leaveContext(db, employee);
  const dayKindOf = rule.kindOf;
  const leaveBalance = annualLeaveBalance({
    hireDate: employee.hireDate,
    leaves: balanceLeaves,
    absentDays,
    asOf: todayStr,
    kindOf: dayKindOf,
    earnedOffDays: rule.earnedOffDays,
    ...accrualRuleFor(accrual, employee.nationalId),
    excusedNotFromBalance: accrual.excusedNotFromBalance,
  });
  // The Actions tab holds only the archive / unarchive switch, and only a terminated employee has one.
  const showActions = canEdit && employee.status === "terminated";

  // The daily pay breakdown, by this employee's pay type and times (all from settings), with any hand edit
  // of a posted entry shown next to what the system calculated. Only the latest days; older ones load on demand.
  const ctx = await loadPayContext();
  const rules = rulesFor(ctx, employee);
  const schedule = scheduleFor(ctx, employee);
  const dayRows = await punchRows(employee, attendance, chargeFor, rule.restDays);
  const formOptions = employeeFormOptions(ctx, employee);

  return (
    <div className="flex flex-col gap-6">
      <Link href="/employees" className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground w-fit">
        <ArrowRight className="h-4 w-4 rtl:rotate-180" />
        {t.employees.backToList}
      </Link>

      <Card>
        <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <Avatar className="h-14 w-14">
              {photo && <AvatarImage src={`${photo.fileUrl}&thumb=1`} alt={employee.name} className="object-cover" />}
              <AvatarFallback className="text-lg">{employee.name.slice(0, 1)}</AvatarFallback>
            </Avatar>
            {photo && (
              <a href={`${photo.fileUrl}&portrait=1`} target="_blank" rel="noreferrer" className="text-xs text-primary underline underline-offset-2">
                {t.documents.photoPrint}
              </a>
            )}
            <div>
              <h1 className="flex flex-wrap items-center gap-2 text-lg font-bold text-foreground">
                {employee.name}
                {archived && <Badge variant="secondary">{t.employees.archivedBadge}</Badge>}
              </h1>
              <p className="text-sm text-muted-foreground">
                {translateLabel(employee.jobTitle, locale)} · {translateLabel(department?.name ?? "", locale)}
              </p>
              {missingFilesCount > 0 && (
                <p className="mt-1 flex items-center gap-1 text-xs font-medium text-warning">
                  <FileWarning className="h-3.5 w-3.5" />
                  {t.documents.incomplete} ({missingFilesCount})
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-4 text-sm text-muted-foreground">
            <span dir="ltr" className="flex items-center gap-1.5"><IdCard className="h-4 w-4" />{employee.employeeNumber}</span>
            <span className="flex items-center gap-1.5"><Building2 className="h-4 w-4" />{translateLabel(department?.name ?? "", locale)}</span>
            <span className="flex items-center gap-1.5"><Clock className="h-4 w-4" />{translateLabel(shift?.name ?? "", locale)}</span>
            <span className="flex items-center gap-1.5"><Calendar className="h-4 w-4" />{employee.hireDate}</span>
          </div>
        </CardContent>
      </Card>

      <Tabs defaultValue="basic">
        <TabsList>
          <TabsTrigger value="basic">{t.employees.tabBasic}</TabsTrigger>
          <TabsTrigger value="documents">{t.documents.title}</TabsTrigger>
          {view.showAttendance && <TabsTrigger value="attendance">{t.employees.tabAttendance}</TabsTrigger>}
          {view.showPay && <TabsTrigger value="overtime">{t.employees.tabOvertime}</TabsTrigger>}
          {view.showPay && <TabsTrigger value="deductions">{t.employees.tabDeductions}</TabsTrigger>}
          {view.showPay && <TabsTrigger value="payroll">{t.employees.tabPayroll}</TabsTrigger>}
          {showCaseProof && <TabsTrigger value="case-proof">{t.caseProof.profileTitle}</TabsTrigger>}
          {showActions && <TabsTrigger value="actions">{t.common.actions}</TabsTrigger>}
        </TabsList>

        <TabsContent value="documents" className="flex flex-col gap-4">
          <DocumentsPanel
            employeeId={employee.id}
            documents={documents}
            requiredTypes={requiredDocs}
            // the two old upload slots are now signed papers: shown only for a file already on record
            hiddenTypes={[...inapplicableDocumentTypes(employee), "work_contract", "company_policy"]}
            lockedTypes={[...defaultRequiredDocumentTypes(employee), "driving_license"]}
            canManage={canManageDocs}
          />
          <AcknowledgmentsPanel
            employeeId={employee.id}
            acknowledgments={acknowledgments}
            requiredKeys={requiredAcks}
            canManage={canManageDocs}
          />
          {canManageDocs && (
            <GenerateDocumentCard
              employeeId={employee.id}
              templates={smartTemplates}
              history={smartHistory}
              ar={locale !== "en"}
              canManageTemplates={canManageDocs}
            />
          )}
        </TabsContent>

        <TabsContent value="basic">
          <Card>
            <CardContent className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
              <Field label={t.employees.colId} value={employee.employeeNumber} />
              {view.showDepartment && <Field label={t.employees.colDepartment} value={translateLabel(department?.name ?? "-", locale)} />}
              {view.showJobTitle && <Field label={t.employees.colJobTitle} value={translateLabel(employee.jobTitle, locale)} />}
              {view.showShift && <Field label={t.employees.colShift} value={translateLabel(shift?.name ?? "-", locale)} />}
              {view.showHireDate && <Field label={t.employees.formHireDate} value={employee.hireDate} />}
              {view.showPay && <Field label={t.employees.colBasicSalary} value={formatEGP(employee.basicSalary, locale)} />}
              {view.showPay && <Field label={t.employees.formAllowances} value={formatEGP(employee.allowances, locale)} />}
              {view.showAttendance && <Field label={t.employees.formBiometricId} value={employee.biometricDeviceUserId ?? t.biometricDevice.notLinked} />}
              {view.showStatus && (
              <Field
                label={t.employees.colStatus}
                value={
                  <Badge>
                    {
                      {
                        active: t.employees.statusActive,
                        on_leave: t.employees.statusOnLeave,
                        terminated: t.employees.statusTerminated,
                      }[employee.status]
                    }
                  </Badge>
                }
              />
              )}

              {view.showPersonalSection && (
              <div className="sm:col-span-2 lg:col-span-3 border-t border-border pt-3 -mb-1 mt-1">
                <p className="text-sm font-semibold text-muted-foreground">{t.employees.sectionPersonal}</p>
              </div>
              )}
              {view.showPersonalSection && <Field label={t.employees.formNationalId} value={employee.nationalId ?? "—"} />}
              {view.showPhone && <Field label={t.employees.formPhone} value={employee.phone ?? "—"} />}
              {view.showPersonalSection && <Field label={t.employees.formQualification} value={employee.qualification ?? "—"} />}
              {view.showPersonalSection && (
              <Field
                label={t.employees.formMilitaryStatus}
                value={
                  employee.militaryStatus
                    ? {
                        completed: t.employees.militaryCompleted,
                        exempted: t.employees.militaryExempted,
                        postponed: t.employees.militaryPostponed,
                        not_applicable: t.employees.militaryNotApplicable,
                      }[employee.militaryStatus]
                    : "—"
                }
              />
              )}
              {view.showPersonalSection && <Field label={t.employees.formAddress} value={employee.address ?? "—"} />}
              {canEdit && (
                <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center gap-3 border-t border-border pt-4">
                  <EmployeeFormDialog
                    departments={db.departments}
                    shifts={db.shifts}
                    {...formOptions}
                    employee={employee}
                    lenient={user.role === "admin"}
                    labeledTrigger
                  />
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {view.showAttendance && (
        <TabsContent value="attendance" className="flex flex-col gap-4">
          <LeaveBalanceCard balance={leaveBalance} />
          <PunchHistory
            employeeNumber={employee.employeeNumber}
            initialRows={dayRows}
            hasMore={hasOlderPunches}
            t={t}
            locale={locale}
            payTypeName={rules.name}
            times={{ start: schedule.start, end: schedule.end, overtime: schedule.overtimeStart }}
          />
        </TabsContent>
        )}

        {view.showPay && (
        <>
        <TabsContent value="overtime">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.reports.colDate}</TableHead>
                    <TableHead>{t.overtime.colHours}</TableHead>
                    <TableHead>{t.overtime.colRate}</TableHead>
                    <TableHead>{t.overtime.colAmount}</TableHead>
                    <TableHead>{t.common.status}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {overtime.length === 0 && (
                    <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">{t.employees.noOvertimeRecords}</TableCell></TableRow>
                  )}
                  {overtime.map((o) => (
                    <TableRow key={o.id}>
                      <TableCell>{o.date}</TableCell>
                      <TableCell className="tabular-nums">{o.hours}</TableCell>
                      <TableCell className="tabular-nums">{formatEGP(o.hourlyRate, locale)}</TableCell>
                      <TableCell className="tabular-nums">{formatEGP(o.amount, locale)}</TableCell>
                      <TableCell><Badge variant={o.status === "approved" ? "success" : o.status === "rejected" ? "destructive" : "warning"}>{requestStatusLabel(o.status, t)}</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="deductions">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.reports.colDate}</TableHead>
                    <TableHead>{t.deductions.colType}</TableHead>
                    <TableHead>{t.deductions.colAmount}</TableHead>
                    <TableHead>{t.deductions.colReason}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {deductions.length === 0 && (
                    <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">{t.employees.noDeductionRecords}</TableCell></TableRow>
                  )}
                  {deductions.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell>{d.date}</TableCell>
                      <TableCell>{deductionTypeLabel(d.type, t)}</TableCell>
                      <TableCell className="tabular-nums text-destructive">-{formatEGP(d.amount, locale)}</TableCell>
                      <TableCell className="text-muted-foreground">{d.reason}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="payroll">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.employees.period}</TableHead>
                    <TableHead>{t.employees.grossTotal}</TableHead>
                    <TableHead>{t.payroll.colDeductions}</TableHead>
                    <TableHead>{t.payroll.netSalary}</TableHead>
                    <TableHead className="text-end">{t.payroll.colDetails}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payrollRecords.length === 0 && (
                    <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">{t.employees.noPayrollRecords}</TableCell></TableRow>
                  )}
                  {payrollRecords.map(({ record, period }) => (
                    <TableRow key={record.id}>
                      <TableCell>{translateLabel(period?.label ?? "-", locale)}</TableCell>
                      <TableCell className="tabular-nums">{formatEGP(record.grossSalary, locale)}</TableCell>
                      <TableCell className="tabular-nums text-destructive">-{formatEGP(record.totalDeductions, locale)}</TableCell>
                      <TableCell className="tabular-nums font-semibold">{formatEGP(record.netSalary, locale)}</TableCell>
                      <TableCell className="text-end">
                        <Link href={`/payslip/${record.id}`} className="text-primary hover:underline">
                          {t.employees.viewBreakdown}
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
        </>
        )}

        {showCaseProof && (
          <TabsContent value="case-proof">
            <EmployeeCases cases={caseProofs} t={t} locale={locale} />
          </TabsContent>
        )}

        {showActions && (
          <TabsContent value="actions">
            <Card>
              <CardContent className="flex flex-wrap items-center gap-3 p-5">
                <ArchiveEmployeeButton
                  id={employee.id}
                  name={employee.name}
                  archived={archived}
                  manuallyArchived={isManuallyArchived(employee)}
                />
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-sm font-medium text-foreground">{value}</span>
    </div>
  );
}
