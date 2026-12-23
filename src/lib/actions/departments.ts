"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { recordChangeAs } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { gate } from "@/lib/change-requests";
import { isCompanyWideScope } from "@/lib/scope";
import { ActionState } from "@/hooks/use-action-feedback";
import { nextId } from "@/lib/id";
import { getT } from "@/lib/i18n";

// the manager's seat may stay vacant (شاغر, owner 23 Dec 2026); the supervisors sit under it
const departmentSchema = z.object({
  name: z.string().min(2),
  managerId: z.string().optional().transform((v) => (v ? v : null)),
});

/** The supervisors ticked on the form: current employees only, each once. */
async function supervisorsFrom(formData: FormData): Promise<string[]> {
  const ids = [...new Set(formData.getAll("supervisorIds").map(String).filter(Boolean))];
  if (ids.length === 0) return [];
  const found = await prisma.employee.findMany({ where: { id: { in: ids }, deletedAt: null, status: { not: "terminated" } }, select: { id: true } });
  return found.map((e) => e.id);
}

const names = async (ids: string[]) =>
  ids.length ? (await prisma.employee.findMany({ where: { id: { in: ids } }, select: { name: true } })).map((e) => e.name).join("، ") : "-";

/** The head must be a real, current employee — the form offers a list, this enforces it server-side. */
function activeEmployee(id: string) {
  return prisma.employee.findFirst({
    where: { id, deletedAt: null, status: { not: "terminated" } },
    select: { id: true, name: true },
  });
}

/** supervisorIds missing (a request filed before supervisors existed) keeps the department's current ones. */
type DepartmentPayload = { id: string; name: string; managerId: string | null; supervisorIds?: string[] };

export async function createDepartment(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const parsed = departmentSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: t.validation.invalidData };
  if (parsed.data.managerId && !(await activeEmployee(parsed.data.managerId))) return { error: t.validation.managerRequired };
  const actor = await getSession();
  // a department-scoped manager can look, never change: departments are managed company-wide only (server-side, not just UI)
  if (!actor || !isCompanyWideScope(actor)) return { error: t.validation.notAllowed };
  const payload = { id: nextId("DEP"), ...parsed.data, supervisorIds: await supervisorsFrom(formData) };

  return gate(
    { actionKey: "departments.create", module: t.nav.departments, actionLabel: t.auditActions.addDepartment, summary: payload.name },
    payload,
    () => applyCreateDepartment(payload, actor?.name ?? t.auditActions.system),
  );
}

export async function applyCreateDepartment(payload: DepartmentPayload, actorName: string): Promise<ActionState> {
  const t = await getT();
  const manager = payload.managerId ? await activeEmployee(payload.managerId) : null;
  if (payload.managerId && !manager) return { error: t.validation.managerRequired };
  const supervisorIds = payload.supervisorIds ?? [];
  await recordChangeAs(
    actorName,
    { module: t.nav.departments, action: t.auditActions.addDepartment, newValue: `${payload.name} — ${manager?.name ?? t.org.vacant} — ${t.org.supervisors}: ${await names(supervisorIds)}` },
    (tx) =>
      tx.department.create({
        data: { id: payload.id, name: payload.name, managerId: payload.managerId, supervisors: { create: supervisorIds.map((employeeId) => ({ employeeId })) } },
      }),
  );
  revalidatePath("/departments");
  return { success: true, message: t.departments.saved };
}

export async function updateDepartment(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const id = String(formData.get("id") ?? "");
  const parsed = departmentSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: t.validation.invalidData };
  const manager = parsed.data.managerId ? await activeEmployee(parsed.data.managerId) : null;
  if (parsed.data.managerId && !manager) return { error: t.validation.managerRequired };
  const before = await prisma.department.findFirst({
    where: { id, deletedAt: null },
    include: { manager: { select: { name: true } } },
  });
  if (!before) return { error: t.validation.departmentNotFound };
  const actor = await getSession();
  // a department-scoped manager can look, never change: departments are managed company-wide only (server-side, not just UI)
  if (!actor || !isCompanyWideScope(actor)) return { error: t.validation.notAllowed };
  const payload = { id, ...parsed.data, supervisorIds: await supervisorsFrom(formData) };

  return gate(
    {
      actionKey: "departments.update",
      module: t.nav.departments,
      actionLabel: t.auditActions.editDepartment,
      summary: `${before.name} — ${before.manager?.name ?? "-"} → ${payload.name} — ${manager?.name ?? t.org.vacant}`,
      targetId: id,
    },
    payload,
    () => applyUpdateDepartment(payload, actor?.name ?? t.auditActions.system),
  );
}

