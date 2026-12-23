"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { recordChangeAs } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { canApprove, hasPermission, isSelfService } from "@/lib/permissions";
import { canViewEmployee } from "@/lib/scope";
import { gate } from "@/lib/change-requests";
import { nextId } from "@/lib/id";
import { datesInRange, recalculateLeaveDays, recalculateRange } from "@/lib/attendance-service";
import { queueApprovalSms } from "@/lib/sms/queue-approval";
import { ActionState } from "@/hooks/use-action-feedback";
import { getT, format } from "@/lib/i18n";
import { dayStr } from "@/lib/serialize";
import { checkAnnualLeaveRequest, checkCasualLeaveCap, hasLeaveNotice } from "@/lib/leave-balance";
import { accrualRuleFor, balanceRule, loadBalanceInputs, loadDayKindRule, loadLeaveAccrualSettings, loadScheduleSwitches } from "@/lib/leave-days";
import { leaveTypeLabel } from "@/lib/i18n/labels";
import { scheduleAttendanceEffects } from "@/lib/attendance-effects";
import { kindOf, loadPayContext, rulesFor, scheduleFor } from "@/lib/pay-context";
import { lockedDayCheck } from "@/lib/attendance-deductions";
import { checkTimedPermission } from "@/lib/permission-request";
import { durationFromUntil } from "@/lib/permission-duration";
import { Dictionary } from "@/lib/i18n/dictionary";
import { editableLeaveTypes, isRetiredLeaveType } from "@/lib/leave-types";

const leaveSchema = z.object({
  employeeId: z.string().min(1),
  type: z.enum(["annual", "casual", "sick", "unpaid", "mission", "permission", "excused_absence", "day_by_day"]),
  from: z.string().min(1),
  to: z.string().min(1),
  // optional: a leave or excuse can be filed without one (saved as "")
  reason: z.string().trim().max(2000).optional().default(""),
  // a permission only: when the employee leaves and for how many minutes (blank on every other type)
  startTime: z.union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)]).optional().default(""),
  durationMinutes: z.union([z.literal(""), z.coerce.number().int().min(0).max(24 * 60)]).optional().default(""),
  // or the time they will be back (the same day): it becomes the duration, the server stores minutes only
  untilTime: z.union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)]).optional().default(""),
});

const clock = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/**
 * Checks a timed permission against the employee's day as it stands now — their working times, the day off and
 * holidays, the closed pay months, and their other permissions that day (`against`: still standing when filing,
 * already approved when approving). Null when it may go ahead, else the message to show.
 */
async function timedPermissionError(
  t: Dictionary,
  p: { employeeId: string; date: string; startTime: string; durationMinutes: number; excludeId?: string },
  against: ("pending" | "approved")[],
): Promise<string | null> {
  const employee = await prisma.employee.findFirst({ where: { id: p.employeeId, deletedAt: null } });
  if (!employee) return t.validation.employeeNotFound;
  const day = dayDate(p.date);
  const [ctx, periods, others] = await Promise.all([
    loadPayContext(),
    prisma.payrollPeriod.findMany({ where: { status: "closed" } }),
    prisma.leave.findMany({
      where: { employeeId: p.employeeId, type: "permission", status: { in: against }, from: { lte: day }, to: { gte: day }, ...(p.excludeId ? { id: { not: p.excludeId } } : {}) },
    }),
  ]);
  const check = checkTimedPermission({
    date: p.date,
    startTime: p.startTime,
    durationMinutes: p.durationMinutes,
    schedule: scheduleFor(ctx, employee),
    rules: rulesFor(ctx, employee),
    dayKind: kindOf(ctx, p.date),
    locked: lockedDayCheck(periods, ctx)(p.date),
    others,
  });
  if (check.ok) return null;
  const l = t.leaves;
  return {
    duration: l.errDuration,
    outside_hours: format(l.errOutsideHours, { start: clock(check.dayStart), end: clock(check.dayEnd) }),
    overlap: l.errOverlap,
    day_off: l.errDayOff,
    locked: l.errLockedPeriod,
  }[check.reason];
}

