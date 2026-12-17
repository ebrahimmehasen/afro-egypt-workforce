"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma, type TransactionClient } from "@/lib/prisma";
import { recordChangeAs } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { nextId } from "@/lib/id";
import { ActionState } from "@/hooks/use-action-feedback";
import { canDecideBonuses, canFileBonuses } from "@/lib/permissions";
import { canViewEmployee } from "@/lib/scope";
import { scheduleAttendanceEffects } from "@/lib/attendance-effects";
import { monthKey } from "@/lib/bonus-requests";

/**
 * Bonuses («المكافآت»): the system admin's is in force at once; HR's waits for the system admin, whatever else the account
 * is allowed ("direct edit" included), and nothing reaches pay before that approval or after a rejection.
 */

const bonusSchema = z.object({
  employeeId: z.string().min(1),
  amount: z.coerce.number().int().positive().max(1_000_000),
  year: z.coerce.number().int().min(2020).max(2100),
  month: z.coerce.number().int().min(1).max(12),
  reason: z.string().trim().min(3).max(2000),
});

class AlreadyDecided extends Error {}

/** A bonus for an approved or closed pay month would never be paid. */
async function monthIsLocked(year: number, month: number): Promise<boolean> {
  const period = await prisma.payrollPeriod.findUnique({ where: { year_month: { year, month } } });
  return period?.status === "approved" || period?.status === "closed";
}

/** The employee, if still working here. */
const workingEmployee = (employeeId: string) =>
  prisma.employee.findFirst({ where: { id: employeeId, deletedAt: null, status: { not: "terminated" } } });

/** The row payroll reads: one one-off bonus for that month. */
function postBonus(tx: TransactionClient, id: string, b: { employeeId: string; amount: number; year: number; month: number; reason: string }) {
  return tx.allowance.create({
    data: { id, employeeId: b.employeeId, type: "bonus", amount: b.amount, monthly: false, effectiveYear: b.year, effectiveMonth: b.month, notes: b.reason },
  });
}

function refresh(paid: boolean) {
  revalidatePath("/bonuses");
  if (!paid) return;
  revalidatePath("/dashboard");
  // bring any calculated (not yet approved) payroll in line with the new bonus
  scheduleAttendanceEffects({ payrollChanged: true });
}

export async function createBonus(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const user = await getSession();
  if (!user || !canFileBonuses(user)) return { error: t.validation.notAllowed };
  const parsed = bonusSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: t.validation.invalidData, fields: parsed.error.issues.map((i) => String(i.path[0])) };
  const bonus = parsed.data;
  if (!(await canViewEmployee(user, bonus.employeeId))) return { error: t.validation.notAllowed };
  const employee = await workingEmployee(bonus.employeeId);
  if (!employee) return { error: t.validation.employeeNotFound, fields: ["employeeId"] };
  if (await monthIsLocked(bonus.year, bonus.month)) return { error: t.bonuses.errLockedMonth, fields: ["month"] };

  const approved = canDecideBonuses(user);
  const allowanceId = approved ? nextId("ALW") : null;
  await recordChangeAs(
    user.name,
    {
      module: t.nav.bonuses,
      action: approved ? t.auditActions.addBonus : t.auditActions.requestBonus,
      newValue: `${employee.name} — ${bonus.amount} EGP — ${monthKey(bonus.year, bonus.month)}`,
      reason: bonus.reason,
    },
    async (tx) => {
      await tx.bonusRequest.create({
        data: {
          ...bonus,
          requestedById: user.id,
          requestedBy: user.name,
          ...(approved ? { status: "approved" as const, decidedBy: user.name, decidedAt: new Date(), allowanceId } : {}),
        },
      });
      if (allowanceId) await postBonus(tx, allowanceId, bonus);
    },
  );
  refresh(approved);
  return { success: true, message: approved ? t.bonuses.added : t.bonuses.submitted };
}

/** The system admin's decision on a waiting bonus. Taken once: two decisions at the same time never post two bonuses. */
export async function decideBonus(id: string, decision: "approved" | "rejected", note?: string): Promise<ActionState> {
  const t = await getT();
  const user = await getSession();
  if (!user || !canDecideBonuses(user)) return { error: t.validation.notAllowed };
  if (decision !== "approved" && decision !== "rejected") return { error: t.validation.invalidData };
  const request = await prisma.bonusRequest.findUnique({ where: { id } });
  if (!request) return { error: t.validation.requestNotFound };
  if (request.status !== "pending") return { error: t.bonuses.errNotPending };

  // things may have moved since it was asked for
  const approved = decision === "approved";
  if (approved) {
    if (!(await workingEmployee(request.employeeId))) return { error: t.validation.employeeNotFound };
    if (await monthIsLocked(request.year, request.month)) return { error: t.bonuses.errLockedMonth };
  }

  const employee = await prisma.employee.findUnique({ where: { id: request.employeeId } });
  const decisionNote = note?.trim().slice(0, 2000) || null;
  const allowanceId = approved ? nextId("ALW") : null;
  try {
    await recordChangeAs(
      user.name,
      {
        module: t.nav.bonuses,
        action: approved ? t.auditActions.approveBonus : t.auditActions.rejectBonus,
        oldValue: `${t.bonuses.requestedBy}: ${request.requestedBy}`,
        newValue: `${employee?.name ?? request.employeeId} — ${request.amount} EGP — ${monthKey(request.year, request.month)}`,
        reason: decisionNote ?? undefined,
      },
      async (tx) => {
        const { count } = await tx.bonusRequest.updateMany({
          where: { id, status: "pending" },
          data: { status: decision, decidedBy: user.name, decidedAt: new Date(), decisionNote, allowanceId },
        });
        if (count === 0) throw new AlreadyDecided();
        if (allowanceId) await postBonus(tx, allowanceId, request);
      },
    );
  } catch (e) {
    if (e instanceof AlreadyDecided) return { error: t.bonuses.errNotPending };
    console.error("[bonus-requests] decision failed:", e instanceof Error ? e.message : e);
    return { error: t.validation.saveFailed };
  }
  refresh(approved);
  return { success: true, message: approved ? t.bonuses.approvedMessage : t.bonuses.rejectedMessage };
}