export async function applyUpdateDepartment(payload: DepartmentPayload, actorName: string): Promise<ActionState> {
  const t = await getT();
  const before = await prisma.department.findFirst({
    where: { id: payload.id, deletedAt: null },
    include: { manager: { select: { name: true } } },
  });
  if (!before) return { error: t.validation.departmentNotFound };
  const manager = payload.managerId ? await activeEmployee(payload.managerId) : null;
  if (payload.managerId && !manager) return { error: t.validation.managerRequired };
  const oldSupervisors = (await prisma.departmentSupervisor.findMany({ where: { departmentId: payload.id }, select: { employeeId: true } })).map((s) => s.employeeId);
  const supervisorIds = payload.supervisorIds ?? oldSupervisors;

  await recordChangeAs(
    actorName,
    {
      module: t.nav.departments,
      action: t.auditActions.editDepartment,
      oldValue: `${before.name} — ${before.manager?.name ?? t.org.vacant} — ${t.org.supervisors}: ${await names(oldSupervisors)}`,
      newValue: `${payload.name} — ${manager?.name ?? t.org.vacant} — ${t.org.supervisors}: ${await names(supervisorIds)}`,
    },
    async (tx) => {
      await tx.departmentSupervisor.deleteMany({ where: { departmentId: payload.id, employeeId: { notIn: supervisorIds } } });
      for (const employeeId of supervisorIds) {
        await tx.departmentSupervisor.upsert({ where: { departmentId_employeeId: { departmentId: payload.id, employeeId } }, create: { departmentId: payload.id, employeeId }, update: {} });
      }
      return tx.department.update({ where: { id: payload.id }, data: { name: payload.name, managerId: payload.managerId } });
    },
  );
  revalidatePath("/departments");
  return { success: true, message: t.departments.savedEdits };
}

/** Soft delete — blocked while any active employee is still in the department. */
export async function deleteDepartment(id: string): Promise<ActionState> {
  const t = await getT();
  const inUse = await prisma.employee.count({ where: { departmentId: id, deletedAt: null } });
  if (inUse > 0) return { error: t.validation.departmentInUse };
  const dept = await prisma.department.findFirst({ where: { id, deletedAt: null } });
  if (!dept) return { error: t.validation.departmentNotFound };
  const actor = await getSession();
  // a department-scoped manager can look, never change: departments are managed company-wide only (server-side, not just UI)
  if (!actor || !isCompanyWideScope(actor)) return { error: t.validation.notAllowed };

  return gate(
    {
      actionKey: "departments.delete",
      module: t.nav.departments,
      actionLabel: t.auditActions.deleteDepartment,
      summary: `${dept.name} (${dept.id})`,
      targetId: id,
    },
    { id },
    () => applyDeleteDepartment({ id }, actor?.name ?? t.auditActions.system),
  );
}

export async function applyDeleteDepartment(payload: { id: string }, actorName: string): Promise<ActionState> {
  const t = await getT();
  const inUse = await prisma.employee.count({ where: { departmentId: payload.id, deletedAt: null } });
  if (inUse > 0) return { error: t.validation.departmentInUse };
  const dept = await prisma.department.findFirst({ where: { id: payload.id, deletedAt: null } });
  if (!dept) return { error: t.validation.departmentNotFound };
  await recordChangeAs(
    actorName,
    { module: t.nav.departments, action: t.auditActions.deleteDepartment, oldValue: `${dept.name} (${dept.id})` },
    (tx) => tx.department.update({ where: { id: payload.id }, data: { deletedAt: new Date() } }),
  );
  revalidatePath("/departments");
  return { success: true };
}
