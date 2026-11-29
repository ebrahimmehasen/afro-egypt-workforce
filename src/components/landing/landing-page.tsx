import Image from "next/image";
import Link from "next/link";
import { Bot, Briefcase, Users } from "lucide-react";

export interface LandingProps {
  ar: boolean;
  company: { name: string; logoUrl: string };
  signedIn: boolean;
  /** Only an admin, and only where the assistant service is set up; the chat itself is the same one inside the system. */
  showAssistant: boolean;
  jobsUrl: string | null;
}

/** The public front door: the company, and a button for each app under it. Nothing on it reads system data. */
export function LandingPage({ ar, company, signedIn, showAssistant, jobsUrl }: LandingProps) {
  const tr = (a: string, e: string) => (ar ? a : e);
  const card = "flex flex-col gap-2 rounded-xl border bg-card p-6 text-start shadow-sm transition hover:border-primary";
  return (
    <main dir={ar ? "rtl" : "ltr"} className="flex min-h-screen flex-col items-center justify-center gap-10 bg-background px-4 py-12" data-testid="landing">
      <div className="flex flex-col items-center gap-4 text-center">
        {company.logoUrl && <Image src={company.logoUrl} alt={company.name} width={88} height={88} className="object-contain" />}
        <h1 className="text-3xl font-extrabold">{company.name}</h1>
      </div>
      <div className="grid w-full max-w-3xl gap-4 sm:grid-cols-2">
        <Link href={signedIn ? "/dashboard" : "/login"} className={card} data-testid="landing-system">
          <Users className="h-6 w-6 text-primary" />
          <span className="text-lg font-bold">{tr("نظام الموارد البشرية", "HR and workforce system")}</span>
          <span className="text-sm text-muted-foreground">{signedIn ? tr("افتح النظام", "Open the system") : tr("تسجيل الدخول للموظفين والإدارة", "Sign in for staff and management")}</span>
        </Link>
        {showAssistant && (
          <Link href="/dashboard" className={card} data-testid="landing-assistant">
            <Bot className="h-6 w-6 text-primary" />
            <span className="text-lg font-bold">{tr("المساعد الذكي", "AI assistant")}</span>
            <span className="text-sm text-muted-foreground">{tr("للمديرين فقط. نفس المحادثة اللي جوه النظام، من زر المساعد.", "Admins only. The same chat as inside the system, from the assistant button.")}</span>
          </Link>
        )}
        {jobsUrl && (
          <a href={jobsUrl} className={card} data-testid="landing-jobs">
            <Briefcase className="h-6 w-6 text-primary" />
            <span className="text-lg font-bold">{tr("التقديم على وظيفة", "Apply for a job")}</span>
            <span className="text-sm text-muted-foreground">{tr("صفحة التقديم المنفصلة", "The separate application page")}</span>
          </a>
        )}
      </div>
    </main>
  );
}