const dayDate = (s: string) => new Date(`${s}T00:00:00.000Z`);

/**
 * The permission's minutes from what the form sent: the minutes, or the time the employee will be back (turned
 * into minutes from the time they leave). Anything missing or not later than the departure is an error to show.
 */
function resolveDuration(
  t: Dictionary,
  startTime: string,
  durationMinutes: number | "",
  untilTime: string,
): { minutes: number } | { error: string; fields: string[] } {
  if (!startTime || (durationMinutes === "" && !untilTime)) return { error: t.leaves.errTimeRequired, fields: ["startTime", "durationMinutes"] };
  if (durationMinutes === "") {
    const until = durationFromUntil(startTime, untilTime);
    return until.ok ? { minutes: until.minutes } : { error: until.reason === "not_later" ? t.leaves.errUntilNotLater : t.leaves.errUntilInvalid, fields: ["untilTime"] };
  }
  return { minutes: durationMinutes };
}

/**
 * The rules a leave's type and days must pass, the same for filing one and for editing one (`editing`: the saved leave, left out
 * of its own balance). Its notice counts from the day it was filed, and isn't asked again of an annual leave that doesn't start any
 * earlier. For annual leave, how its days are paid for.
 */
async function leaveRulesCheck(
  t: Dictionary,
  p: { employeeId: string; type: string; from: string; to: string; editing?: { id: string; type: string; from: Date; createdAt: Date } },
): Promise<{ error: string } | { annual?: { days: number; fromBalance: number; fromPay: number } }> {
  if (p.type === "annual") {
    const employee = await prisma.employee.findFirst({ where: { id: p.employeeId, deletedAt: null } });
    if (!employee) return { error: t.validation.employeeNotFound };
    const year = Number(p.from.slice(0, 4));
    const [{ leaves, absentDays }, baseKind, switches, accrual] = await Promise.all([
      loadBalanceInputs(employee.id, year, p.editing?.id),
      loadDayKindRule(),
      loadScheduleSwitches(),
      loadLeaveAccrualSettings(),
    ]);
    const attendanceRows = switches.rotating.has(employee.id)
      ? await prisma.dailyAttendance.findMany({
          where: { employeeId: employee.id, date: { gte: new Date(`${year}-01-01T00:00:00.000Z`), lte: new Date(`${year}-12-31T00:00:00.000Z`) } },
          select: { status: true, date: true },
        })
      : [];
    // an edit inside a year that is over is weighed against that year's balance, not the new year's
    const today = new Date();
    const now = p.editing && year < today.getFullYear() && dayStr(p.editing.from).startsWith(`${year}-`) ? new Date(year, 11, 31, 12) : today;
    const asOfDay = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const rule = balanceRule({ rotating: switches.rotating.has(employee.id), ignoreHolidays: switches.ignoreHolidays.has(employee.id), creditHolidays: switches.creditHolidays }, baseKind, {
      hireDate: dayStr(employee.hireDate),
      asOf: asOfDay,
      leaves,
      attendance: attendanceRows.map((a) => ({ date: dayStr(a.date), status: a.status })),
    });
    const kindOf = rule.kindOf;
    const check = checkAnnualLeaveRequest({
      hireDate: dayStr(employee.hireDate),
      leaves,
      absentDays: absentDays.filter((d) => !rule.restDays.has(d)),
      from: p.from,
      to: p.to,
      now,
      noticeFrom: p.editing && p.editing.type === "annual" && p.from >= dayStr(p.editing.from) ? new Date(0) : p.editing?.createdAt,
      kindOf,
      earnedOffDays: rule.earnedOffDays,
      ...accrualRuleFor(accrual, employee.nationalId),
      annualNoticeHours: accrual.annualNoticeHours,
    });
    const b = t.leaves.balance;
    if (!check.ok) {
      const message = {
        invalid_days: b.errInvalidDays,
        no_working_days: b.errNoWorkingDays,
        not_eligible: format(b.errNotEligible, { date: check.balance.eligibleOn }),
        other_year: b.errOtherYear,
        notice: b.errNotice,
      }[check.reason];
      return { error: message };
    }
    return { annual: { days: check.days, fromBalance: check.fromBalance, fromPay: check.fromPay } };
  }

  // «يوم بيوم» needs the annual leave's notice (owner, 23 Dec 2026): filed at least 48 hours before its first day.
  // An edit keeps the day it was filed, and isn't asked again when it doesn't start any earlier.
  if (p.type === "day_by_day") {
    const accrual = await loadLeaveAccrualSettings();
    const noticeFrom = p.editing && p.editing.type === "day_by_day" && p.from >= dayStr(p.editing.from) ? new Date(0) : p.editing?.createdAt;
    if (!hasLeaveNotice(p.from, new Date(), accrual.annualNoticeHours, noticeFrom)) return { error: t.leaves.balance.errNoticeDayByDay };
  }

  // Casual leave is taken from the same balance (leaveCharges), with no eligibility or notice rule of its own. Its
  // two limits — days a year and days in a row — refuse the request outright, unless switched off in Settings.
  if (p.type === "casual") {
    const [{ leaves }, baseKind, switches, accrual] = await Promise.all([
      loadBalanceInputs(p.employeeId, Number(p.from.slice(0, 4)), p.editing?.id),
      loadDayKindRule(),
      loadScheduleSwitches(),
      loadLeaveAccrualSettings(),
    ]);
    // the employee's own working days: on a rotating day off a Friday is one
    const { kindOf } = balanceRule({ rotating: switches.rotating.has(p.employeeId), ignoreHolidays: switches.ignoreHolidays.has(p.employeeId) }, baseKind, {
      hireDate: p.from,
      asOf: p.from,
      leaves,
      attendance: [],
    });
    const capCheck = checkCasualLeaveCap({
      leaves,
      from: p.from,
      to: p.to,
      kindOf,
      capEnabled: accrual.casualCapEnabled,
      casualDaysPerYear: accrual.casualDaysPerYear,
    });
    if (!capCheck.ok) {
      return {
        error:
          capCheck.reason === "year"
            ? format(t.leaves.balance.errCasualCap, { taken: capCheck.takenDays, days: capCheck.days, cap: capCheck.capDays })
            : format(t.leaves.balance.errCasualInARow, { days: capCheck.days, cap: capCheck.capDays }),
      };
    }
  }
  return {};
}

