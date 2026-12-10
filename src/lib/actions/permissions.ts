"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { recordChange } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { canManagePermissions, isStaffRole, PERMISSION_KEYS } from "@/lib/permissions";
import { HEAD_BASIC_FIELD_KEYS } from "@/lib/department-head/config";
import type { HeadAccessSettings } from "@/lib/types";
import { ActionState } from "@/hooks/use-action-feedback";
import { getT } from "@/lib/i18n";

async function guard() {
  const user = await getSession();
  if (!user || !canManagePermissions(user.role)) return null;
  return user;
}

const schema = z.object({
  id: z.string().min(1),
  active: z.coerce.boolean(),
  directEdit: z.boolean().default(false),
  permissions: z.array(z.enum(PERMISSION_KEYS as [string, ...string[]])).default([]),
  departmentIds: z.array(z.string()).default([]),
  headCanRaiseCaseProof: z.boolean().default(true),
  headCanViewEmployees: z.boolean().default(true),
  headCanViewPay: z.boolean().default(false),
  headCanViewAttendance: z.boolean().default(true),
  headEmployeeDataLevel: z.enum(["full", "basic"]).default("full"),
  headBasicFields: z.array(z.enum(HEAD_BASIC_FIELD_KEYS as unknown as [string, ...string[]])).default([]),
  hrCanViewCaseProofs: z.boolean().default(true),
  caseProofGrant: z.boolean().default(false),
});

/**
 * formData carries one checkbox per PERMISSION_KEYS entry (perm_<key>) and one
 * per department (dept_<id>) + active + id. An empty departmentIds selection
 * means company-wide scope (matches the old hr default).
 */
