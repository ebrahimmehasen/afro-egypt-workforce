"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { recordChangeAs } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { gate } from "@/lib/change-requests";
import { nextId } from "@/lib/id";
import { ActionState } from "@/hooks/use-action-feedback";
import { getT } from "@/lib/i18n";
import { deductionTypeLabel } from "@/lib/i18n/labels";
import { hasPermission } from "@/lib/permissions";
import { retiredTypeRefused } from "@/lib/deduction-types";
import { canViewEmployee } from "@/lib/scope";
import { dayStr } from "@/lib/serialize";
import { scheduleAttendanceEffects } from "@/lib/attendance-effects";

const deductionSchema = z.object({
  employeeId: z.string().min(1),
  type: z.enum(["late", "absence", "early_leave", "permission", "unauthorized_exit", "penalty", "advance", "admin_deduction", "other", "permission_overrun"]),
  amount: z.coerce.number().positive(),
  date: z.string().min(1),
  reason: z.string().min(3),
  notes: z.string().optional(),
});

type DeductionPayload = z.infer<typeof deductionSchema> & { id: string };

/** Why a retired type is refused: an advance has its own door, the request. */
const retiredMessage = (t: Awaited<ReturnType<typeof getT>>, type: string) =>
  type === "advance" ? t.validation.advanceByRequest : t.validation.deductionTypeRetired;

/** A deduction posted by an approved advance request carries the approved amount: only the system admin changes it. */
async function lockedAdvance(existing: { id: string; type: string }, role: string): Promise<boolean> {
  if (role === "admin" || existing.type !== "advance") return false;
  return Boolean(await prisma.advanceRequest.findUnique({ where: { deductionId: existing.id }, select: { id: true } }));
}

export async function createDeduction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const parsed = deductionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: t.validation.invalidData };
  if (retiredTypeRefused(parsed.data.type)) return { error: retiredMessage(t, parsed.data.type) };
  const actor = await getSession();
  // only for an employee the account can see (a department supervisor: their department)
  if (!actor || !(await canViewEmployee(actor, parsed.data.employeeId))) return { error: t.validation.notAllowed };
  const payload: DeductionPayload = { id: nextId("DED"), ...parsed.data };

  // gate(): a non-admin needs "deductions"; the admin's or HR's goes through, anyone else's waits for them
  return gate(
    {
      actionKey: "deductions.create",
      module: t.nav.deductions,
      actionLabel: t.auditActions.addDeduction,
      summary: `${deductionTypeLabel(payload.type, t)} — ${payload.amount} EGP`,
    },
    payload,
    () => applyCreateDeduction(payload, actor?.name ?? t.auditActions.system),
  );
}

export async function applyCreateDeduction(payload: DeductionPayload, actorName: string): Promise<ActionState> {
  const t = await getT();
  // also here: an older request still waiting in the queue can no longer be approved onto a retired type
  if (retiredTypeRefused(payload.type)) return { error: retiredMessage(t, payload.type) };
  try {
    await recordChangeAs(
      actorName,
      {
        module: t.nav.deductions,
        action: t.auditActions.addDeduction,
        newValue: `${deductionTypeLabel(payload.type, t)} — ${payload.amount} EGP`,
        reason: payload.reason,
      },
      (tx) =>
        tx.deduction.create({
          data: {
            id: payload.id,
            employeeId: payload.employeeId,
            type: payload.type,
            amount: Math.round(payload.amount),
            date: new Date(`${payload.date}T00:00:00.000Z`),
            reason: payload.reason,
            notes: payload.notes,
          },
        }),
    );
  } catch (e) {
    // A transient DB hiccup (e.g. a busy connection pool) must never leave the dialog stuck on
    // "جارِ الحفظ..." — always resolve to a normal state the client can show and recover from.
    console.error("[deductions] create failed:", e instanceof Error ? e.message : e);
    return { error: t.validation.saveFailed };
  }

  revalidatePath("/deductions");
  revalidatePath("/dashboard");
  // a deduction changed: bring any calculated (not yet approved) payroll in line with it
  scheduleAttendanceEffects({ payrollChanged: true });
  return { success: true, message: t.deductions.submittedDeduction };
}

export async function deleteDeduction(id: string): Promise<ActionState> {
  const t = await getT();
  const existing = await prisma.deduction.findUnique({ where: { id } });
  if (!existing) return { error: t.validation.notFound };
  const actor = await getSession();
  // only for an employee the account can see (a department supervisor: their department)
  if (!actor || !(await canViewEmployee(actor, existing.employeeId))) return { error: t.validation.notAllowed };
  // a supervisor never deletes a deduction or penalty, not even by filing a request for approval
  if (actor.role === "supervisor") return { error: t.validation.deleteNotSupervisor };
  if (await lockedAdvance(existing, actor.role)) return { error: t.validation.advanceLocked };

  return gate(
    {
      actionKey: "deductions.delete",
      module: t.nav.deductions,
      actionLabel: t.auditActions.deleteDeduction,
      summary: `${deductionTypeLabel(existing.type, t)} — ${existing.amount} EGP`,
      targetId: id,
    },
    { id },
    () => applyDeleteDeduction({ id }, actor?.name ?? t.auditActions.system),
  );
}