export async function createLeave(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const parsed = leaveSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: t.validation.invalidData };
  // «الإذن» is not filed as a leave (board, 9 Dec): it is asked for on «الطلبات», see createPermissionRequest below.
  if (isRetiredLeaveType(parsed.data.type)) return { error: t.validation.leaveTypeRetired, fields: ["type"] };
  // an end before the start covers no day at all: the leave would be "approved" while every day of it stays absent
  // (12 Dec: one was filed 30 Dec → 12 Dec). A permission is one day, its "to" is ignored.
  if (parsed.data.type !== "permission" && parsed.data.to < parsed.data.from) return { error: t.validation.leaveRangeReversed, fields: ["to"] };

  // A self-service account may only file for itself; anyone else only within
  // the employees they can see. (Server actions are callable directly, so the
  // dialog's employee list is not enough.)
  const actor = await getSession();
  if (!actor) return { error: t.validation.invalidData };
  if (actor.role !== "admin") {
    const own = isSelfService(actor) ? actor.employeeId === parsed.data.employeeId : await canViewEmployee(actor, parsed.data.employeeId);
    if (!own) return { error: t.validation.notAllowed };
  }

  // Annual leave is checked against the employee's balance, for every way a request arrives — the employee filing
  // for themselves or someone else filing for them — not just by what the form shows. Days the balance can't
  // cover are still accepted: they are charged to pay by the absence table when they come.
  // A permission is filed for one day, with the time the employee leaves and for how long; whether it is
  // temporary or for leaving early follows from that time and the employee's hours (see permission-request.ts).
  const timed = parsed.data.type === "permission";
  let durationMinutes = 0;
  if (timed) {
    const resolved = resolveDuration(t, parsed.data.startTime, parsed.data.durationMinutes, parsed.data.untilTime);
    if ("error" in resolved) return resolved;
    durationMinutes = resolved.minutes;
    const error = await timedPermissionError(
      t,
      { employeeId: parsed.data.employeeId, date: parsed.data.from, startTime: parsed.data.startTime, durationMinutes },
      ["pending", "approved"],
    );
    if (error) return { error };
  }

  const checked = await leaveRulesCheck(t, parsed.data);
  if ("error" in checked) return checked;
  const submittedMessage = !checked.annual
    ? t.leaves.submitted
    : checked.annual.fromPay > 0
      ? format(t.leaves.balance.submittedPartlyFromPay, checked.annual)
      : format(t.leaves.balance.submittedFromBalance, { days: checked.annual.days });

  await prisma.leave.create({
    data: {
      id: nextId("LV"),
      employeeId: parsed.data.employeeId,
      type: parsed.data.type,
      from: dayDate(parsed.data.from),
      to: dayDate(timed ? parsed.data.from : parsed.data.to),
      reason: parsed.data.reason,
      startTime: timed ? parsed.data.startTime : null,
      durationMinutes: timed ? durationMinutes : null,
      status: "pending",
    },
  });
  revalidatePath("/leaves");
  return { success: true, message: submittedMessage };
}

