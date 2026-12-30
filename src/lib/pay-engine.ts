// The pay rules engine: what one day of attendance earns and costs, from the punches, the employee's
// schedule and their pay type's rules. Pure — no database and no clock — and no rule value lives here:
// every multiplier, time and threshold comes in through `PayTypeRules`, which is a row an admin edits on
// /settings. So changing overtime to 2×, or adding a new pay type, never needs a code change.

import { addDays } from "@/lib/today";
import { DayPunch, MidDayAnalysis, analyzeMidDay, missionOverlapMinutes } from "@/lib/mid-day-exits";

export type PayBasis = "monthly" | "daily";

/** One pay type's rules, as stored in the PayType table. */
export interface PayTypeRules {
  id: string;
  code?: string | null;
  name: string;
  basis: PayBasis;
  dayDivisor: number;
  hoursPerDay: number | null;
  workStart: string | null;
  workEnd: string | null;
  overtimeStart: string | null;
  graceMinutes: number;
  lateMultiplier: number;
  overtimeMultiplier: number;
  overtimeMinimumMinutes: number;
  overtimeStepMinutes: number;
  overtimeAutoApprove: boolean;
  permissionMultiplier: number;
  unauthorizedExitMultiplier: number;
  /** Each minute past a temporary permission's duration costs this many minutes of pay. */
  permissionOverrunMultiplier: number;
  fridayMultiplier: number;
  holidayMultiplier: number;
  thursdayRuleEnabled: boolean;
  thursdayWorkEnd: string | null;
  thursdayExtraMultiplier: number;
  /** Thursday overtime start (rules version 2+), "HH:mm"; null = the usual overtime start. */
  thursdayOvertimeStart: string | null;
  /**
   * Thursday is a normal day (owner, 23 Dec, daily workers): it ends at the usual time, and leaving after
   * thursdayWorkEnd costs the missed time hour for hour at the permission multiplier, as if a permission was taken.
   * No Thursday time is paid. From THURSDAY_AS_PERMISSION_FROM on; needs the Thursday rule on.
   */
  thursdayLeaveAsPermission?: boolean;
  permittedAbsenceDays: number;
  unpermittedAbsenceDays: number;
  leaveNoticeHours: number;
}

/** An employee's working times for an ordinary day, before any Thursday rule. */
export interface ScheduleTimes {
  start: string;
  end: string;
  /** When overtime starts counting; usually the end. */
  overtimeStart: string;
}

export type ScheduleSource = "custom" | "schedule" | "pay_type" | "shift";

export interface ScheduleCandidates {
  custom?: { start?: string | null; end?: string | null; overtimeStart?: string | null };
  schedule?: { startTime: string; endTime: string; overtimeStart?: string | null } | null;
  payType?: Pick<PayTypeRules, "workStart" | "workEnd" | "overtimeStart"> | null;
  shift?: { startTime: string; endTime: string } | null;
}

const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;
export const isTime = (v: string | null | undefined): v is string => typeof v === "string" && TIME.test(v);

/**
 * The employee's times, in order of precedence: their own custom times, their fixed schedule, their pay
 * type's times, and finally their shift (the legacy setup every employee still has). Null if none is usable.
 */
export function resolveSchedule(c: ScheduleCandidates): (ScheduleTimes & { source: ScheduleSource }) | null {
  if (isTime(c.custom?.start) && isTime(c.custom?.end)) {
    return { start: c.custom.start, end: c.custom.end, overtimeStart: isTime(c.custom.overtimeStart) ? c.custom.overtimeStart : c.custom.end, source: "custom" };
  }
  if (c.schedule && isTime(c.schedule.startTime) && isTime(c.schedule.endTime)) {
    const s = c.schedule;
    return { start: s.startTime, end: s.endTime, overtimeStart: isTime(s.overtimeStart) ? s.overtimeStart : s.endTime, source: "schedule" };
  }
  if (c.payType && isTime(c.payType.workStart) && isTime(c.payType.workEnd)) {
    const p = c.payType;
    return { start: p.workStart!, end: p.workEnd!, overtimeStart: isTime(p.overtimeStart) ? p.overtimeStart : p.workEnd!, source: "pay_type" };
  }
  if (c.shift && isTime(c.shift.startTime) && isTime(c.shift.endTime)) {
    return { start: c.shift.startTime, end: c.shift.endTime, overtimeStart: c.shift.endTime, source: "shift" };
  }
  return null;
}

