import Image from "next/image";
import Link from "next/link";
import { Bot, Briefcase } from "lucide-react";

export interface LandingProps {
  ar: boolean;
  company: { name: string; logoUrl: string };
  signedIn: boolean;
}

/** The public front door: the company, and a button for each app under it. Nothing on it reads system data. */
export function LandingPage({ ar, company, signedIn }: LandingProps) {
  const tr = (a: string, e: string) => (ar ? a : e);
  const card = "flex flex-col gap-2 rounded-xl border bg-card p-6 text-start shadow-sm transition hover:border-primary";
  return (
    <main dir={ar ? "rtl" : "ltr"} className="flex min-h-screen flex-col items-center justify-center gap-10 bg-background px-4 py-12" data-testid="landing">
      <div className="flex flex-col items-center gap-4 text-center">
        {company.logoUrl && <Image src={company.logoUrl} alt={company.name} width={88} height={88} className="object-contain" />}
        <h1 className="text-3xl font-extrabold">{company.name}</h1>
      </div>
      <div className="grid w-full max-w-3xl gap-4 sm:grid-cols-2">
        <a href="/apply" className={card} data-testid="landing-jobs">
          <Briefcase className="h-6 w-6 text-primary" />
          <span className="text-lg font-bold">{tr("التقديم على وظيفة", "Apply for a job")}</span>
          <span className="text-sm text-muted-foreground">{tr("املأ بياناتك وهنتواصل معاك", "Fill in your details and we will get back to you")}</span>
        </a>
        <Link href={signedIn ? "/assistant" : "/login"} className={card} data-testid="landing-assistant">
          <Bot className="h-6 w-6 text-primary" />
          <span className="text-lg font-bold">{tr("المساعد الذكي", "AI assistant")}</span>
          <span className="text-sm text-muted-foreground">{signedIn ? tr("افتح المحادثة", "Open the chat") : tr("تسجيل الدخول للمديرين", "Sign in for managers")}</span>
        </Link>
      </div>
    </main>
  );
}
