import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAccess } from "@/lib/auth";
import { canManageEmployeeFiles } from "@/lib/permissions";
import { getLocale } from "@/lib/i18n/locale";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { DeleteTemplateButton, StarterTemplatesButton, TemplateDialog } from "@/components/smart-documents/template-editor";

export default async function DocumentTemplatesPage() {
  const user = await requireAccess("/employees");
  if (!canManageEmployeeFiles(user)) redirect("/employees");
  const ar = (await getLocale()) !== "en";
  const tr = (a: string, e: string) => (ar ? a : e);
  const templates = await prisma.documentTemplate.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={tr("الأوراق الذكية (النماذج)", "Smart documents (templates)")}
        description={tr("اكتب الورقة مرة واحدة، وبعدين اطبعها متعبية ببيانات أي موظف من صفحته.", "Write a paper once, then print it pre-filled with any employee's data from their page.")}
        actions={
          <>
            <TemplateDialog />
            <StarterTemplatesButton />
            <Button asChild variant="outline"><Link href="/employees">{tr("رجوع", "Back")}</Link></Button>
          </>
        }
      />
      {templates.length === 0 ? (
        <Card><CardContent className="p-6 text-sm text-muted-foreground">{tr("مفيش نماذج لسه. ضيف نموذج أو اضغط «إضافة نماذج جاهزة».", "No templates yet. Add one, or press “Add starter templates”.")}</CardContent></Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2" data-testid="template-list">
          {templates.map((t) => (
            <Card key={t.id}>
              <CardContent className="flex flex-col gap-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold">{t.title}</h3>
                  {!t.active && <Badge variant="secondary">{tr("موقوف", "Off")}</Badge>}
                </div>
                <p className="line-clamp-3 whitespace-pre-line text-sm text-muted-foreground">{t.body}</p>
                <div className="flex gap-2">
                  <TemplateDialog template={{ id: t.id, title: t.title, body: t.body, active: t.active }} />
                  <DeleteTemplateButton id={t.id} />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