const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** A time of day on a given date, as a local Date; `after` makes it roll to the next day if it's earlier. */
export function at(date: string, hhmm: string, after?: string): Date {
  const day = after && minutesOf(hhmm) <= minutesOf(after) && hhmm !== after ? addDays(date, 1) : date;
  return new Date(`${day}T${hhmm.padStart(5, "0")}:00`);
}

export interface DayTimes {
  start: Date;
  /** The end of the working day — Thursday's shorter end when that rule applies. */
  end: Date;
  overtimeStart: Date;
  /** Thursday only: the stretch between the short end and the usual overtime start. */
  thursdayExtra: { from: Date; to: Date } | null;
  /** Thursday as a normal day: leaving from this time to the end is charged as a permission. */
  thursdayPermissionFrom?: Date;
}

/** The first day of the December 2026 pay month: Thursday as a normal day starts here (owner, 23 Dec). */
export const THURSDAY_AS_PERMISSION_FROM = "2026-11-26";
/** Thursday time counts only past the overtime minimum, then all of it (owner, 23 Dec), from the November 2026 pay month. */
export const THURSDAY_MINIMUM_FROM = "2026-10-26";

/** The day's actual start / end / overtime start, with the Thursday rule applied. */
export function dayTimes(date: string, schedule: ScheduleTimes, rules: PayTypeRules): DayTimes {
  const start = at(date, schedule.start);
  const regularEnd = at(date, schedule.end, schedule.start);
  const overtimeStart = at(date, schedule.overtimeStart, schedule.start);
  if (rules.thursdayRuleEnabled && isTime(rules.thursdayWorkEnd) && weekday(date) === 4) {
    const thursdayEnd = at(date, rules.thursdayWorkEnd, schedule.start);
    if (rules.thursdayLeaveAsPermission && date >= THURSDAY_AS_PERMISSION_FROM) {
      return { start, end: regularEnd, overtimeStart, thursdayExtra: null, ...(thursdayEnd < regularEnd ? { thursdayPermissionFrom: thursdayEnd } : {}) };
    }
    // a configured Thursday overtime start (only reaches here under the current rules version, see rulesForVersion):
    // time up to it pays the Thursday multiplier, time after it is overtime
    if (isTime(rules.thursdayOvertimeStart) && thursdayEnd <= regularEnd) {
      const thursdayOvertime = at(date, rules.thursdayOvertimeStart, schedule.start);
      if (thursdayOvertime >= thursdayEnd) {
        return { start, end: thursdayEnd, overtimeStart: thursdayOvertime, thursdayExtra: thursdayEnd < thursdayOvertime ? { from: thursdayEnd, to: thursdayOvertime } : null };
      }
    }
    if (thursdayEnd < regularEnd) {
      return { start, end: thursdayEnd, overtimeStart, thursdayExtra: thursdayEnd < overtimeStart ? { from: thursdayEnd, to: overtimeStart } : null };
    }
  }
  return { start, end: regularEnd, overtimeStart, thursdayExtra: null };
}

/**
 * The rules a day is calculated with, by its pay month's rules version. Before version 2 the Thursday overtime start
 * does not exist, so a month opened earlier gets exactly the rules it always had.
 */
export function rulesForVersion(rules: PayTypeRules, rulesVersion: number): PayTypeRules {
  return rulesVersion >= 2 || !rules.thursdayOvertimeStart ? rules : { ...rules, thursdayOvertimeStart: null };
}

export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** A day's pay: the salary over the pay type's divisor, or a daily worker's own day rate when set. */
export function dayRate(rules: Pick<PayTypeRules, "basis" | "dayDivisor">, pay: { basicSalary: number; dailyRate?: number | null }): number {
  if (rules.basis === "daily" && pay.dailyRate && pay.dailyRate > 0) return pay.dailyRate;
  return rules.dayDivisor > 0 ? pay.basicSalary / rules.dayDivisor : 0;
}

/** The daily break nobody is paid for (owner, 12 Dec): it comes off everyone's working hours. */
export const UNPAID_BREAK_MINUTES = 30;
/** The first day of the November 2026 pay month (owner, 22 Dec: November too). October and earlier are calculated as they always were. */
export const UNPAID_BREAK_FROM = "2026-10-26";

