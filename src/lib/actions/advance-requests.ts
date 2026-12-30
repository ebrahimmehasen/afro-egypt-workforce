"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { recordChangeAs } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { getLocale, getT } from "@/lib/i18n";
import { format, monthYearLabel } from "@/lib/i18n/format";
import { nextId } from "@/lib/id";
import { ActionState } from "@/hooks/use-action-feedback";
import { canApprove, hasPermission, isSelfService } from "@/lib/permissions";
import { canViewEmployee } from "@/lib/scope";
import { loadPayContext } from "@/lib/pay-context";
import { scheduleAttendanceEffects } from "@/lib/attendance-effects";
import { deductionDayIn, isMonthLocked, parsePayMonth, payMonthKey } from "@/lib/advance-requests";
import { payPeriodOf } from "@/lib/pay-rules";
import { dayStr } from "@/lib/serialize";
import { today } from "@/lib/today";

/**
 * Advances («السلف») are requests: anyone may ask — an employee for himself, a supervisor or HR holding "requests" for a
 * worker they can see — and nothing touches pay until the admin or HR (holding "deductions") approves it. The approver
 * may change the amount; the one `advance` deduction posted carries the approved amount only.
 */

const amountField = z.coerce.number().int().positive().max(1_000_000);

const payMonthField = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);

const requestSchema = z.object({
  employeeId: z.string().min(1),
  amount: amountField,
  reason: z.string().trim().min(3).max(2000),
});

const decisionSchema = z.object({
  id: z.string().min(1),
  amount: amountField,
  payMonth: payMonthField,
  note: z.string().trim().max(2000).optional(),
});

const moveSchema = z.object({ id: z.string().min(1), payMonth: payMonthField });

class AlreadyDecided extends Error {}

/** The label written to the audit log and shown in messages: "ديسمبر 2026". */
const monthLabel = (key: string, locale: "ar" | "en" = "ar") => {
  const { year, month } = parsePayMonth(key);
  return monthYearLabel(year, month, locale);
};

export async function createAdvanceRequest(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const user = await getSession();
  if (!user) return { error: t.validation.notAllowed };
  const parsed = requestSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: t.validation.invalidData, fields: parsed.error.issues.map((i) => String(i.path[0])) };
  const { employeeId, amount, reason } = parsed.data;

  // for himself: any account linked to that employee. For someone else: "requests" and the worker in the account's scope.
  const own = user.employeeId === employeeId;
  if (!own && (isSelfService(user) || !hasPermission(user, "requests"))) return { error: t.validation.notAllowed };
  if (!own && !(await canViewEmployee(user, employeeId))) return { error: t.validation.notAllowed };
  const employee = await prisma.employee.findFirst({ where: { id: employeeId, deletedAt: null } });
  if (!employee || employee.status === "terminated") return { error: t.validation.employeeNotFound };

  await recordChangeAs(
    user.name,
    { module: t.nav.requests, action: t.auditActions.addAdvanceRequest, newValue: `${employee.name} — ${amount} EGP`, reason },
    (tx) => tx.advanceRequest.create({ data: { employeeId, requestedAmount: amount, reason, requestedById: user.id, requestedBy: user.name } }),
  );
  revalidatePath("/requests");
  return { success: true, message: t.advanceRequests.submitted };
}

export async function approveAdvanceRequest(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const user = await getSession();
  if (!user || !canApprove(user, "deductions")) return { error: t.validation.notAllowed };
  const parsed = decisionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: t.validation.invalidData, fields: parsed.error.issues.map((i) => String(i.path[0])) };
  const { id, amount, payMonth, note } = parsed.data;

  const request = await prisma.advanceRequest.findUnique({ where: { id } });
  if (!request) return { error: t.validation.requestNotFound };
  if (request.status !== "pending") return { error: t.advanceRequests.errNotPending };
  if (!(await canViewEmployee(user, request.employeeId))) return { error: t.validation.notAllowed };
  // nobody but the system admin decides an advance of their own
  if (user.role !== "admin" && user.employeeId === request.employeeId) return { error: t.advanceRequests.errOwn };

  // put in an approved or closed pay month it would never be deducted
  const [ctx, periods] = await Promise.all([loadPayContext(), prisma.payrollPeriod.findMany()]);
  if (isMonthLocked(periods, payMonth)) return { error: t.leaves.errLockedPeriod, fields: ["payMonth"] };
  const deductionDate = deductionDayIn(payMonth, today(), ctx.payPeriodStartDay);

  const deductionId = nextId("DED");
  const day = new Date(`${deductionDate}T00:00:00.000Z`);
  try {
    await recordChangeAs(
      user.name,
      {
        module: t.nav.requests,
        action: t.auditActions.approveAdvanceRequest,
        oldValue: `${request.requestedBy} — ${request.requestedAmount} EGP`,
        newValue: `${amount} EGP — ${monthLabel(payMonth)}`,
        reason: note || undefined,
      },
      async (tx) => {
        // still pending at the moment of writing: two approvers at once can't both post a deduction
        const { count } = await tx.advanceRequest.updateMany({
          where: { id, status: "pending" },
          data: { status: "approved", approvedAmount: amount, decidedBy: user.name, decidedAt: new Date(), decisionNote: note || null, deductionDate: day, deductionId },
        });
        if (count === 0) throw new AlreadyDecided();
        await tx.deduction.create({
          data: {
            id: deductionId,
            employeeId: request.employeeId,
            type: "advance",
            amount,
            date: day,
            reason: format(t.advanceRequests.deductionReason, { reason: request.reason }),
          },
        });
      },
    );
  } catch (e) {
    if (e instanceof AlreadyDecided) return { error: t.advanceRequests.errNotPending };
    console.error("[advance-requests] approve failed:", e instanceof Error ? e.message : e);
    return { error: t.validation.saveFailed };
  }

  revalidatePath("/requests");
  revalidatePath("/deductions");
  revalidatePath("/dashboard");
  // a deduction was added: bring any calculated (not yet approved) payroll in line with it
  scheduleAttendanceEffects({ payrollChanged: true });
  return { success: true, message: format(t.advanceRequests.approvedMessage, { month: monthLabel(payMonth, await getLocale()) }) };
}

