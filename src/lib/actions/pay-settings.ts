"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { recordChangeAs } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { ActionState } from "@/hooks/use-action-feedback";
import { refreshPayCalculations } from "@/lib/pay-refresh";
import { gate } from "@/lib/change-requests";
import { hasPermission } from "@/lib/permissions";
import { format } from "@/lib/i18n/format";

// Pay types, work schedules and the general pay settings. Only the main admin manages them (work schedules are
// also edited from /shifts — see saveWorkSchedule): they decide how
// everyone is paid. Every change is audited and brings the days not yet approved in line with the new rules
// (see refreshPayCalculations); approved and closed pay months never change.

const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/;
const time = z.string().regex(TIME);
const optionalTime = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : null))
  .refine((v) => v === null || TIME.test(v));
const bool = z
  .union([z.literal("on"), z.literal("true"), z.literal("false"), z.literal("")])
  .optional()
  .transform((v) => v === "on" || v === "true");
const multiplier = z.coerce.number().min(0).max(100);

async function adminOnly() {
  const t = await getT();
  const user = await getSession();
  if (!user || user.role !== "admin") return { t, user: null, error: t.validation.notAllowed };
  return { t, user, error: null };
}

function afterChange() {
  for (const path of ["/settings", "/shifts", "/employees", "/attendance", "/overtime", "/deductions", "/payroll", "/dashboard"]) revalidatePath(path);
  refreshPayCalculations();
}

// ---------------------------------------------------------------------------------------------------------
// Pay types

const payTypeSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2).max(100),
  basis: z.enum(["monthly", "daily"]),
  dayDivisor: z.coerce.number().positive().max(366),
  hoursPerDay: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? Number(v) : null))
    .refine((v) => v === null || (Number.isFinite(v) && v > 0 && v <= 24)),
  workStart: optionalTime,
  workEnd: optionalTime,
  overtimeStart: optionalTime,
  graceMinutes: z.coerce.number().min(0).max(240),
  lateMultiplier: multiplier,
  overtimeMultiplier: multiplier,
  overtimeMinimumMinutes: z.coerce.number().int().min(0).max(24 * 60),
  overtimeStepMinutes: z.coerce.number().int().min(1).max(24 * 60),
  overtimeAutoApprove: bool,
  permissionMultiplier: multiplier,
  unauthorizedExitMultiplier: multiplier,
  permissionOverrunMultiplier: multiplier,
  fridayMultiplier: multiplier,
  holidayMultiplier: multiplier,
  thursdayRuleEnabled: bool,
  thursdayWorkEnd: optionalTime,
  thursdayExtraMultiplier: multiplier,
  thursdayOvertimeStart: optionalTime,
  thursdayLeaveAsPermission: bool,
  permittedAbsenceDays: z.coerce.number().min(0).max(30),
  unpermittedAbsenceDays: z.coerce.number().min(0).max(30),
  leaveNoticeHours: z.coerce.number().int().min(0).max(24 * 30),
  active: bool,
});

export async function savePayType(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { t, user, error } = await adminOnly();
  if (error || !user) return { error };
  const parsed = payTypeSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: t.validation.invalidData, fields: parsed.error.issues.map((i) => String(i.path[0])) };
  const { id, ...data } = parsed.data;
  if (data.thursdayRuleEnabled && !data.thursdayWorkEnd) return { error: t.paySettings.thursdayEndRequired, fields: ["thursdayWorkEnd"] };
  // the Thursday overtime start needs the rule on and cannot come before Thursday's end
  if (data.thursdayOvertimeStart && (!data.thursdayRuleEnabled || !data.thursdayWorkEnd || data.thursdayOvertimeStart < data.thursdayWorkEnd)) {
    return { error: t.paySettings.thursdayOvertimeInvalid, fields: ["thursdayOvertimeStart"] };
  }

  const before = id ? await prisma.payType.findUnique({ where: { id } }) : null;
  if (id && !before) return { error: t.validation.notFound };

  await recordChangeAs(
    user.name,
    {
      module: t.nav.settings,
      action: id ? t.auditActions.editPayType : t.auditActions.addPayType,
      oldValue: before ? summarize(before) : undefined,
      newValue: summarize(data),
    },
    (tx) => (id ? tx.payType.update({ where: { id }, data }) : tx.payType.create({ data })),
  );
  afterChange();
  return { success: true, message: t.paySettings.saved };
}