const permissionSchema = z.object({
  employeeId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: leaveSchema.shape.startTime,
  durationMinutes: leaveSchema.shape.durationMinutes,
  untilTime: leaveSchema.shape.untilTime,
  reason: z.string().trim().min(3).max(2000),
});

/**
 * «طلب إذن» on «الطلبات»: asked for like an advance — an employee for himself, an account holding "requests" for a worker it
 * can see — and decided by the system admin only (decideLeave). It is kept as a timed permission, so once approved the
 * attendance and pay rules for permissions apply to it; until then it changes nothing.
 */
export async function createPermissionRequest(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const user = await getSession();
  if (!user) return { error: t.validation.notAllowed };
  const parsed = permissionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: t.validation.invalidData, fields: parsed.error.issues.map((i) => String(i.path[0])) };
  const { employeeId, date, startTime, reason } = parsed.data;

  const own = user.employeeId === employeeId;
  if (!own && (isSelfService(user) || !hasPermission(user, "requests"))) return { error: t.validation.notAllowed };
  if (!own && !(await canViewEmployee(user, employeeId))) return { error: t.validation.notAllowed };
  const employee = await prisma.employee.findFirst({ where: { id: employeeId, deletedAt: null } });
  if (!employee || employee.status === "terminated") return { error: t.validation.employeeNotFound };

  const resolved = resolveDuration(t, startTime, parsed.data.durationMinutes, parsed.data.untilTime);
  if ("error" in resolved) return resolved;
  const durationMinutes = resolved.minutes;
  const error = await timedPermissionError(t, { employeeId, date, startTime, durationMinutes }, ["pending", "approved"]);
  if (error) return { error };

  await recordChangeAs(
    user.name,
    { module: t.nav.requests, action: t.auditActions.addPermissionRequest, newValue: `${employee.name} — ${date} ${startTime} — ${durationMinutes}`, reason },
    (tx) => tx.leave.create({ data: { id: nextId("LV"), employeeId, type: "permission", from: dayDate(date), to: dayDate(date), reason, startTime, durationMinutes, status: "pending" } }),
  );
  revalidatePath("/requests");
  revalidatePath("/leaves");
  return { success: true, message: t.permissionRequests.submitted };
}

type LeaveDecisionPayload = { id: string; decision: "approved" | "rejected" };

