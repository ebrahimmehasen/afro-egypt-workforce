import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getLocale } from "@/lib/i18n/locale";
import { isLandingHost } from "@/lib/landing-host";
import { prisma } from "@/lib/prisma";
import { LandingPage } from "@/components/landing/landing-page";

/** "/" goes to the dashboard everywhere, except on the landing hostname (LANDING_HOSTS), where it is the public landing page. */
export default async function RootPage() {
  if (!isLandingHost((await headers()).get("host"))) redirect("/dashboard");
  const user = await getSession();
  const company = await prisma.companySettings.findUnique({ where: { id: "singleton" } });
  return (
    <LandingPage
      ar={(await getLocale()) !== "en"}
      company={{ name: company?.companyName ?? "", logoUrl: company?.logoUrl ?? "" }}
      signedIn={Boolean(user)}
    />
  );
}
