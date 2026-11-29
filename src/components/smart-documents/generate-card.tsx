import Link from "next/link";
import { FileText } from "lucide-react";
import { generateDocument } from "@/lib/actions/smart-documents";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export interface GeneratedView { id: string; title: string; createdBy: string; createdAt: string }

/** On the employee page: pick a template, get the paper pre-filled with this employee's data; below, the papers already printed. */
export function GenerateDocumentCard({
  employeeId,
  templates,
  history,
  ar,
  canManageTemplates,
}: {
  employeeId: string;
  templates: { id: string; title: string }[];
  history: GeneratedView[];
  ar: boolean;
  canManageTemplates: boolean;
}) {
  const tr = (a: string, e: string) => (ar ? a : e);
  return (
    <Card data-testid="smart-documents-card">
      <CardHeader className="flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-base"><FileText className="h-4 w-4" />{tr("أوراق جاهزة للطباعة", "Printable papers")}</CardTitle>
        {canManageTemplates && <Button asChild size="sm" variant="outline"><Link href="/employees/document-templates">{tr("إدارة النماذج", "Manage templates")}</Link></Button>}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {templates.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tr("مفيش نماذج متاحة.", "No templates available.")}</p>
        ) : (
          <form action={generateDocument} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="employeeId" value={employeeId} />
            <select name="templateId" required className="h-10 min-w-56 rounded-md border border-input bg-background px-3 text-sm">
              {templates.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
            </select>
            <Button type="submit">{tr("إنشاء وطباعة", "Generate and print")}</Button>
          </form>
        )}
        {history.length > 0 && (
          <ul className="flex flex-col divide-y rounded-md border text-sm" data-testid="generated-history">
            {history.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-2 p-2.5">
                <span><Link className="font-medium underline" href={`/document-paper/${h.id}`}>{h.title}</Link></span>
                <span className="text-xs text-muted-foreground" dir="ltr">{h.createdAt} · {h.createdBy}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
