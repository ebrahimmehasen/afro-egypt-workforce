import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAccess } from "@/lib/auth";
import { canManageApplications } from "@/lib/permissions";
import { getT } from "@/lib/i18n";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { JobDialog } from "@/components/recruitment/job-dialog";
import { JobsSection } from "@/components/recruitment/jobs-section";

export default async function JobsPage() {
  const user = await requireAccess("/employees");
  if (!canManageApplications(user)) redirect("/employees");
  const t = await getT();
  const r = t.recruitment.admin;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={r.jobs.title}
        description={r.jobs.intro}
        actions={
          <>
            <JobDialog />
            <Button asChild variant="outline"><Link href="/employees/applications">{r.back}</Link></Button>
          </>
        }
      />
      <JobsSection />
    </div>
  );
}
