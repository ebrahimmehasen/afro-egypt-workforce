"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { recordChange } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { canManageEmployeeFiles } from "@/lib/permissions";
import { canViewEmployee } from "@/lib/scope";
import { canBeRequired, defaultRequiredDocumentTypes, parseRequiredDocuments, requiredDocumentTypes, withRequirement } from "@/lib/documents";
import { EMPLOYEE_DOCUMENT_TYPES, EmployeeDocumentType } from "@/lib/types";
import { ActionState } from "@/hooks/use-action-feedback";
import { getT } from "@/lib/i18n";

/** Moves one document type between this employee's "required" and "additional" lists. */
export async function setDocumentRequired(
  employeeId: string,
  type: EmployeeDocumentType,
  required: boolean,
): Promise<ActionState> {
  const t = await getT();
  const user = await getSession();
  if (!user || !canManageEmployeeFiles(user)) return { error: t.validation.invalidData };
  if (!EMPLOYEE_DOCUMENT_TYPES.includes(type) || !canBeRequired(type)) return { error: t.validation.invalidData };
  if (!(await canViewEmployee(user, employeeId))) return { error: t.validation.employeeNotFound };

  const employee = await prisma.employee.findFirst({ where: { id: employeeId, deletedAt: null } });
  if (!employee) return { error: t.validation.employeeNotFound };

  const current = requiredDocumentTypes({
    gender: employee.gender ?? undefined,
    isDriver: employee.isDriver,
    jobTitle: employee.jobTitle,
    requiredDocuments: parseRequiredDocuments(employee.requiredDocuments),
  });
  if (current.includes(type) === required) return { success: true, message: t.documents.requirementSaved };

  const next = withRequirement(current, type, required, defaultRequiredDocumentTypes({ gender: employee.gender ?? undefined, isDriver: employee.isDriver, jobTitle: employee.jobTitle }));

  await recordChange(
    {
      module: t.nav.employees,
      action: t.documents.auditRequirement,
      newValue: `${t.documents.types[type]} — ${required ? t.documents.requiredLabel : t.documents.optionalLabel}`,
      reason: `${employee.name} (${employee.employeeNumber})`,
    },
    (tx) =>
      tx.employee.update({
        where: { id: employeeId },
        data: { requiredDocuments: next ?? Prisma.DbNull },
      }),
  );

  revalidatePath(`/employees/${employee.employeeNumber}`);
  revalidatePath("/employees");
  return { success: true, message: t.documents.requirementSaved };
}

const DOCUMENT_ROTATIONS = [0, 90, 180, 270] as const;

/**
 * Saves how a document image is turned in the viewer. Display only: the stored file is not rewritten, so the original is
 * always intact and "0" brings it back. Same audience as the employee files.
 */
export async function setDocumentRotation(documentId: string, rotation: number): Promise<ActionState> {
  const t = await getT();
  const user = await getSession();
  if (!user || !canManageEmployeeFiles(user)) return { error: t.validation.invalidData };
  if (!(DOCUMENT_ROTATIONS as readonly number[]).includes(rotation)) return { error: t.validation.invalidData };
  const doc = await prisma.employeeDocument.findUnique({ where: { id: documentId }, select: { id: true, employeeId: true } });
  if (!doc || !(await canViewEmployee(user, doc.employeeId))) return { error: t.validation.invalidData };
  await prisma.employeeDocument.update({ where: { id: documentId }, data: { rotation } });
  return { success: true };
}
