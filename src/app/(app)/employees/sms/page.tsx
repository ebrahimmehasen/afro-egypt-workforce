import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAccess } from "@/lib/auth";
import { canManageEmployeeFiles } from "@/lib/permissions";
import { getLocale } from "@/lib/i18n/locale";
import { prisma } from "@/lib/prisma";
import { smsProviderState } from "@/lib/sms/config";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { SmsComposer } from "@/components/sms/sms-composer";
import { DeleteSmsTemplateButton, SmsTemplateDialog, StarterSmsTemplatesButton } from "@/components/sms/sms-templates";

export default async function SmsPage() {
  const user = await requireAccess("/employees");
  if (!canManageEmployeeFiles(user)) redirect("/employees");
  const ar = (await getLocale()) !== "en";
  const tr = (a: string, e: string) => (ar ? a : e);
  const provider = smsProviderState();
  const [employees, departments, categories, templates, log] = await Promise.all([
    prisma.employee.findMany({ where: { deletedAt: null, status: { not: "terminated" } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.department.findMany({ where: { deletedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.payType.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.smsTemplate.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.smsMessage.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  const statusLabel = (s: string) => (s === "queued" ? tr("في الطابور", "Queued") : s === "sent" ? tr("اتبعتت", "Sent") : tr("مش اتبعتت", "Not sent"));
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={tr("رسائل SMS / تنبيهات الموظفين", "SMS / Employee alerts")}
        description={tr("اختار موظف أو كل الموظفين أو فئة أو قسم، واكتب الرسالة (مثلًا إجازة رسمية).", "Pick an employee, everyone, a category or a department and write the message (for example an official holiday notice).")}
        actions={<Button asChild variant="outline"><Link href="/employees">{tr("رجوع", "Back")}</Link></Button>}
      />
      {!provider.configured && (
        <Card><CardContent className="p-4 text-sm" data-testid="sms-off">
          {tr("الإرسال مقفول: مفيش مزود رسائل متوصل. أي رسالة بتتسجل في السجل بس ومبتتبعتش ومفيش أي تكلفة.", "Sending is off: no SMS provider is connected. A message is only recorded in the log and is not sent, so nothing is spent.")}
        </CardContent></Card>
      )}
      <Card><CardContent className="p-4"><SmsComposer employees={employees} departments={departments} categories={categories} templates={templates.map((t) => ({ id: t.id, title: t.title, body: t.body }))} providerReady={provider.configured} /></CardContent></Card>
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">{tr("القوالب", "Templates")}</h2>
          <div className="flex gap-2"><SmsTemplateDialog /><StarterSmsTemplatesButton /></div>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {templates.map((t) => (
            <Card key={t.id}><CardContent className="flex flex-col gap-2 p-4">
              <h3 className="font-semibold">{t.title}</h3>
              <p className="whitespace-pre-line text-sm text-muted-foreground">{t.body}</p>
              <div className="flex gap-2"><SmsTemplateDialog template={{ id: t.id, title: t.title, body: t.body }} /><DeleteSmsTemplateButton id={t.id} /></div>
            </CardContent></Card>
          ))}
        </div>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">{tr("السجل", "Log")}</h2>
        {log.length === 0 ? (
          <Card><CardContent className="p-4 text-sm text-muted-foreground">{tr("مفيش رسائل لسه.", "No messages yet.")}</CardContent></Card>
        ) : (
          <div className="flex flex-col gap-2" data-testid="sms-log">
            {log.map((m) => (
              <Card key={m.id}><CardContent className="flex flex-col gap-1 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">{statusLabel(m.status)}</Badge>
                  <span>{m.createdAt.toISOString().slice(0, 16).replace("T", " ")}</span>
                  <span className="text-muted-foreground">{m.createdBy}</span>
                  <span>{tr(`${m.recipientCount} مستلم`, `${m.recipientCount} recipients`)}{m.withoutPhoneCount > 0 ? tr(` (${m.withoutPhoneCount} بدون رقم)`, ` (${m.withoutPhoneCount} without a number)`) : ""}</span>
                </div>
                <p className="whitespace-pre-line">{m.body}</p>
              </CardContent></Card>
            ))}
          </div>
        )}
      </section>
      <p className="text-xs text-muted-foreground">{tr("الرسائل ملهاش أي علاقة بالمرتبات أو الحضور.", "Messages have no effect on payroll or attendance.")}</p>
    </div>
  );
}