const RULE_FIELDS = [
  "lateMultiplier",
  "overtimeMultiplier",
  "overtimeMinimumMinutes",
  "overtimeStepMinutes",
  "permissionMultiplier",
  "unauthorizedExitMultiplier",
  "permissionOverrunMultiplier",
  "fridayMultiplier",
  "holidayMultiplier",
  "thursdayExtraMultiplier",
  "graceMinutes",
  "dayDivisor",
  "permittedAbsenceDays",
  "unpermittedAbsenceDays",
  "leaveNoticeHours",
] as const;
export type RuleField = (typeof RULE_FIELDS)[number];

const INTEGER_FIELDS: RuleField[] = ["overtimeMinimumMinutes", "overtimeStepMinutes", "leaveNoticeHours"];

/** Changes one rule of one pay type — the "Edit" next to each rule on the settings page. */
export async function updatePayTypeRule(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { t, user, error } = await adminOnly();
  if (error || !user) return { error };
  const id = String(formData.get("id") ?? "");
  const field = String(formData.get("field") ?? "") as RuleField;
  const value = Number(formData.get("value"));
  if (!RULE_FIELDS.includes(field) || !Number.isFinite(value) || value < 0) return { error: t.validation.invalidData };
  if ((field === "overtimeStepMinutes" || field === "dayDivisor") && value <= 0) return { error: t.validation.invalidData };
  const stored = INTEGER_FIELDS.includes(field) ? Math.round(value) : value;

  const before = await prisma.payType.findUnique({ where: { id } });
  if (!before) return { error: t.validation.notFound };
  await recordChangeAs(
    user.name,
    {
      module: t.nav.settings,
      action: t.auditActions.editPayRule,
      oldValue: `${before.name} — ${field}: ${before[field]}`,
      newValue: `${before.name} — ${field}: ${stored}`,
    },
    (tx) => tx.payType.update({ where: { id }, data: { [field]: stored } }),
  );
  afterChange();
  return { success: true, message: t.paySettings.saved };
}

/**
 * Removes a pay type. The two built-in types can't be removed (older records resolve to them). One that any
 * employee is on — now or in the past — is only retired (hidden, kept for history); an unused one is deleted.
 */
export async function deletePayType(id: string): Promise<ActionState> {
  const { t, user, error } = await adminOnly();
  if (error || !user) return { error };
  const payType = await prisma.payType.findUnique({ where: { id }, include: { _count: { select: { employees: true } } } });
  if (!payType) return { error: t.validation.notFound };
  if (payType.code) return { error: t.paySettings.builtInCantDelete };

  const inUse = payType._count.employees > 0;
  await recordChangeAs(
    user.name,
    { module: t.nav.settings, action: t.auditActions.deletePayType, oldValue: payType.name, newValue: inUse ? t.paySettings.retired : "-" },
    (tx) =>
      inUse
        ? tx.payType.update({ where: { id }, data: { deletedAt: new Date(), active: false } })
        : tx.payType.delete({ where: { id } }),
  );
  afterChange();
  return { success: true, message: inUse ? t.paySettings.retiredInUse : t.paySettings.deleted };
}

function summarize(p: { name: string; dayDivisor: number; lateMultiplier: number; overtimeMultiplier: number; fridayMultiplier: number; holidayMultiplier: number }) {
  return `${p.name} — ÷${p.dayDivisor}, late ×${p.lateMultiplier}, OT ×${p.overtimeMultiplier}, Fri ×${p.fridayMultiplier}, hol ×${p.holidayMultiplier}`;
}

// ---------------------------------------------------------------------------------------------------------
// Work schedules

const scheduleSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().max(100).optional(),
  startTime: time,
  endTime: time,
  overtimeStart: optionalTime,
  rotatingWeeklyOff: bool,
  ignoreHolidays: bool,
  active: bool,
});

/**
 * Work schedules ("مواعيد العمل") are the one list of working hours: the settings page and /shifts both show and
 * edit it. Who may write depends on the page it is written from — the settings keep their rule (the main admin),
 * /shifts its own ("shifts" permission) — and every write goes through gate() and the audit trail.
 */
