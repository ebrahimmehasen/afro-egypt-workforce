"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { recordChange } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { canManageEmployeeFiles } from "@/lib/permissions";
import { canViewEmployee } from "@/lib/scope";
import { getLocale } from "@/lib/i18n/locale";
import { today } from "@/lib/today";
import { ActionState } from "@/hooks/use-action-feedback";
import { MAX_BODY, MAX_TITLE, STARTER_TEMPLATES, renderTemplate, unknownPlaceholders } from "@/lib/smart-documents/render";
import { loadDocumentValues } from "@/lib/smart-documents/values";

// Smart Documents: HR writes templates, then prints one pre-filled for an employee. Every action re-checks on the server
// that the caller is the admin or HR holding the employees grant (the audience of the employee files), and writes its audit
// entry in the same transaction. Nothing here touches pay, attendance or leave.

const MODULE = "Smart Documents";

async function authorize() {
  const user = await getSession();
  const locale = await getLocale();
  const tr = (ar: string, en: string) => (locale === "en" ? en : ar);
  if (!user || !canManageEmployeeFiles(user)) return { user: null, tr } as const;
  return { user, tr } as const;
}

function refresh() {
  revalidatePath("/employees/document-templates");
  revalidatePath("/employees");
  revalidatePath("/audit-log");
}

export async function saveTemplate(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, tr } = await authorize();
  if (!user) return { error: tr("غير مسموح", "Not allowed") };
  const id = String(formData.get("id") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const body = String(formData.get("body") ?? "").replace(/\r\n/g, "\n").trim();
  const active = formData.get("active") === "on";
  if (title.length > MAX_TITLE) return { error: tr(`العنوان طويل جدًا (الحد ${MAX_TITLE} حرف)`, `The title is too long (max ${MAX_TITLE} characters)`), fields: ["title"] };
  if (body.length > MAX_BODY) return { error: tr(`نص النموذج طويل جدًا (الحد ${MAX_BODY} حرف)`, `The template text is too long (max ${MAX_BODY} characters)`), fields: ["body"] };
  if (title.length < 2 || body.length < 1) {
    return { error: tr("اكتب عنوانًا ونصًا للنموذج", "Enter a title and the text of the template"), fields: ["title", "body"] };
  }
  const unknown = unknownPlaceholders(body);
  if (unknown.length > 0) {
    return { error: tr(`حقل غير معروف: ${unknown.map((k) => `{{${k}}}`).join(" ")}`, `Unknown field: ${unknown.map((k) => `{{${k}}}`).join(" ")}`), fields: ["body"] };
  }
  if (id) {
    const existing = await prisma.documentTemplate.findUnique({ where: { id } });
    if (!existing) return { error: tr("النموذج غير موجود", "Template not found") };
    await recordChange({ module: MODULE, action: "Edit template", oldValue: existing.title, newValue: title }, (tx) =>
      tx.documentTemplate.update({ where: { id }, data: { title, body, active } }),
    );
  } else {
    await recordChange({ module: MODULE, action: "Create template", newValue: title }, (tx) => tx.documentTemplate.create({ data: { title, body, active } }));
  }
  refresh();
  return { success: true, message: tr("تم الحفظ", "Saved") };
}

export async function deleteTemplate(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, tr } = await authorize();
  if (!user) return { error: tr("غير مسموح", "Not allowed") };
  const id = String(formData.get("id") ?? "");
  const existing = await prisma.documentTemplate.findUnique({ where: { id } });
  if (!existing) return { error: tr("النموذج غير موجود", "Template not found") };
  // papers already printed keep their own copy of the text; only the link to the template goes
  await recordChange({ module: MODULE, action: "Delete template", oldValue: existing.title }, (tx) => tx.documentTemplate.delete({ where: { id } }));
  refresh();
  return { success: true, message: tr("تم الحذف", "Deleted") };
}

/** Adds the starter papers that are not already there (matched by title), so pressing it twice adds nothing. */
export async function addStarterTemplates(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  const { user, tr } = await authorize();
  if (!user) return { error: tr("غير مسموح", "Not allowed") };
  const have = new Set((await prisma.documentTemplate.findMany({ select: { title: true } })).map((r) => r.title));
  const toAdd = STARTER_TEMPLATES.filter((s) => !have.has(s.title));
  if (toAdd.length > 0) {
    await recordChange({ module: MODULE, action: "Add starter templates", newValue: toAdd.map((s) => s.title).join(", ") }, (tx) =>
      tx.documentTemplate.createMany({ data: toAdd.map((s, i) => ({ title: s.title, body: s.body, sortOrder: i })) }),
    );
  }
  refresh();
  return { success: true, message: tr("تمت الإضافة", "Added") };
}

/** Fills the chosen active template for one employee, keeps a frozen copy in the employee's file, and opens it to print. */
export async function generateDocument(formData: FormData): Promise<void> {
  const { user } = await authorize();
  if (!user) redirect("/employees");
  const employeeId = String(formData.get("employeeId") ?? "");
  const templateId = String(formData.get("templateId") ?? "");
  if (!(await canViewEmployee(user, employeeId))) redirect("/employees");
  const template = await prisma.documentTemplate.findFirst({ where: { id: templateId, active: true } });
  if (!template) redirect("/employees");
  const values = await loadDocumentValues(employeeId, today());
  if (!values) redirect("/employees");
  const doc = await recordChange(
    { module: MODULE, action: "Generate document", newValue: `${template.title} / ${values.employee_number}` },
    (tx) => tx.generatedDocument.create({ data: { employeeId, templateId: template.id, title: template.title, body: renderTemplate(template.body, values as unknown as Record<string, string>), createdBy: user.name } }),
  );
  revalidatePath("/employees");
  redirect(`/document-paper/${doc.id}`);
}