/**
 * Moves an approved advance to another pay month (the system admin, who alone may change an approved advance). Neither the
 * month it leaves nor the one it goes to may be approved or closed: that pay is already settled.
 */
export async function moveAdvanceMonth(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const user = await getSession();
  if (!user || user.role !== "admin") return { error: t.validation.notAllowed };
  const parsed = moveSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: t.validation.invalidData, fields: parsed.error.issues.map((i) => String(i.path[0])) };
  const { id, payMonth } = parsed.data;

  const request = await prisma.advanceRequest.findUnique({ where: { id } });
  if (!request || request.status !== "approved" || !request.deductionId) return { error: t.validation.requestNotFound };
  const deduction = await prisma.deduction.findUnique({ where: { id: request.deductionId } });
  if (!deduction) return { error: t.advanceRequests.payStates.removed };

  const [ctx, periods, employee] = await Promise.all([
    loadPayContext(),
    prisma.payrollPeriod.findMany(),
    prisma.employee.findUnique({ where: { id: request.employeeId }, select: { name: true } }),
  ]);
  const from = payMonthKey(payPeriodOf(dayStr(deduction.date), ctx.payPeriodStartDay));
  if (isMonthLocked(periods, from) || isMonthLocked(periods, payMonth)) return { error: t.leaves.errLockedPeriod, fields: ["payMonth"] };
  const day = new Date(`${deductionDayIn(payMonth, today(), ctx.payPeriodStartDay)}T00:00:00.000Z`);

  try {
    await recordChangeAs(
      user.name,
      {
        module: t.nav.requests,
        action: t.auditActions.moveAdvanceMonth,
        oldValue: `${employee?.name ?? request.employeeId} — ${deduction.amount} EGP — ${monthLabel(from)}`,
        newValue: monthLabel(payMonth),
      },
      async (tx) => {
        await tx.deduction.update({ where: { id: deduction.id }, data: { date: day } });
        await tx.advanceRequest.update({ where: { id }, data: { deductionDate: day } });
      },
    );
  } catch (e) {
    console.error("[advance-requests] move failed:", e instanceof Error ? e.message : e);
    return { error: t.validation.saveFailed };
  }

  revalidatePath("/requests");
  revalidatePath("/deductions");
  revalidatePath("/dashboard");
  scheduleAttendanceEffects({ payrollChanged: true });
  return { success: true, message: format(t.advanceRequests.movedMessage, { month: monthLabel(payMonth, await getLocale()) }) };
}

export async function rejectAdvanceRequest(id: string, note?: string): Promise<ActionState> {
  const t = await getT();
  const user = await getSession();
  if (!user || !canApprove(user, "deductions")) return { error: t.validation.notAllowed };
  const request = await prisma.advanceRequest.findUnique({ where: { id } });
  if (!request) return { error: t.validation.requestNotFound };
  if (request.status !== "pending") return { error: t.advanceRequests.errNotPending };
  if (!(await canViewEmployee(user, request.employeeId))) return { error: t.validation.notAllowed };

  const decisionNote = note?.trim() ? note.trim().slice(0, 2000) : null;
  try {
    await recordChangeAs(
      user.name,
      {
        module: t.nav.requests,
        action: t.auditActions.rejectAdvanceRequest,
        oldValue: `${request.requestedBy} — ${request.requestedAmount} EGP`,
        reason: decisionNote ?? undefined,
      },
      async (tx) => {
        const { count } = await tx.advanceRequest.updateMany({
          where: { id, status: "pending" },
          data: { status: "rejected", decidedBy: user.name, decidedAt: new Date(), decisionNote },
        });
        if (count === 0) throw new AlreadyDecided();
      },
    );
  } catch (e) {
    if (e instanceof AlreadyDecided) return { error: t.advanceRequests.errNotPending };
    console.error("[advance-requests] reject failed:", e instanceof Error ? e.message : e);
    return { error: t.validation.saveFailed };
  }
  revalidatePath("/requests");
  return { success: true, message: t.advanceRequests.rejectedMessage };
}