export async function updateUserPermissions(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const actor = await guard();
  if (!actor) return { error: t.validation.invalidData };

  const id = String(formData.get("id") ?? "");
  const active = formData.get("active") === "on" || formData.get("active") === "true";
  const directEdit = formData.get("directEdit") != null;
  const permissions = PERMISSION_KEYS.filter((k) => formData.get(`perm_${k}`) != null);
  const allDepartments = await prisma.department.findMany({ where: { deletedAt: null }, select: { id: true } });
  const departmentIds = allDepartments.map((d) => d.id).filter((depId) => formData.get(`dept_${depId}`) != null);
  const headCanRaiseCaseProof = formData.get("headCanRaiseCaseProof") != null;
  const headCanViewEmployees = formData.get("headCanViewEmployees") != null;
  const headCanViewPay = formData.get("headCanViewPay") != null;
  const headCanViewAttendance = formData.get("headCanViewAttendance") != null;
  const headEmployeeDataLevel = formData.get("headEmployeeDataLevel") === "basic" ? "basic" : "full";
  const headBasicFields = HEAD_BASIC_FIELD_KEYS.filter((k) => formData.get(`headBasicField_${k}`) != null);
  const hrCanViewCaseProofs = formData.get("hrCanViewCaseProofs") != null;
  const caseProofGrant = formData.get("caseProofGrant") != null;

  const parsed = schema.safeParse({
    id, active, directEdit, permissions, departmentIds,
    headCanRaiseCaseProof, headCanViewEmployees, headCanViewPay, headCanViewAttendance, headEmployeeDataLevel, headBasicFields, hrCanViewCaseProofs, caseProofGrant,
  });
  if (!parsed.success) return { error: t.validation.invalidData };

  const target = await prisma.user.findUnique({ where: { id: parsed.data.id } });
  if (!target || !isStaffRole(target.role)) {
    return { error: t.validation.notFound };
  }

  const scopeLabel = (ids: string[]) => (ids.length === 0 ? t.common.allDepartments : ids.join(", "));
  const oldHeadAccess = (target.headAccess as HeadAccessSettings | null) ?? {};
  const headAccess: HeadAccessSettings = {
    canRaiseCaseProof: parsed.data.headCanRaiseCaseProof,
    canViewEmployees: parsed.data.headCanViewEmployees,
    canViewPay: parsed.data.headCanViewPay,
    canViewAttendance: parsed.data.headCanViewAttendance,
    employeeDataLevel: parsed.data.headEmployeeDataLevel,
    basicFields: parsed.data.headBasicFields,
    hrViewCaseProofs: parsed.data.hrCanViewCaseProofs,
    // a department head has his own switch (canRaiseCaseProof); the grant is for everyone else
    caseProofGrant: target.role !== "supervisor" && parsed.data.caseProofGrant,
  };
  const headAccessSummary = (h: HeadAccessSettings) =>
    target.role === "supervisor"
      ? `${h.canRaiseCaseProof ?? true ? "+" : "-"}case-proof ${h.canViewEmployees ?? true ? "+" : "-"}employees ${h.canViewPay ?? false ? "+" : "-"}pay ${h.canViewAttendance ?? true ? "+" : "-"}attendance ${h.employeeDataLevel ?? "full"}(${(h.basicFields ?? []).join(",")})`
      : target.role === "hr"
        ? `${h.hrViewCaseProofs ?? true ? "+" : "-"}case-proof-view ${h.caseProofGrant ? "+" : "-"}case-proof`
        : `${h.caseProofGrant ? "+" : "-"}case-proof`;

  await recordChange(
    {
      module: t.nav.permissions,
      action: t.users.auditUpdate,
      oldValue: `${target.name} — ${(target.permissions as string[] | null)?.join(", ") || "-"} — ${scopeLabel((target.departmentIds as string[] | null) ?? [])} — ${target.active ? t.users.active : t.users.inactive}${target.directEdit ? ` — ${t.permissions.directEditShort}` : ""} — ${headAccessSummary(oldHeadAccess)}`,
      newValue: `${target.name} — ${parsed.data.permissions.join(", ") || "-"} — ${scopeLabel(parsed.data.departmentIds)} — ${parsed.data.active ? t.users.active : t.users.inactive}${parsed.data.directEdit ? ` — ${t.permissions.directEditShort}` : ""} — ${headAccessSummary(headAccess)}`,
    },
    (tx) =>
      tx.user.update({
        where: { id: parsed.data.id },
        data: { permissions: parsed.data.permissions, departmentIds: parsed.data.departmentIds, directEdit: parsed.data.directEdit, active: parsed.data.active, headAccess },
      }),
  );

  revalidatePath("/users", "layout");
  return { success: true, message: t.permissions.saved };
}

/**
 * An employee account has no page permissions to edit; the one thing the admin can grant it is «إثبات الحالة», for the
 * departments picked here. Nothing else on the account changes.
 */
export async function updateCaseProofGrant(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const actor = await guard();
  if (!actor) return { error: t.validation.invalidData };

  const target = await prisma.user.findUnique({ where: { id: String(formData.get("id") ?? "") } });
  if (!target || target.role !== "employee") return { error: t.validation.notFound };

  const granted = formData.get("caseProofGrant") != null;
  const allDepartments = await prisma.department.findMany({ where: { deletedAt: null }, select: { id: true } });
  const departmentIds = allDepartments.map((d) => d.id).filter((id) => formData.get(`dept_${id}`) != null);
  if (granted && departmentIds.length === 0) return { error: t.permissions.caseProofNeedsDepartment };

  const old = (target.headAccess as HeadAccessSettings | null) ?? {};
  await recordChange(
    {
      module: t.nav.permissions,
      action: t.users.auditUpdate,
      oldValue: `${target.name} — ${old.caseProofGrant ? "+" : "-"}case-proof — ${((target.departmentIds as string[] | null) ?? []).join(", ") || "-"}`,
      newValue: `${target.name} — ${granted ? "+" : "-"}case-proof — ${departmentIds.join(", ") || "-"}`,
    },
    (tx) => tx.user.update({ where: { id: target.id }, data: { departmentIds, headAccess: { ...old, caseProofGrant: granted } } }),
  );

  revalidatePath("/users", "layout");
  return { success: true, message: t.permissions.saved };
}
