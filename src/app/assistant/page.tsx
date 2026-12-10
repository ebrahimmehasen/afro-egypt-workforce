import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { canUseAssistant } from "@/lib/permissions";
import { getLocale } from "@/lib/i18n/locale";
import { prisma } from "@/lib/prisma";
import { logoutAction } from "@/lib/actions/auth";
import { AssistantWidget } from "@/components/assistant/assistant-widget";
import { Button } from "@/components/ui/button";
import { CompanyLogo } from "@/components/brand/company-logo";
import { logoOrNull } from "@/lib/brand-logo";

// The AI chat as a page of its own: this is all the public hostname opens after sign-in. Admin only, verified here on every
// request (the middleware only checks that a cookie exists), and only where the assistant service is set up.
export const dynamic = "force-dynamic";

export default async function AssistantPage() {
  const user = await getSession();
  if (!user) redirect("/login");
  if (!canUseAssistant(user) || !process.env.ASSISTANT_BRIDGE_SECRET) notFound();
  const company = await prisma.companySettings.findUnique({ where: { id: "singleton" } });
  const ar = (await getLocale()) !== "en";
  return (
    <main dir={ar ? "rtl" : "ltr"} className="flex min-h-screen flex-col gap-4 bg-background px-4 py-6" data-testid="assistant-page">
      <header className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <CompanyLogo src={logoOrNull(company?.logoUrl)} name={company?.companyName ?? ""} width={40} height={40} className="w-10 text-[9px]" />
          <span className="font-bold">{company?.companyName ?? ""}</span>
        </div>
        <form action={logoutAction}>
          <Button type="submit" variant="outline" size="sm">{ar ? "تسجيل الخروج" : "Sign out"}</Button>
        </form>
      </header>
      <AssistantWidget embedded />
    </main>
  );
}
