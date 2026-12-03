"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { recordChange } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { canManageEmployeeFiles } from "@/lib/permissions";
import { canViewEmployee } from "@/lib/scope";
import { getLocale } from "@/lib/i18n/locale";
import { ActionState } from "@/hooks/use-action-feedback";
import { smsProviderState } from "@/lib/sms/config";
import { APPROVAL_SMS_EVENTS, MAX_APPROVAL_SMS } from "@/lib/sms/approval";
import { MAX_SMS_BODY, STARTER_SMS_TEMPLATES, isAudienceKind, resolveAudience } from "@/lib/sms/audience";
import { storedRecipient, type SmsRecipientState } from "@/lib/sms/log";

// SMS / Employee alerts. Admin and HR with the employees grant only (same audience as the employee files). The provider is
// not wired: sendSms records the attempt in the log as "not sent" and calls nothing external, so nothing can be spent.

const MODULE = "SMS alerts";

async function authorize() {
  const user = await getSession();
  const locale = await getLocale();
  const tr = (ar: string, en: string) => (locale === "en" ? en : ar);
  if (!user || !canManageEmployeeFiles(user)) return { user: null, tr } as const;
  return { user, tr } as const;
}

function refresh() {
  revalidatePath("/employees/sms");
  revalidatePath("/audit-log");
}

export async function saveSmsTemplate(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, tr } = await authorize();
  if (!user) return { error: tr("غير مسموح", "Not allowed") };
  const id = String(formData.get("id") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const body = String(formData.get("body") ?? "").replace(/\r\n/g, "\n").trim();
  if (title.length < 2 || title.length > 120 || body.length < 1 || body.length > MAX_SMS_BODY) {
    return { error: tr("اكتب عنوانًا ونص الرسالة", "Enter a title and the message text"), fields: ["title", "body"] };
  }
  if (id) {
    const existing = await prisma.smsTemplate.findUnique({ where: { id } });
    if (!existing) return { error: tr("القالب غير موجود", "Template not found") };
    await recordChange({ module: MODULE, action: "Edit template", oldValue: existing.title, newValue: title }, (tx) => tx.smsTemplate.update({ where: { id }, data: { title, body } }));
  } else {
    await recordChange({ module: MODULE, action: "Create template", newValue: title }, (tx) => tx.smsTemplate.create({ data: { title, body } }));
  }
  refresh();
  return { success: true, message: tr("تم الحفظ", "Saved") };
}

export async function deleteSmsTemplate(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, tr } = await authorize();
  if (!user) return { error: tr("غير مسموح", "Not allowed") };
  const id = String(formData.get("id") ?? "");
  const existing = await prisma.smsTemplate.findUnique({ where: { id } });
  if (!existing) return { error: tr("القالب غير موجود", "Template not found") };
  await recordChange({ module: MODULE, action: "Delete template", oldValue: existing.title }, (tx) => tx.smsTemplate.delete({ where: { id } }));
  refresh();
  return { success: true, message: tr("تم الحذف", "Deleted") };
}

export async function addStarterSmsTemplates(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  const { user, tr } = await authorize();
  if (!user) return { error: tr("غير مسموح", "Not allowed") };
  const have = new Set((await prisma.smsTemplate.findMany({ select: { title: true } })).map((r) => r.title));
  const toAdd = STARTER_SMS_TEMPLATES.filter((s) => !have.has(s.title));
  if (toAdd.length > 0) {
    await recordChange({ module: MODULE, action: "Add starter templates", newValue: toAdd.map((s) => s.title).join(", ") }, (tx) => tx.smsTemplate.createMany({ data: toAdd }));
  }
  refresh();
  return { success: true, message: tr("تمت الإضافة", "Added") };
}

/** Works out the audience (limited to employees this user may see) and writes one log row. Never calls a provider. */
export async function sendSms(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, tr } = await authorize();
  if (!user) return { error: tr("غير مسموح", "Not allowed") };
  const kind = String(formData.get("audience") ?? "");
  const ref = String(formData.get("ref") ?? "");
  const body = String(formData.get("body") ?? "").replace(/\r\n/g, "\n").trim();
  if (!isAudienceKind(kind)) return { error: tr("اختار المستلمين", "Choose who receives it"), fields: ["audience"] };
  if (body.length < 1 || body.length > MAX_SMS_BODY) return { error: tr("اكتب نص الرسالة", "Enter the message text"), fields: ["body"] };
  if (kind !== "all" && !ref) return { error: tr("اختار المستلم", "Choose the recipient"), fields: ["ref"] };

  const rows = await prisma.employee.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true, phone: true, departmentId: true, payTypeId: true, status: true },
  });
  const visible: typeof rows = [];
  for (const r of rows) if (await canViewEmployee(user, r.id)) visible.push(r);
  const audience = resolveAudience(kind, ref, visible.map((r) => ({ id: r.id, name: r.name, phone: r.phone, departmentId: r.departmentId, categoryId: r.payTypeId, status: r.status })));
  if (audience.recipients.length === 0) return { error: tr("مفيش مستلمين لديهم رقم موبايل", "No recipient has a phone number") };

  const state = smsProviderState();
  const status: SmsRecipientState = state.configured ? "queued" : "not_sent";
  await recordChange({ module: MODULE, action: state.configured ? "Queue message" : "Message not sent (no provider)", newValue: `${kind}: ${audience.recipients.length}` }, (tx) =>
    tx.smsMessage.create({
      data: {
        audience: kind,
        audienceRef: ref,
        body,
        recipientCount: audience.recipients.length,
        withoutPhoneCount: audience.withoutPhone.length,
        recipientsJson: JSON.stringify(audience.recipients.map((r) => storedRecipient(r, status))),
        status,
        createdBy: user.name,
      },
    }),
  );
  refresh();
  return state.configured
    ? { success: true, message: tr("اتسجلت في الطابور", "Queued") }
    : { error: tr("مش اتبعتت: مزود الرسائل مش متوصل. اتسجلت في السجل بس.", "Not sent: no SMS provider is configured. It was only recorded in the log.") };
}

/** Saves the four after-a-decision SMS texts and their on/off switches (Settings). Nothing is sent: the provider is not wired. */
export async function saveApprovalSmsTemplates(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, tr } = await authorize();
  if (!user) return { error: tr("غير مسموح", "Not allowed") };
  const rows: { eventKey: string; body: string; enabled: boolean }[] = [];
  for (const eventKey of APPROVAL_SMS_EVENTS) {
    const body = String(formData.get(`body_${eventKey}`) ?? "").replace(/\r\n/g, "\n").trim();
    if (body.length < 1 || body.length > MAX_APPROVAL_SMS) return { error: tr("اكتب نص كل رسالة (حتى 320 حرف)", "Enter every message text (up to 320 characters)"), fields: [`body_${eventKey}`] };
    rows.push({ eventKey, body, enabled: formData.get(`enabled_${eventKey}`) === "on" });
  }
  await recordChange({ module: MODULE, action: "Edit approval SMS templates", newValue: rows.map((r) => `${r.eventKey}:${r.enabled ? "on" : "off"}`).join(", ") }, async (tx) => {
    for (const r of rows) {
      await tx.approvalSmsTemplate.upsert({ where: { eventKey: r.eventKey }, update: { body: r.body, enabled: r.enabled }, create: r });
    }
  });
  revalidatePath("/settings");
  revalidatePath("/audit-log");
  return { success: true, message: tr("تم الحفظ", "Saved") };
}