export async function decideLeave(id: string, decision: "approved" | "rejected"): Promise<ActionState> {
  const t = await getT();
  const leave = await prisma.leave.findUnique({ where: { id }, include: { employee: true } });
  if (!leave) return { error: t.validation.requestNotFound };
  const actor = await getSession();
  // A leave or excuse is decided by the system admin or HR (holding "leaves") only — for an employee they can
  // see. Anyone else, a department supervisor included, can file and follow it but not decide it.
  if (!actor || !canApprove(actor, "leaves") || !(await canViewEmployee(actor, leave.employeeId))) {
    return { error: t.validation.notAllowed };
  }
  // a permission goes up to the system admin: HR sees it but doesn't decide it, and it is decided once
  if (leave.type === "permission") {
    if (actor.role !== "admin") return { error: t.permissionRequests.errAdminOnly };
    if (leave.status !== "pending") return { error: t.advanceRequests.errNotPending };
  }

  return gate(
    {
      actionKey: "leaves.decide",
      module: t.nav.leaves,
      actionLabel: decision === "approved" ? t.auditActions.approveLeave : t.auditActions.rejectLeave,
      summary: `${leaveTypeLabel(leave.type, t)} — ${leave.employee.employeeNumber} — ${decision === "approved" ? t.statuses.approved : t.statuses.rejected}`,
      targetId: id,
    },
    { id, decision } satisfies LeaveDecisionPayload,
    () => applyDecideLeave({ id, decision }, actor?.name ?? t.auditActions.system),
  );
}

export async function applyDecideLeave(payload: LeaveDecisionPayload, actorName: string): Promise<ActionState> {
  const t = await getT();
  const { id, decision } = payload;
  const leave = await prisma.leave.findUnique({ where: { id }, include: { employee: true } });
  if (!leave) return { error: t.validation.requestNotFound };

  // approving a timed permission checks it again against the day as it is now (hours, pay month, other permissions)
  if (decision === "approved" && leave.type === "permission" && leave.startTime && leave.durationMinutes != null) {
    const error = await timedPermissionError(
      t,
      { employeeId: leave.employeeId, date: dayStr(leave.from), startTime: leave.startTime, durationMinutes: leave.durationMinutes, excludeId: leave.id },
      ["approved"],
    );
    if (error) return { error };
  }

  await recordChangeAs(
    actorName,
    {
      module: t.nav.leaves,
      action: decision === "approved" ? t.auditActions.approveLeave : t.auditActions.rejectLeave,
      oldValue: t.statuses.pending,
      newValue: decision === "approved" ? t.statuses.approved : t.statuses.rejected,
      reason: `${leaveTypeLabel(leave.type, t)} — ${leave.employee.employeeNumber}`,
    },
    (tx) => tx.leave.update({ where: { id }, data: { status: decision, approvedBy: actorName } }),
  );

  if (decision === "approved") {
    await recalculateRange(
      leave.employeeId,
      leave.from.toISOString().slice(0, 10),
      leave.to.toISOString().slice(0, 10),
    );
  }

  await queueApprovalSms(decision === "approved" ? "leave_approved" : "leave_rejected", leave.employeeId, {
    type: leaveTypeLabel(leave.type, t),
    from: dayStr(leave.from),
    to: dayStr(leave.to),
    by: actorName,
  });

  revalidatePath("/leaves");
  revalidatePath("/requests");
  revalidatePath("/attendance");
  revalidatePath("/dashboard");
  revalidatePath("/audit-log");
  // the leave changes what those days cost: re-post them now and refresh any calculated payroll
  scheduleAttendanceEffects();
  return { success: true };
}

const updateLeaveSchema = z.object({
  id: z.string().min(1),
  type: leaveSchema.shape.type,
  from: z.string().date(),
  to: z.string().date(),
  reason: leaveSchema.shape.reason,
});

/**
 * Correct a leave's type, days or reason: the system admin or HR (holding "leaves") for an employee they can see — the same
 * people who decide it, so nothing waits for approval. The decision stays. An approved leave already reached attendance and
 * pay, so the days it gains, loses or changes are worked out again; none of them may be in a closed pay month. A permission
 * is not edited here (it is decided by the admin on «الطلبات»), and neither is a rejected request.
 */
