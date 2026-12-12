import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { getSession } from "@/lib/auth";
import { canManageEmployeeFiles } from "@/lib/permissions";
import { canViewEmployee } from "@/lib/scope";
import { getLocale } from "@/lib/i18n/locale";
import { prisma } from "@/lib/prisma";
import { PrintButton } from "@/components/payroll/print-button";
import { CompanyLogo } from "@/components/brand/company-logo";
import { logoOrNull } from "@/lib/brand-logo";
import { COMPANY } from "@/lib/constants";

export const metadata: Metadata = { title: "Document" };

/**
 * One generated paper on a plain sheet, headed by the company logo (far left, large) and the Arabic company name centred,
 * ready to print and sign. It shows the frozen
 * text saved when it was generated. Who may open it: the admin or HR with the employees grant, for an employee they can see.
 * Anyone else gets "not found".
 */
export default async function DocumentPaperPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSession();
  if (!user) redirect("/login");
  if (!canManageEmployeeFiles(user)) notFound();
  const { id } = await params;
  const doc = await prisma.generatedDocument.findUnique({ where: { id }, include: { employee: { select: { employeeNumber: true } } } });
  if (!doc || !(await canViewEmployee(user, doc.employeeId))) notFound();
  const company = await prisma.companySettings.findUnique({ where: { id: "singleton" } });
  const logo = logoOrNull(company?.logoUrl);
  const ar = (await getLocale()) !== "en";
  return (
    <div className="min-h-screen bg-white py-8 print:py-0">
      <div className="mx-auto flex max-w-2xl flex-col gap-4 px-4">
        <div className="flex items-center justify-between no-print">
          <Link href={`/employees/${doc.employee.employeeNumber}`} className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <ArrowRight className="h-4 w-4 rtl:rotate-180" />
            {ar ? "رجوع" : "Back"}
          </Link>
          <PrintButton label={ar ? "طباعة" : "Print"} />
        </div>
        <div className="rounded-lg border border-border bg-white p-8 print:border-none print:p-0">
          {/* The letterhead is laid out left-to-right whatever the page language: logo at the far left, name centred
              between two equal side columns. The name is the fixed Arabic company name, not the text stored in settings. */}
          <div data-testid="paper-letterhead" dir="ltr" className="grid grid-cols-[8rem_1fr_8rem] items-center gap-4 border-b border-border pb-6">
            {logo ? (
              <div className="relative h-32 w-32 shrink-0"><CompanyLogo src={logo} name={COMPANY.name} width={128} height={128} className="h-full w-full" /></div>
            ) : (
              <div />
            )}
            <p dir="rtl" className="text-center text-xl font-extrabold text-foreground">{COMPANY.name}</p>
            <div aria-hidden />
          </div>
          <h1 className="mt-6 text-lg font-bold">{doc.title}</h1>
          <div data-testid="document-body" className="mt-4 whitespace-pre-wrap text-sm leading-8 text-foreground">{doc.body}</div>
        </div>
      </div>
    </div>
  );
}