/**
 * Hours a day's pay covers: the pay type's own number, or the schedule's start → overtime start less the break.
 * `date` is the day being priced; left out means today's rules.
 */
export function paidHoursPerDay(rules: Pick<PayTypeRules, "hoursPerDay">, schedule: ScheduleTimes, date?: string): number {
  if (rules.hoursPerDay && rules.hoursPerDay > 0) return rules.hoursPerDay;
  let span = minutesOf(schedule.overtimeStart) - minutesOf(schedule.start);
  if (span <= 0) span += 24 * 60;
  const unpaid = !date || date >= UNPAID_BREAK_FROM ? UNPAID_BREAK_MINUTES : 0;
  return (span > unpaid ? span - unpaid : span) / 60;
}

export function hourlyRate(rules: PayTypeRules, schedule: ScheduleTimes, pay: { basicSalary: number; dailyRate?: number | null }, date?: string): number {
  const hours = paidHoursPerDay(rules, schedule, date);
  return hours > 0 ? dayRate(rules, pay) / hours : 0;
}

/** Overtime that counts: nothing under the minimum, then whole steps only (60 = whole hours). */
export function countedOvertimeMinutes(rawMinutes: number, rules: Pick<PayTypeRules, "overtimeMinimumMinutes" | "overtimeStepMinutes">): number {
  if (rawMinutes <= 0 || rawMinutes < rules.overtimeMinimumMinutes) return 0;
  const step = rules.overtimeStepMinutes > 0 ? rules.overtimeStepMinutes : 1;
  return Math.floor(rawMinutes / step + 1e-9) * step;
}

export type DayKind = "workday" | "weekly_off" | "holiday";

export type PayItemKind = "late" | "permission" | "unauthorized_exit" | "permission_overrun" | "overtime" | "friday" | "holiday" | "thursday_extra";

export interface PayItem {
  kind: PayItemKind;
  direction: "deduction" | "addition";
  /** The time it is about, in minutes (late minutes, missed minutes, counted overtime minutes…). */
  minutes: number;
  multiplier: number;
  /** minutes / 60 × multiplier: the hours of pay it is worth. */
  payHours: number;
  /** In EGP, rounded to the pound like every other amount in the system. */
  amount: number;
}

export interface DayPayInput {
  date: string;
  kind: DayKind;
  schedule: ScheduleTimes;
  rules: PayTypeRules;
  /** overtimeEligible defaults to true — an employee record from before this setting existed. */
  pay: { basicSalary: number; dailyRate?: number | null; overtimeEligible?: boolean };
  actualIn: Date | null;
  actualOut: Date | null;
  /** An approved permission to leave for the rest of the day. */
  hasPermission: boolean;
  /** A timed Mission's window that day, if any: minutes inside it are not late/exit-charged (owner spec) —
   * only the minutes the window doesn't reach still count under the normal rules. */
  missionWindow?: { start: Date; end: Date | null } | null;
  /**
   * The day's punches and its approved permissions that have a time, for the exits in the middle of the day
   * (see mid-day-exits.ts). Left out, the day is charged exactly as before.
   */
  midDay?: {
    punches: DayPunch[];
    permissions: { id: string; startTime: string; durationMinutes: number }[];
    /** corrected by HR: their check-in / check-out stand and the punches in between aren't read */
    corrected?: boolean;
  };
}

export interface DayPay {
  times: DayTimes;
  hourlyRate: number;
  /** Time between the punches, in minutes. */
  workedMinutes: number;
  /** Minutes late before the grace, to the second (what a mission explains is already out). */
  lateRawMinutes: number;
  /** Late minutes that count (after any grace), to the second. */
  lateMinutes: number;
  /** Minutes missed before the end of the day. */
  earlyMinutes: number;
  /** Minutes after the overtime start, before rounding, and the part that counts. */
  overtimeRawMinutes: number;
  overtimeCountedMinutes: number;
  items: PayItem[];
  /** The exits in the middle of the day and how the check-out was charged against a timed permission. */
  midDay: MidDayAnalysis | null;
}

const MS_PER_MIN = 60_000;

/**
 * What one day earns and costs. On the weekly day off or a public holiday, every hour worked pays that
 * day's multiplier and nothing is charged. On a working day: lateness per minute (to the second), time
 * missed at the end (at the permission or the unauthorized-exit multiplier), Thursday's extra time at its
 * own rate, and overtime in counted steps. A day with only one punch earns and costs nothing here — HR
 * reviews it first.
 */