export async function applyDeleteDeduction(payload: { id: string }, actorName: string): Promise<ActionState> {
  const t = await getT();
  const existing = await prisma.deduction.findUnique({ where: { id: payload.id } });
  if (!existing) return { error: t.validation.notFound };
  try {
    await recordChangeAs(
      actorName,
      {
        module: t.nav.deductions,
        action: t.auditActions.deleteDeduction,
        oldValue: `${deductionTypeLabel(existing.type, t)} — ${existing.amount} EGP`,
      },
      // A system deduction is set aside rather than deleted, so the system doesn't post that day again.
      (tx) =>
        existing.systemKey
          ? tx.deduction.update({ where: { id: payload.id }, data: { voidedAt: new Date(), voidedBy: actorName } })
          : tx.deduction.delete({ where: { id: payload.id } }),
    );
  } catch (e) {
    console.error("[deductions] delete failed:", e instanceof Error ? e.message : e);
    return { error: t.validation.saveFailed };
  }
  revalidatePath("/deductions");
  revalidatePath("/dashboard");
  // a deduction changed: bring any calculated (not yet approved) payroll in line with it
  scheduleAttendanceEffects({ payrollChanged: true });
  return { success: true };
}

const updateSchema = deductionSchema.omit({ employeeId: true }).extend({ id: z.string().min(1) });
type UpdateDeductionPayload = z.infer<typeof updateSchema>;

/** Edit any detail of a deduction, including one the system posted. Once a system deduction has been
 * edited, the system leaves it exactly as it was set. */
export async function updateDeduction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const user = await getSession();
  if (!user || !hasPermission(user, "deductions")) return { error: t.validation.notAllowed };
  const parsed = updateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: t.validation.invalidData };
  const existing = await prisma.deduction.findUnique({ where: { id: parsed.data.id } });
  if (!existing) return { error: t.validation.notFound };
  if (!(await canViewEmployee(user, existing.employeeId))) return { error: t.validation.notAllowed };
  // a record may keep the retired type it already has (edit its amount or reason), never be moved onto one
  if (retiredTypeRefused(parsed.data.type, existing.type)) return { error: retiredMessage(t, parsed.data.type) };
  if (await lockedAdvance(existing, user.role)) return { error: t.validation.advanceLocked };

  return gate(
    {
      actionKey: "deductions.update",
      module: t.nav.deductions,
      actionLabel: t.auditActions.editDeduction,
      summary: `${deductionTypeLabel(existing.type, t)} ${existing.amount} → ${deductionTypeLabel(parsed.data.type, t)} ${parsed.data.amount} EGP`,
      targetId: existing.id,
    },
    parsed.data,
    () => applyUpdateDeduction(parsed.data, user.name),
  );
}

export async function applyUpdateDeduction(payload: UpdateDeductionPayload, actorName: string): Promise<ActionState> {
  const t = await getT();
  const existing = await prisma.deduction.findUnique({ where: { id: payload.id } });
  if (!existing) return { error: t.validation.notFound };
  if (retiredTypeRefused(payload.type, existing.type)) return { error: retiredMessage(t, payload.type) };
  try {
    await recordChangeAs(
      actorName,
      {
        module: t.nav.deductions,
        action: t.auditActions.editDeduction,
        oldValue: `${deductionTypeLabel(existing.type, t)} — ${existing.amount} EGP — ${dayStr(existing.date)}`,
        newValue: `${deductionTypeLabel(payload.type, t)} — ${Math.round(payload.amount)} EGP — ${payload.date}`,
        reason: payload.reason,
      },
      (tx) =>
        tx.deduction.update({
          where: { id: payload.id },
          data: {
            type: payload.type,
            amount: Math.round(payload.amount),
            date: new Date(`${payload.date}T00:00:00.000Z`),
            reason: payload.reason,
            notes: payload.notes || null,
            ...(existing.autoGenerated ? { editedBy: actorName, editedAt: new Date() } : {}),
          },
        }),
    );
  } catch (e) {
    console.error("[deductions] update failed:", e instanceof Error ? e.message : e);
    return { error: t.validation.saveFailed };
  }
  revalidatePath("/deductions");
  revalidatePath("/dashboard");
  // a deduction changed: bring any calculated (not yet approved) payroll in line with it
  scheduleAttendanceEffects({ payrollChanged: true });
  return { success: true, message: t.deductions.updatedDeduction };
}
