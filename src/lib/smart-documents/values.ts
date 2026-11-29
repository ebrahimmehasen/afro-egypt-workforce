import { prisma } from "@/lib/prisma";
import { dayStr } from "@/lib/serialize";
import type { DocumentValues } from "@/lib/smart-documents/render";

/** The data one employee's paper is filled from. Read from the database at the moment of generation. */
export async function loadDocumentValues(employeeId: string, todayStr: string): Promise<DocumentValues | null> {
  const e = await prisma.employee.findUnique({ where: { id: employeeId }, include: { department: { select: { name: true } } } });
  if (!e) return null;
  const c = await prisma.companySettings.findUnique({ where: { id: "singleton" } });
  return {
    employee_name: e.name,
    employee_number: e.employeeNumber,
    national_id: e.nationalId ?? "",
    job_title: e.jobTitle,
    department: e.department?.name ?? "",
    hire_date: dayStr(e.hireDate),
    phone: e.phone ?? "",
    address: e.address ?? "",
    qualification: e.qualification ?? "",
    today: todayStr,
    company_name: c?.companyName ?? "",
    company_address: c?.address ?? "",
    company_phone: c?.phone ?? "",
  };
}