export function computeDayPay(input: DayPayInput): DayPay {
  const { rules, schedule, actualIn, actualOut } = input;
  const times = dayTimes(input.date, schedule, rules);
  const hourly = hourlyRate(rules, schedule, input.pay, input.date);
  const items: PayItem[] = [];
  const item = (kind: PayItemKind, direction: PayItem["direction"], minutes: number, multiplier: number) => {
    if (minutes <= 0 || multiplier <= 0) return;
    const payHours = (minutes / 60) * multiplier;
    items.push({ kind, direction, minutes, multiplier, payHours, amount: Math.round(payHours * hourly) });
  };

  const empty: DayPay = { times, hourlyRate: hourly, workedMinutes: 0, lateRawMinutes: 0, lateMinutes: 0, earlyMinutes: 0, overtimeRawMinutes: 0, overtimeCountedMinutes: 0, items, midDay: null };
  if (!actualIn || !actualOut || actualOut <= actualIn) return empty;

  const workedMinutes = (actualOut.getTime() - actualIn.getTime()) / MS_PER_MIN;
  // "له إضافي" off: no addition of any kind — no overtime, no weekly-day-off / holiday work, no Thursday time
  const additions = input.pay.overtimeEligible !== false;

  if (input.kind !== "workday") {
    if (additions) item(input.kind === "holiday" ? "holiday" : "friday", "addition", workedMinutes, input.kind === "holiday" ? rules.holidayMultiplier : rules.fridayMultiplier);
    return { ...empty, workedMinutes };
  }

  // the mission already explains being away for part of that morning — only the minutes it doesn't reach still count
  const rawLate = Math.max(0, (actualIn.getTime() - times.start.getTime()) / MS_PER_MIN - missionOverlapMinutes(times.start, actualIn, input.missionWindow));
  const lateMinutes = rawLate > rules.graceMinutes ? rawLate - rules.graceMinutes : 0;
  item("late", "deduction", lateMinutes, rules.lateMultiplier);

  const earlyMinutes = Math.max(0, (times.end.getTime() - actualOut.getTime()) / MS_PER_MIN);
  // The exits in the middle of the day, and the check-out when a timed permission covers it. Every minute out
  // lands in exactly one item: on a permission, past a temporary one, or without permission. The time out is
  // never overtime, and staying late never makes up for it — overtime below reads only the check-out.
  const midDay = input.midDay
    ? analyzeMidDay({
        punches: input.midDay.punches,
        actualIn,
        actualOut,
        dayEnd: times.end,
        permissions: input.midDay.permissions.map((p) => ({ id: p.id, start: at(input.date, p.startTime, schedule.start), durationMinutes: p.durationMinutes })),
        graceMinutes: rules.graceMinutes,
        corrected: input.midDay.corrected,
        missionWindow: input.missionWindow,
      })
    : null;
  const final = midDay?.finalExit;
  // the check-out: by the timed permission that covers it, else the rule for the rest of the day as before
  let endPermission = final ? final.permissionMinutes : input.hasPermission ? earlyMinutes : 0;
  let endUnauthorized = final ? final.beforeCharged + final.afterMinutes : input.hasPermission ? 0 : earlyMinutes;
  // Thursday as a normal day: the time missed after Thursday's end is charged as if a permission was taken
  if (times.thursdayPermissionFrom && endUnauthorized > 0) {
    const from = Math.max(actualOut.getTime(), times.thursdayPermissionFrom.getTime());
    const covered = Math.min(endUnauthorized, Math.max(0, (times.end.getTime() - from) / MS_PER_MIN));
    endUnauthorized -= covered;
    endPermission += covered;
  }
  item("permission", "deduction", endPermission + (midDay?.totals.permissionMinutes ?? 0), rules.permissionMultiplier);
  item("unauthorized_exit", "deduction", endUnauthorized + (midDay?.totals.unauthorizedCharged ?? 0), rules.unauthorizedExitMultiplier);
  item("permission_overrun", "deduction", midDay?.totals.overrunCharged ?? 0, rules.permissionOverrunMultiplier);

  if (times.thursdayExtra && additions) {
    const from = Math.max(times.thursdayExtra.from.getTime(), actualIn.getTime());
    const to = Math.min(times.thursdayExtra.to.getTime(), actualOut.getTime());
    const minutes = Math.max(0, (to - from) / MS_PER_MIN);
    // like overtime: nothing under the minimum, then all of it
    const counted = input.date >= THURSDAY_MINIMUM_FROM && minutes < rules.overtimeMinimumMinutes ? 0 : minutes;
    item("thursday_extra", "addition", counted, rules.thursdayExtraMultiplier);
  }

  const overtimeFrom = Math.max(times.overtimeStart.getTime(), actualIn.getTime());
  const overtimeRawMinutes = Math.max(0, (actualOut.getTime() - overtimeFrom) / MS_PER_MIN);
  const overtimeCountedMinutes = countedOvertimeMinutes(overtimeRawMinutes, rules);
  // "له إضافي" = لا: the time worked past the overtime start is still tracked (for the day's own
  // display), but the system posts nothing for it. A manual overtime entry is a separate flow
  // entirely (src/lib/actions/overtime.ts) and is never touched by this flag.
  if (additions) item("overtime", "addition", overtimeCountedMinutes, rules.overtimeMultiplier);

  return { times, hourlyRate: hourly, workedMinutes, lateRawMinutes: rawLate, lateMinutes, earlyMinutes, overtimeRawMinutes, overtimeCountedMinutes, items, midDay };
}

