"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { recordChangeAs } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { canViewEmployee } from "@/lib/scope";
import { gate } from "@/lib/change-requests";
import { nextId } from "@/lib/id";
import { ActionState } from "@/hooks/use-action-feedback";
import { getT } from "@/lib/i18n";
import { allowanceTypeLabel } from "@/lib/i18n/labels";
import { scheduleAttendanceEffects } from "@/lib/attendance-effects";
import type { AllowanceType } from "@/lib/types";

// recurring allowances only: a bonus goes through the system admin's approval (bonus-requests.ts)
const allowanceSchema = z.object({
  employeeId: z.string().min(1),
  type: z.enum(["transport", "meal", "fixed", "incentive"]),
  amount: z.coerce.number().positive(),
  notes: z.string().optional(),
});

/** A change request filed before bonuses got their own approval can still carry a bonus and its month. */
type AllowancePayload = Omit<z.infer<typeof allowanceSchema>, "type"> & {
  id: string;
  type: AllowanceType;
  effectiveYear?: number;
  effectiveMonth?: number;
};

export async function createAllowance(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const parsed = allowanceSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: t.validation.invalidData };
  const actor = await getSession();
  // only for an employee the account can see (a department supervisor: their department)
  if (!actor || !(await canViewEmployee(actor, parsed.data.employeeId))) return { error: t.validation.notAllowed };
  const payload: AllowancePayload = { id: nextId("ALW"), ...parsed.data };

  return gate(
    {
      actionKey: "allowances.create",
      module: t.nav.deductions,
      actionLabel: t.auditActions.addAllowance,
      summary: `${allowanceTypeLabel(payload.type, t)} — ${payload.amount} EGP`,
    },
    payload,
    () => applyCreateAllowance(payload, actor?.name ?? t.auditActions.system),
  );
}

export async function applyCreateAllowance(payload: AllowancePayload, actorName: string): Promise<ActionState> {
  const t = await getT();
  const { type, effectiveYear, effectiveMonth } = payload;
  const oneOff = type === "bonus";

  await recordChangeAs(
    actorName,
    {
      module: t.nav.deductions,
      action: t.auditActions.addAllowance,
      newValue: `${allowanceTypeLabel(type, t)} — ${payload.amount} EGP`,
    },
    (tx) =>
      tx.allowance.create({
        data: {
          id: payload.id,
          employeeId: payload.employeeId,
          type,
          amount: Math.round(payload.amount),
          notes: payload.notes,
          monthly: !oneOff,
          effectiveYear: oneOff ? effectiveYear ?? null : null,
          effectiveMonth: oneOff ? effectiveMonth ?? null : null,
        },
      }),
  );
  revalidatePath("/deductions");
  revalidatePath("/dashboard");
  return { success: true, message: t.deductions.submittedAllowance };
}

export async function deleteAllowance(id: string): Promise<ActionState> {
  const t = await getT();
  const existing = await prisma.allowance.findUnique({ where: { id } });
  if (!existing) return { error: t.validation.notFound };
  const actor = await getSession();
  if (!actor || !(await canViewEmployee(actor, existing.employeeId))) return { error: t.validation.notAllowed };

  return gate(
    {
      actionKey: "allowances.delete",
      module: t.nav.deductions,
      actionLabel: t.auditActions.deleteAllowance,
      summary: `${allowanceTypeLabel(existing.type, t)} — ${existing.amount} EGP`,
      targetId: id,
    },
    { id },
    () => applyDeleteAllowance({ id }, actor?.name ?? t.auditActions.system),
  );
}

export async function applyDeleteAllowance(payload: { id: string }, actorName: string): Promise<ActionState> {
  const t = await getT();
  const existing = await prisma.allowance.findUnique({ where: { id: payload.id } });
  if (!existing) return { error: t.validation.notFound };
  // a bonus already paid with a closed month stays on file as it was paid
  if (existing.type === "bonus" && existing.effectiveYear && existing.effectiveMonth) {
    const period = await prisma.payrollPeriod.findUnique({ where: { year_month: { year: existing.effectiveYear, month: existing.effectiveMonth } } });
    if (period?.status === "closed") return { error: t.bonuses.errDeleteClosed };
  }
  await recordChangeAs(
    actorName,
    { module: t.nav.deductions, action: t.auditActions.deleteAllowance, oldValue: `${allowanceTypeLabel(existing.type, t)} — ${existing.amount} EGP` },
    (tx) => tx.allowance.delete({ where: { id: payload.id } }),
  );
  revalidatePath("/deductions");
  if (existing.type === "bonus") {
    revalidatePath("/bonuses");
    // it leaves any calculated (not yet approved) payroll too
    scheduleAttendanceEffects({ payrollChanged: true });
  }
  return { success: true };
}