export async function updateLeave(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const actor = await getSession();
  if (!actor || !canApprove(actor, "leaves")) return { error: t.validation.notAllowed };
  const parsed = updateLeaveSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: t.validation.invalidData };
  const { id, type, from, to, reason } = parsed.data;
  const leave = await prisma.leave.findUnique({ where: { id }, include: { employee: true } });
  if (!leave) return { error: t.validation.requestNotFound };
  if (!(await canViewEmployee(actor, leave.employeeId))) return { error: t.validation.notAllowed };
  if (leave.type === "permission" || leave.status === "rejected") return { error: t.leaves.errNotEditable };
  // an old leave may keep a type that is no longer offered, never be moved onto one
  if (!editableLeaveTypes(leave.type).includes(type)) return { error: t.validation.invalidData, fields: ["type"] };
  if (to < from) return { error: t.validation.leaveRangeReversed, fields: ["to"] };

  const before = { from: dayStr(leave.from), to: dayStr(leave.to) };
  const typeChanged = type !== leave.type;
  const moved = typeChanged || from !== before.from || to !== before.to;
  if (!moved && reason === leave.reason) return { success: true, message: t.leaves.updated };

  const oldDays = datesInRange(before.from, before.to);
  const newDays = datesInRange(from, to);
  const changedDays = typeChanged
    ? [...new Set([...oldDays, ...newDays])]
    : [...oldDays.filter((d) => d < from || d > to), ...newDays.filter((d) => d < before.from || d > before.to)];

  let message = t.leaves.updated;
  if (moved) {
    if (leave.status === "approved") {
      const [ctx, periods] = await Promise.all([loadPayContext(), prisma.payrollPeriod.findMany({ where: { status: "closed" } })]);
      if (changedDays.some(lockedDayCheck(periods, ctx))) return { error: t.leaves.errEditLockedPeriod };
    }
    const checked = await leaveRulesCheck(t, { employeeId: leave.employeeId, type, from, to, editing: leave });
    if ("error" in checked) return checked;
    if (checked.annual && checked.annual.fromPay > 0) message = format(t.leaves.updatedPartlyFromPay, checked.annual);
  }

  const describe = (l: { type: typeof type; from: string; to: string; reason: string }) =>
    `${leaveTypeLabel(l.type, t)} — ${l.from} → ${l.to}${l.reason ? ` — ${l.reason}` : ""}`;
  await recordChangeAs(
    actor.name,
    {
      module: t.nav.leaves,
      action: t.auditActions.editLeave,
      oldValue: describe({ type: leave.type, ...before, reason: leave.reason }),
      newValue: describe({ type, from, to, reason }),
      reason: `${leave.employee.name} — ${leave.employee.employeeNumber}`,
    },
    (tx) => tx.leave.update({ where: { id }, data: { type, from: dayDate(from), to: dayDate(to), reason } }),
  );

  if (leave.status === "approved" && moved) {
    await recalculateLeaveDays(leave.employeeId, changedDays);
    scheduleAttendanceEffects();
  }
  revalidatePath("/leaves");
  revalidatePath("/attendance");
  revalidatePath("/dashboard");
  revalidatePath("/audit-log");
  return { success: true, message };
}

/**
 * Admin-only: remove a leave request after it has been decided. Not routed
 * through `gate` — nobody else may delete these, not even by request. An
 * approved leave had already been folded into attendance, so its days are
 * recomputed once it's gone.
 */
export async function deleteLeave(id: string): Promise<ActionState> {
  const t = await getT();
  const actor = await getSession();
  if (!actor || actor.role !== "admin") return { error: t.validation.notAllowed };

  const leave = await prisma.leave.findUnique({ where: { id }, include: { employee: true } });
  if (!leave) return { error: t.validation.requestNotFound };

  await recordChangeAs(
    actor.name,
    {
      module: t.nav.leaves,
      action: t.auditActions.deleteLeave,
      oldValue: `${leaveTypeLabel(leave.type, t)} — ${leave.employee.employeeNumber} — ${leave.from.toISOString().slice(0, 10)} → ${leave.to.toISOString().slice(0, 10)} — ${leave.status === "approved" ? t.statuses.approved : leave.status === "rejected" ? t.statuses.rejected : t.statuses.pending}`,
    },
    (tx) => tx.leave.delete({ where: { id } }),
  );

  if (leave.status === "approved") {
    await recalculateLeaveDays(leave.employeeId, datesInRange(dayStr(leave.from), dayStr(leave.to)));
  }

  revalidatePath("/leaves");
  revalidatePath("/requests");
  revalidatePath("/attendance");
  revalidatePath("/dashboard");
  revalidatePath("/audit-log");
  // the leave changes what those days cost: re-post them now and refresh any calculated payroll
  scheduleAttendanceEffects();
  return { success: true, message: t.leaves.deleted };
}