export interface LeaveForAbsence {
  type: string;
  createdAt: Date;
}

/**
 * Days of pay a day off costs, by the pay type's rules: a mission or a short permission costs nothing;
 * approved leave asked for `leaveNoticeHours` ahead costs `permittedAbsenceDays`; anything else
 * (no leave, or asked too late) `unpermittedAbsenceDays`.
 */
export function absenceDaysCharged(
  status: string,
  leave: LeaveForAbsence | null,
  dayStart: Date,
  rules: Pick<PayTypeRules, "permittedAbsenceDays" | "unpermittedAbsenceDays" | "leaveNoticeHours">,
  /**
   * Switch (default off, so nothing changes until it is turned on): an excuse that is recorded on the system
   * counts as excused whenever it was recorded, so a retroactive entry on an old date costs the permitted
   * days (1), never the unpermitted ones (2). The notice-hours rule is then not applied.
   */
  options?: { recordedExcuseCountsAnyTime?: boolean; sickAlwaysPermitted?: boolean },
): number {
  if (status === "mission") return 0;
  if (status === "absent") return rules.unpermittedAbsenceDays;
  if (status !== "leave" && status !== "excused_absence") return 0;
  if (!leave) return rules.unpermittedAbsenceDays;
  if (leave.type === "mission" || leave.type === "permission") return 0;
  // «يوم بيوم» (board, 10 Dec) is charged the same way as a sick day or an excused absence: the permitted rate, with no
  // advance-notice rule, however late it was recorded. It takes nothing from the leave balance (leave-balance.ts).
  if (leave.type === "day_by_day") return rules.permittedAbsenceDays;
  // Sick leave needs no advance notice (board rule, Dec 3): filed the same day or the day after, it is always the
  // permitted rate — the late-request 2-day rate never applies to it. Switch, ON by default (Settings); turning it off
  // sends sick days back through the notice rule below.
  if (leave.type === "sick" && (options?.sickAlwaysPermitted ?? true)) return rules.permittedAbsenceDays;
  if (options?.recordedExcuseCountsAnyTime) return rules.permittedAbsenceDays;
  const inTime = leave.createdAt.getTime() <= dayStart.getTime() - rules.leaveNoticeHours * 3_600_000;
  return inTime ? rules.permittedAbsenceDays : rules.unpermittedAbsenceDays;
}

/** "5" / "5,6" → [5] / [5, 6]; anything unreadable is dropped. */
export function parseWeeklyOffDays(value: string | null | undefined): number[] {
  return (value ?? "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
}

/** What kind of day a date is for pay: a public holiday, the weekly day off, or a working day. */
export function dayKind(date: string, weeklyOffDays: readonly number[], holidays: readonly { from: string; to: string }[]): DayKind {
  if (holidays.some((h) => date >= h.from && date <= h.to)) return "holiday";
  if (weeklyOffDays.includes(weekday(date))) return "weekly_off";
  return "workday";
}