type ScheduleFrom = "settings" | "shifts";
const scheduleFrom = (v: unknown): ScheduleFrom => (v === "shifts" ? "shifts" : "settings");

async function scheduleEditor(from: ScheduleFrom) {
  const t = await getT();
  const user = await getSession();
  const allowed = user && (from === "shifts" ? hasPermission(user, "shifts") : user.role === "admin");
  return allowed ? { t, user, error: null } : { t, user: null, error: t.validation.notAllowed };
}

type SchedulePayload = { id?: string; name: string; startTime: string; endTime: string; overtimeStart: string | null; rotatingWeeklyOff: boolean; ignoreHolidays: boolean; active: boolean; from: ScheduleFrom };

export async function saveWorkSchedule(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const from = scheduleFrom(formData.get("from"));
  const { t, user, error } = await scheduleEditor(from);
  if (error || !user) return { error };
  const parsed = scheduleSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: t.validation.invalidData, fields: parsed.error.issues.map((i) => String(i.path[0])) };
  const { id, ...rest } = parsed.data;
  const payload: SchedulePayload = { id, ...rest, name: rest.name || `${rest.startTime} → ${rest.endTime}`, from };

  if (id && !(await prisma.workSchedule.findFirst({ where: { id, deletedAt: null } }))) return { error: t.validation.notFound };

  return gate(
    {
      actionKey: "workSchedules.save",
      module: from === "shifts" ? t.nav.shifts : t.nav.settings,
      actionLabel: id ? t.auditActions.editWorkSchedule : t.auditActions.addWorkSchedule,
      summary: `${payload.name} (${payload.startTime} → ${payload.endTime})`,
      targetId: id,
    },
    payload,
    () => applySaveWorkSchedule(payload, user.name),
  );
}

export async function applySaveWorkSchedule(payload: SchedulePayload, actorName: string): Promise<ActionState> {
  const t = await getT();
  const { id, from, ...data } = payload;
  const before = id ? await prisma.workSchedule.findFirst({ where: { id, deletedAt: null } }) : null;
  if (id && !before) return { error: t.validation.notFound };
  const sortOrder = id ? undefined : ((await prisma.workSchedule.aggregate({ _max: { sortOrder: true } }))._max.sortOrder ?? 0) + 1;

  await recordChangeAs(
    actorName,
    {
      module: from === "shifts" ? t.nav.shifts : t.nav.settings,
      action: id ? t.auditActions.editWorkSchedule : t.auditActions.addWorkSchedule,
      oldValue: before ? `${before.name} (${before.startTime} → ${before.endTime})` : undefined,
      newValue: `${data.name} (${data.startTime} → ${data.endTime})`,
    },
    (tx) => (id ? tx.workSchedule.update({ where: { id }, data }) : tx.workSchedule.create({ data: { ...data, sortOrder: sortOrder ?? 0 } })),
  );
  afterChange();
  return { success: true, message: t.paySettings.saved };
}

/** The employees still on a schedule, by name — a schedule anyone is on can't be removed. */
async function scheduleUsers(id: string): Promise<string[]> {
  const rows = await prisma.employee.findMany({ where: { workScheduleId: id, deletedAt: null }, select: { name: true }, orderBy: { name: "asc" } });
  return rows.map((r) => r.name);
}

/** Removes a schedule nobody is on (soft: kept with deletedAt, so history still resolves it); refused, naming them, if anyone is. */
export async function deleteWorkSchedule(id: string, fromValue: string = "settings"): Promise<ActionState> {
  const from = scheduleFrom(fromValue);
  const { t, user, error } = await scheduleEditor(from);
  if (error || !user) return { error };
  const schedule = await prisma.workSchedule.findFirst({ where: { id, deletedAt: null } });
  if (!schedule) return { error: t.validation.notFound };
  const users = await scheduleUsers(id);
  if (users.length) return { error: format(t.paySettings.scheduleInUse, { names: users.join("، ") }) };

  return gate(
    {
      actionKey: "workSchedules.delete",
      module: from === "shifts" ? t.nav.shifts : t.nav.settings,
      actionLabel: t.auditActions.deleteWorkSchedule,
      summary: `${schedule.name} (${schedule.startTime} → ${schedule.endTime})`,
      targetId: id,
    },
    { id, from },
    () => applyDeleteWorkSchedule({ id, from }, user.name),
  );
}

