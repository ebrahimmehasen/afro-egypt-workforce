import { getDb } from "@/lib/data";
import { requireAccess } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { PageHeader } from "@/components/shared/page-header";
import { CompanySettingsForm } from "@/components/settings/settings-forms";
import { Card, CardContent } from "@/components/ui/card";
import { HolidaysCard } from "@/components/settings/holidays-card";
import { GeneralPaySection, LeaveAccrualSection, PayRulesSection, PayTypesSection, WorkSchedulesSection } from "@/components/settings/pay-settings";
import { EvaluationScaleSection, JobLevelsSection } from "@/components/settings/evaluation-settings";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { canManageApplications } from "@/lib/permissions";
import { loadRecruitmentSettings } from "@/lib/recruitment/data";
import { JobsSection } from "@/components/recruitment/jobs-section";
import { JobDialog } from "@/components/recruitment/job-dialog";
import { AllowOtherJobSwitch } from "@/components/recruitment/allow-other-job-switch";
import { CvAiSummarySwitch } from "@/components/recruitment/cv-ai-summary-switch";
import { Button } from "@/components/ui/button";
import { CardHeader, CardTitle } from "@/components/ui/card";
import { loadScheduleRows } from "@/lib/work-schedules";
import { dayStr } from "@/lib/serialize";
import { ApprovalSmsSection } from "@/components/settings/approval-sms";
import { NotificationCleanupSection } from "@/components/settings/notification-cleanup";
import { loadNotificationCleanupSettings } from "@/lib/notification-cleanup";
import { APPROVAL_SMS_EVENTS, DEFAULT_APPROVAL_SMS } from "@/lib/sms/approval";
import { canManageEmployeeFiles } from "@/lib/permissions";
import { today } from "@/lib/today";
import { toPayTypeRules } from "@/lib/pay-context";
import { parseWeeklyOffDays } from "@/lib/pay-engine";
import { CompanyLogo } from "@/components/brand/company-logo";
import { logoOrNull } from "@/lib/brand-logo";