// ---------------------------------------------------------------------------------------------------------------
// Classifying an exit the day view detected: a permission for exactly that stretch, recorded already approved.
// Only a permission for a duration creates anything: a mission and an excused absence are whole-day leaves in the
// system (no time window on them), so a Leave is never created from a stretch for them. They are recorded as a
// note with no pay effect instead (exit-annotations.ts).

const classifySchema = z.object({
  employeeId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  // only "permission" is accepted (anything else gets the refusal below), so a crafted request can't file a whole day
  kind: z.string().optional().default("permission"),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  durationMinutes: z.union([z.literal(""), z.coerce.number().int().min(0).max(24 * 60)]).optional().default(""),
  untilTime: z.union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)]).optional().default(""),
  reason: z.string().trim().max(2000).optional().default(""),
});
export type ClassifyExitInput = z.input<typeof classifySchema>;

const hhmmPlus = (hhmm: string, minutes: number) => {
  const total = (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) + minutes) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
};

export async function classifyExit(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getT();
  const parsed = classifySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: t.validation.invalidData };

  // It records an APPROVED permission, so it needs the same right as approving a leave (the admin, or HR holding
  // "leaves") for an employee the account can see: nothing is widened, and a lower role can't file it either.
  const actor = await getSession();
  if (!actor || !canApprove(actor, "leaves") || !(await canViewEmployee(actor, parsed.data.employeeId))) {
    return { error: t.validation.notAllowed };
  }
  return applyClassifyExit(parsed.data, actor.name);
}

export async function applyClassifyExit(input: ClassifyExitInput, actorName: string): Promise<ActionState> {
  const t = await getT();
  const parsed = classifySchema.safeParse(input);
  if (!parsed.success) return { error: t.validation.invalidData };
  const { employeeId, date, kind, startTime, durationMinutes, untilTime, reason } = parsed.data;
  if (kind !== "permission") return { error: t.midDay.errClassifyKind };

  const resolved = resolveDuration(t, startTime, durationMinutes, untilTime);
  if ("error" in resolved) return resolved;
  // the same checks as filing one: the employee's hours, the day off, no overlap — and a day inside an approved or
  // closed pay month is refused here, before anything is written, so its rows can never change
  const error = await timedPermissionError(t, { employeeId, date, startTime, durationMinutes: resolved.minutes }, ["pending", "approved"]);
  if (error) return { error };

  const employee = await prisma.employee.findFirstOrThrow({ where: { id: employeeId, deletedAt: null } });
  const back = hhmmPlus(startTime, resolved.minutes);
  await recordChangeAs(
    actorName,
    {
      module: t.nav.leaves,
      action: t.auditActions.classifyExit,
      newValue: `${employee.employeeNumber} — ${date} — ${startTime} → ${back} (${resolved.minutes})`,
      reason: reason || format(t.midDay.classifyReason, { out: startTime, back }),
    },
    (tx) =>
      tx.leave.create({
        data: {
          id: nextId("LV"),
          employeeId,
          type: "permission",
          from: dayDate(date),
          to: dayDate(date),
          reason: reason || format(t.midDay.classifyReason, { out: startTime, back }),
          startTime,
          durationMinutes: resolved.minutes,
          status: "approved",
          approvedBy: actorName,
        },
      }),
  );

  // the same follow-up as approving a leave: that day is worked out again, and the system rows are posted
  await recalculateRange(employeeId, date, date);
  revalidatePath("/leaves");
  revalidatePath("/requests");
  revalidatePath("/attendance");
  revalidatePath("/dashboard");
  revalidatePath("/audit-log");
  scheduleAttendanceEffects();
  return { success: true, message: t.midDay.classifyDone };
}