export async function applyDeleteWorkSchedule(payload: { id: string; from: ScheduleFrom }, actorName: string): Promise<ActionState> {
  const t = await getT();
  const schedule = await prisma.workSchedule.findFirst({ where: { id: payload.id, deletedAt: null } });
  if (!schedule) return { error: t.validation.notFound };
  // checked again at approval: someone may have been put on it while the request waited
  const users = await scheduleUsers(payload.id);
  if (users.length) return { error: format(t.paySettings.scheduleInUse, { names: users.join("، ") }) };
  await recordChangeAs(
    actorName,
    { module: payload.from === "shifts" ? t.nav.shifts : t.nav.settings, action: t.auditActions.deleteWorkSchedule, oldValue: schedule.name, newValue: "-" },
    (tx) => tx.workSchedule.update({ where: { id: payload.id }, data: { deletedAt: new Date(), active: false } }),
  );
  afterChange();
  return { success: true, message: t.paySettings.deleted };
}

// ---------------------------------------------------------------------------------------------------------
// General

const generalSchema = z.object({
  weeklyOffDays: z.array(z.coerce.number().int().min(0).max(6)).max(6),
  payPeriodStartDay: z.coerce.number().int().min(1).max(28),
  approveOnlyAfterPeriodEnd: z.boolean(),
  autoApproveAtPeriodEnd: z.boolean(),
  creditWorkedHolidays: z.boolean(),
  recordedExcuseCountsAnyTime: z.boolean(),
});

export async function saveGeneralPaySettings(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { t, user, error } = await adminOnly();
  if (error || !user) return { error };
  const parsed = generalSchema.safeParse({
    weeklyOffDays: formData.getAll("weeklyOffDays").map(String),
    payPeriodStartDay: formData.get("payPeriodStartDay"),
    approveOnlyAfterPeriodEnd: formData.get("approveOnlyAfterPeriodEnd") === "on",
    autoApproveAtPeriodEnd: formData.get("autoApproveAtPeriodEnd") === "on",
    creditWorkedHolidays: formData.get("creditWorkedHolidays") === "on",
    recordedExcuseCountsAnyTime: formData.get("recordedExcuseCountsAnyTime") === "on",
  });
  if (!parsed.success) return { error: t.validation.invalidData };
  const weeklyOffDays = [...new Set(parsed.data.weeklyOffDays)].sort().join(",");

  const [attendance, payroll] = await Promise.all([
    prisma.attendanceSettings.findUnique({ where: { id: "singleton" } }),
    prisma.payrollSettings.findUnique({ where: { id: "singleton" } }),
  ]);
  await recordChangeAs(
    user.name,
    {
      module: t.nav.settings,
      action: t.auditActions.editGeneralPaySettings,
      oldValue: `off: ${attendance?.weeklyOffDays ?? "-"}, start: ${payroll?.payPeriodStartDay ?? "-"}`,
      newValue: `off: ${weeklyOffDays}, start: ${parsed.data.payPeriodStartDay}`,
    },
    async (tx) => {
      await tx.attendanceSettings.upsert({ where: { id: "singleton" }, update: { weeklyOffDays }, create: { id: "singleton", weeklyOffDays } });
      await tx.payrollSettings.upsert({
        where: { id: "singleton" },
        update: { payPeriodStartDay: parsed.data.payPeriodStartDay, approveOnlyAfterPeriodEnd: parsed.data.approveOnlyAfterPeriodEnd, autoApproveAtPeriodEnd: parsed.data.autoApproveAtPeriodEnd, creditWorkedHolidays: parsed.data.creditWorkedHolidays, recordedExcuseCountsAnyTime: parsed.data.recordedExcuseCountsAnyTime },
        create: { id: "singleton", payPeriodStartDay: parsed.data.payPeriodStartDay, approveOnlyAfterPeriodEnd: parsed.data.approveOnlyAfterPeriodEnd, autoApproveAtPeriodEnd: parsed.data.autoApproveAtPeriodEnd, creditWorkedHolidays: parsed.data.creditWorkedHolidays, recordedExcuseCountsAnyTime: parsed.data.recordedExcuseCountsAnyTime },
      });
    },
  );
  afterChange();
  return { success: true, message: t.paySettings.saved };
}