export default async function SettingsPage() {
  const user = await requireAccess("/settings");

  const db = await getDb();
  const t = await getT();
  const recruitmentSettings = await loadRecruitmentSettings();
  const notificationCleanup = await loadNotificationCleanupSettings();
  const smsTemplates = await prisma.approvalSmsTemplate.findMany();
  const [holidays, payTypes, schedules] = await Promise.all([
    prisma.holiday.findMany({ orderBy: { from: "desc" } }),
    prisma.payType.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      include: { _count: { select: { employees: { where: { deletedAt: null } } } } },
    }),
    loadScheduleRows(),
  ]);
  // Pay types, schedules and rules decide how everyone is paid: only the main admin changes them.
  const canManagePay = user.role === "admin";
  // Job levels and the rating scale are evaluation-only (see /evaluation): same admin-only gate, loaded only for
  // the admin so the data is never even fetched for anyone else.
  const [jobLevels, scaleItems] = canManagePay
    ? await Promise.all([
        prisma.jobLevel.findMany({ where: { deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { _count: { select: { changes: true } } } }),
        prisma.evaluationScaleItem.findMany({ where: { deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { _count: { select: { reviews: true } } } }),
      ])
    : [[], []];
  const payTypeRows = payTypes.map((p) => ({
    ...toPayTypeRules(p),
    active: p.active,
    deletedAt: p.deletedAt ? p.deletedAt.toISOString() : null,
    employees: p._count.employees,
  }));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t.settings.title} description={t.settings.description} />

      <Card>
        <CardContent className="flex items-center gap-4 p-5">
          <div className="relative h-16 w-16 overflow-hidden rounded-lg bg-white p-1 ring-1 ring-border">
            <CompanyLogo src={logoOrNull(db.companySettings.logoUrl)} name={db.companySettings.companyName} width={56} height={56} className="h-full w-full text-[10px]" />
          </div>
          <div>
            <p className="font-semibold text-foreground">{db.companySettings.companyName}</p>
            <p className="text-sm text-muted-foreground">{t.settings.currentLogo}</p>
          </div>
        </CardContent>
      </Card>

      <CompanySettingsForm settings={db.companySettings} />
      <PayTypesSection
        canManage={canManagePay}
        payTypes={payTypeRows}
      />
      <WorkSchedulesSection
        canManage={canManagePay}
        schedules={schedules}
      />
      <PayRulesSection
        canManage={canManagePay}
        payTypes={payTypeRows}
      />
      <GeneralPaySection
        canManage={canManagePay}
        weeklyOffDays={parseWeeklyOffDays(db.attendanceSettings.weeklyOffDays)}
        payPeriodStartDay={db.payrollSettings.payPeriodStartDay}
        approveOnlyAfterPeriodEnd={db.payrollSettings.approveOnlyAfterPeriodEnd ?? false}
        autoApproveAtPeriodEnd={db.payrollSettings.autoApproveAtPeriodEnd ?? false}
        creditWorkedHolidays={db.payrollSettings.creditWorkedHolidays ?? false}
        recordedExcuseCountsAnyTime={db.payrollSettings.recordedExcuseCountsAnyTime ?? false}
      />
      <LeaveAccrualSection
        canManage={canManagePay}
        annualDaysPerYear={db.payrollSettings.annualDaysPerYear}
        firstYearLeaveDays={db.payrollSettings.firstYearLeaveDays}
        seniorLeaveDays={db.payrollSettings.seniorLeaveDays}
        eligibilityMonths={db.payrollSettings.eligibilityMonths}
        annualNoticeHours={db.payrollSettings.annualNoticeHours}
        casualDaysPerYear={db.payrollSettings.casualDaysPerYear}
        casualCapEnabled={db.payrollSettings.casualCapEnabled}
        sickAlwaysPermitted={db.payrollSettings.sickAlwaysPermitted ?? true}
        excusedNotFromBalance={db.payrollSettings.excusedNotFromBalance ?? true}
      />
      <NotificationCleanupSection settings={notificationCleanup} canManage={user.role === "admin"} />
      <ApprovalSmsSection
        canManage={canManageEmployeeFiles(user)}
        rows={APPROVAL_SMS_EVENTS.map((k) => {
          const saved = smsTemplates.find((r) => r.eventKey === k);
          return { eventKey: k, body: saved?.body ?? DEFAULT_APPROVAL_SMS[k], enabled: saved?.enabled ?? false };
        })}
      />
      <HolidaysCard
        holidays={holidays.map((h) => ({ id: h.id, name: h.name, from: dayStr(h.from), to: dayStr(h.to) }))}
        today={today()}
      />
      {canManageApplications(user) && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>{t.recruitment.admin.recruitmentCard.title}</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">{t.recruitment.admin.recruitmentCard.intro}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <JobDialog />
              <Button asChild variant="outline"><Link href="/employees/applications/form">{t.recruitment.admin.recruitmentCard.formLink}</Link></Button>
              <Button asChild variant="outline"><Link href="/employees/applications">{t.recruitment.admin.recruitmentCard.applicantsLink}</Link></Button>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <AllowOtherJobSwitch initial={recruitmentSettings.allowOtherJob} />
            <CvAiSummarySwitch initial={recruitmentSettings.cvAiSummary} />
            <JobsSection />
          </CardContent>
        </Card>
      )}
      {canManagePay && (
        <>
          <JobLevelsSection levels={jobLevels.map((l) => ({ id: l.id, name: l.name, sortOrder: l.sortOrder, inUse: l._count.changes > 0 }))} />
          <EvaluationScaleSection items={scaleItems.map((s) => ({ id: s.id, label: s.label, sortOrder: s.sortOrder, inUse: s._count.reviews > 0 }))} />
        </>
      )}
    </div>
  );
}