// ---------------------------------------------------------------------------------------------------------
// Leave accrual (Labour Law 14 of 2025) — these values and the casual-cap switch are
// read live by leave-balance.ts on every balance/eligibility check; nothing is stored or recalculated here.

const leaveAccrualSchema = z.object({
  annualDaysPerYear: z.coerce.number().int().min(1).max(365),
  firstYearLeaveDays: z.coerce.number().int().min(1).max(365),
  seniorLeaveDays: z.coerce.number().int().min(1).max(365),
  eligibilityMonths: z.coerce.number().int().min(0).max(60),
  annualNoticeHours: z.coerce.number().int().min(0).max(720),
  casualDaysPerYear: z.coerce.number().int().min(1).max(365),
  casualCapEnabled: bool,
  sickAlwaysPermitted: bool,
  excusedNotFromBalance: bool,
});

export async function saveLeaveAccrualSettings(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { t, user, error } = await adminOnly();
  if (error || !user) return { error };
  const parsed = leaveAccrualSchema.safeParse({
    annualDaysPerYear: formData.get("annualDaysPerYear"),
    firstYearLeaveDays: formData.get("firstYearLeaveDays"),
    seniorLeaveDays: formData.get("seniorLeaveDays"),
    eligibilityMonths: formData.get("eligibilityMonths"),
    annualNoticeHours: formData.get("annualNoticeHours"),
    casualDaysPerYear: formData.get("casualDaysPerYear"),
    casualCapEnabled: formData.get("casualCapEnabled"),
    sickAlwaysPermitted: formData.get("sickAlwaysPermitted"),
    excusedNotFromBalance: formData.get("excusedNotFromBalance"),
  });
  if (!parsed.success) return { error: t.validation.invalidData };
  const { annualDaysPerYear, firstYearLeaveDays, seniorLeaveDays, eligibilityMonths, annualNoticeHours, casualDaysPerYear, casualCapEnabled, sickAlwaysPermitted, excusedNotFromBalance } = parsed.data;

  const before = await prisma.payrollSettings.findUnique({ where: { id: "singleton" } });
  await recordChangeAs(
    user.name,
    {
      module: t.nav.settings,
      action: t.auditActions.editLeaveAccrualSettings,
      oldValue: `first year: ${before?.firstYearLeaveDays ?? "-"}, annual: ${before?.annualDaysPerYear ?? "-"}, from 50 / 10 years: ${before?.seniorLeaveDays ?? "-"}, eligibility: ${before?.eligibilityMonths ?? "-"}, notice: ${before?.annualNoticeHours ?? "-"}, casual: ${before?.casualDaysPerYear ?? "-"} (cap ${before?.casualCapEnabled ? "on" : "off"}, sick always permitted ${before?.sickAlwaysPermitted ? "on" : "off"}, excused not from balance ${before?.excusedNotFromBalance ? "on" : "off"})`,
      newValue: `first year: ${firstYearLeaveDays}, annual: ${annualDaysPerYear}, from 50 / 10 years: ${seniorLeaveDays}, eligibility: ${eligibilityMonths}, notice: ${annualNoticeHours}, casual: ${casualDaysPerYear} (cap ${casualCapEnabled ? "on" : "off"}, sick always permitted ${sickAlwaysPermitted ? "on" : "off"}, excused not from balance ${excusedNotFromBalance ? "on" : "off"})`,
    },
    (tx) =>
      tx.payrollSettings.upsert({
        where: { id: "singleton" },
        update: { annualDaysPerYear, firstYearLeaveDays, seniorLeaveDays, eligibilityMonths, annualNoticeHours, casualDaysPerYear, casualCapEnabled, sickAlwaysPermitted, excusedNotFromBalance },
        create: { id: "singleton", annualDaysPerYear, firstYearLeaveDays, seniorLeaveDays, eligibilityMonths, annualNoticeHours, casualDaysPerYear, casualCapEnabled, sickAlwaysPermitted, excusedNotFromBalance },
      }),
  );
  for (const path of ["/settings", "/leaves", "/employees"]) revalidatePath(path);
  return { success: true, message: t.paySettings.saved };
}
