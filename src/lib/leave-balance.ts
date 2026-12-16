// Annual-leave balance, and which absent days it pays for. Pure: no I/O, no clock of its own, and nothing is
// stored — everything is worked out on every read from the hire date, the employee's leaves and the days they
// were absent, so there is no balance column to drift and no job that has to run on the 1st of the month.
//
// All arithmetic is in QUARTER-DAYS (whole numbers), because the monthly accrual is 1.75 days = 7 quarter-days
// and adding fractions of a day in floating point drifts (twelve months must come to exactly 21 days = 84
// units). Days appear only at the edge, in `unitsToDays`.
//
// The rules:
//  - Entitlement starts once the employee has completed 6 months from the hire date; 1.75 days are added on the
//    1st of every month from the first 1st on or after that day, and the balance resets on 1 January.
//  - ANY day of absence takes a whole day from the balance first, oldest first, while a whole day is left; once
//    the balance is used up the day is charged to pay by the pay type's absence table instead.
//  - A leave counts its working days plus a weekly day off (Friday) that falls between two of its working days
//    (Thursday → Saturday is 3 days). Public holidays are never counted.

/** One day, in the integer unit the balance is kept in. */
export const UNITS_PER_DAY = 4;
/** What one month adds: 1.75 days. The default annualDaysPerYear (21) * UNITS_PER_DAY / 12 = 7, exactly. */
export const MONTHLY_ACCRUAL_UNITS = 7;
/** No entitlement until the employee has completed this many months from the hire date. */
export const ELIGIBILITY_MONTHS = 6;
/** An annual leave must be requested at least this long before its first day. */
export const NOTICE_HOURS = 48;
/** Board rule: 21 days a year — the Settings default for annualDaysPerYear. */
export const DEFAULT_ANNUAL_DAYS_PER_YEAR = 21;
/** Board rule: 6 of the 21 are casual — the Settings default for casualDaysPerYear. */
export const DEFAULT_CASUAL_DAYS_PER_YEAR = 6;

/**
 * The whole year's entitlement, in quarter-day units, for `annualDaysPerYear` days. Exact: both operands are
 * integers, so this multiplication never has a remainder (unlike dividing by 12 — see accruedUnits below, which
 * is where a non-multiple-of-3 annualDaysPerYear actually needs rounding).
 */
export function annualAccrualUnitsFor(annualDaysPerYear: number): number {
  return annualDaysPerYear * UNITS_PER_DAY;
}

/** What kind of day a date is: the same three kinds the pay rules use. */
export type DayKind = "workday" | "weekly_off" | "holiday";
export type DayKindOf = (day: string) => DayKind;
const everyDayWorks: DayKindOf = () => "workday";

/** Leave types that are a day of absence. A mission or a short permission is not: it costs nothing and takes nothing. */
export const ABSENCE_LEAVE_TYPES = ["annual", "casual", "sick", "unpaid", "excused_absence", "day_by_day"];

/**
 * Absence leave types that are NOT taken from the annual balance (board rule, Dec 2): an excused absence is a day
 * of absence that costs pay (1 day), not entitlement. It still marks the day as spoken for, so an absence record on
 * the same day is never charged to the balance twice.
 */
export const LEAVE_TYPES_NOT_FROM_BALANCE = ["excused_absence"];

/**
 * «يوم بيوم» (board, 10 Dec): a day of absence that costs pay like an excused absence or a sick day, but — unlike the
 * excused absence — no Settings switch can make it draw on the balance: it never does.
 */
export const LEAVE_TYPES_NEVER_FROM_BALANCE = ["day_by_day"];

export type LeaveRequestStatus = "pending" | "approved" | "rejected";

/** What the balance reads off a leave row. */
export interface BalanceLeave {
  type: string;
  status: LeaveRequestStatus;
  /** inclusive, yyyy-MM-dd */
  from: string;
  to: string;
}

const pad = (n: number) => String(n).padStart(2, "0");
const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const parts = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return { y, m, d };
};
const DAY_MS = 86_400_000;

export const unitsToDays = (units: number) => units / UNITS_PER_DAY;

/** Every calendar day of [from, to] inclusive, yyyy-MM-dd; empty when the range is invalid. */
export function calendarDays(from: string, to: string): string[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return [];
  const out: string[] = [];
  for (let t = start; t <= end; t += DAY_MS) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/** The day the employee completes the eligibility period: the hire date plus `eligibilityMonths` calendar months
 * (default 6, Settings → leave accrual; clamped to month end). */
export function eligibilityDate(hireDate: string, eligibilityMonths: number = ELIGIBILITY_MONTHS): string {
  const { y, m, d } = parts(hireDate);
  const total = y * 12 + (m - 1) + eligibilityMonths;
  const ty = Math.floor(total / 12);
  const tm = (total % 12) + 1;
  return `${ty}-${pad(tm)}-${pad(Math.min(d, daysInMonth(ty, tm)))}`;
}

/** The first day accrual is added: the first 1st-of-the-month that falls on or after the eligibility date. */
export function firstAccrualDay(hireDate: string, eligibilityMonths: number = ELIGIBILITY_MONTHS): string {
  const elig = eligibilityDate(hireDate, eligibilityMonths);
  const { y, m, d } = parts(elig);
  if (d === 1) return elig;
  return m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`;
}

/**
 * Quarter-days accrued in the calendar year of `asOf`, up to and including `asOf`. Accrual lands on the 1st of
 * each month from the first accrual day on, and starts over every January: the year being counted begins at its
 * own January or at the first accrual day, whichever is later.
 *
 * `annualUnits` is the WHOLE YEAR's entitlement (annualDaysPerYear * UNITS_PER_DAY — see annualAccrualUnitsFor),
 * not a flat monthly rate: the month's cumulative total is `floor(annualUnits * monthsAccrued / 12)`, so any
 * remainder from a non-multiple-of-3 annualDaysPerYear is picked up a month at a time as the year goes on,
 * and December (monthsAccrued = 12) always lands on exactly `annualUnits` — never a day short or over. With
 * the default annualUnits = 84 (21 days) this divides evenly every month, so every month is exactly 7 units,
 * identical to the old hardcoded MONTHLY_ACCRUAL_UNITS behavior.
 */
export function accruedUnits(
  hireDate: string,
  asOf: string,
  annualUnits: number = MONTHLY_ACCRUAL_UNITS * 12,
  eligibilityMonths: number = ELIGIBILITY_MONTHS,
): number {
  const { y: year, m: month } = parts(asOf);
  const { y: fy, m: fm } = parts(firstAccrualDay(hireDate, eligibilityMonths));
  if (fy > year) return 0;
  const startMonth = fy < year ? 1 : fm;
  if (startMonth > month) return 0;
  const monthsAccrued = month - startMonth + 1;
  return Math.floor((annualUnits * monthsAccrued) / 12);
}

/**
 * The days a leave of [from, to] charges: its working days, plus a weekly day off that sits between two of its
 * working days (a Friday inside Thursday → Saturday). A Friday at either end of the range is not counted, and a
 * public holiday never is.
 */
export function chargedLeaveDays(from: string, to: string, kindOf: DayKindOf = everyDayWorks): { day: string; kind: DayKind }[] {
  const days = calendarDays(from, to).map((day) => ({ day, kind: kindOf(day) }));
  const firstWork = days.findIndex((d) => d.kind === "workday");
  if (firstWork < 0) return [];
  const lastWork = days.map((d) => d.kind).lastIndexOf("workday");
  return days.filter((d, i) => d.kind === "workday" || (d.kind === "weekly_off" && i > firstWork && i < lastWork));
}

/** How many days a request of [from, to] charges (see chargedLeaveDays); 0 when the range is invalid. */
export function requestDays(from: string, to: string, kindOf: DayKindOf = everyDayWorks): number {
  return chargedLeaveDays(from, to, kindOf).length;
}

/** What happens to one charged day of absence. */
export interface DayCharge {
  /** A whole day of balance was left, so the day comes off the balance and not off pay. */
  coveredByBalance: boolean;
  /** A weekly day off counted only because it sits inside a leave (not a working day). */
  sandwiched: boolean;
}

/**
 * Every day of `year` up to and including `upTo` that is a charged day of absence — the days of approved
 * absence-type leaves (see chargedLeaveDays) and the days recorded absent without one — each with whether the
 * balance paid for it. Days are taken oldest first: each takes a whole day from the balance accrued by then
 * while one is left, and the rest fall to pay.
 */
export function leaveCharges(input: {
  hireDate: string;
  leaves: BalanceLeave[];
  /** days recorded absent (no approved leave), yyyy-MM-dd */
  absentDays: string[];
  year: number;
  upTo: string;
  kindOf?: DayKindOf;
  /** Whole days earned by a rotating weekly off, usable from the start (see earnedOffDays). */
  earnedOffDays?: number;
  /** Settings → leave accrual; default to today's hardcoded values. */
  annualUnits?: number;
  eligibilityMonths?: number;
  /** Switch (default ON): an excused absence takes no unit from the balance. Off = it is drawn from the balance too. */
  excusedNotFromBalance?: boolean;
}): Map<string, DayCharge> {
  const kindOf = input.kindOf ?? everyDayWorks;
  const inYear = (day: string) => day.startsWith(`${input.year}-`) && day <= input.upTo;
  const charged = new Map<string, { sandwiched: boolean; fromBalance: boolean }>();
  for (const l of input.leaves) {
    if (l.status !== "approved" || !ABSENCE_LEAVE_TYPES.includes(l.type)) continue;
    const fromBalance = !LEAVE_TYPES_NEVER_FROM_BALANCE.includes(l.type) && (input.excusedNotFromBalance === false || !LEAVE_TYPES_NOT_FROM_BALANCE.includes(l.type));
    for (const { day, kind } of chargedLeaveDays(l.from, l.to, kindOf)) {
      if (inYear(day)) charged.set(day, { sandwiched: kind === "weekly_off", fromBalance });
    }
  }
  // only a working day can be an absence: a stray "absent" record on a Friday or a holiday takes nothing
  for (const day of input.absentDays) {
    if (inYear(day) && kindOf(day) === "workday" && !charged.has(day)) charged.set(day, { sandwiched: false, fromBalance: true });
  }

  const out = new Map<string, DayCharge>();
  let consumed = 0;
  for (const day of [...charged.keys()].sort()) {
    // a day the balance does not pay for (an excused absence): spoken for, but no unit is taken from the balance
    if (!charged.get(day)!.fromBalance) {
      out.set(day, { coveredByBalance: false, sandwiched: charged.get(day)!.sandwiched });
      continue;
    }
    const covered =
      accruedUnits(input.hireDate, day, input.annualUnits, input.eligibilityMonths) + (input.earnedOffDays ?? 0) * UNITS_PER_DAY - consumed >=
      UNITS_PER_DAY;
    if (covered) consumed += UNITS_PER_DAY;
    out.set(day, { coveredByBalance: covered, sandwiched: charged.get(day)!.sandwiched });
  }
  return out;
}

/**
 * Rotating weekly off (the security shift): one day off a week, on any day, not Friday. Weeks run Saturday to
 * Friday. A COMPLETE week (all 7 days on or before `upTo`) in which the employee took no day off earns 1 day,
 * which is added to the balance. `isOffDay` says whether he was off that day (a weekly off, an approved leave or
 * a recorded absence); the caller decides, this stays pure. Returns the earned whole days in [from, upTo].
 */
export function earnedOffDays(input: { from: string; upTo: string; isOffDay: (day: string) => boolean }): number {
  const all = calendarDays(input.from, input.upTo);
  let earned = 0;
  for (let i = 0; i < all.length; i++) {
    // Saturday = weekday 6
    if (new Date(`${all[i]}T00:00:00Z`).getUTCDay() !== 6) continue;
    const week = all.slice(i, i + 7);
    if (week.length < 7) break;
    if (!week.some((d) => input.isOffDay(d))) earned++;
  }
  return earned;
}

/** Attendance statuses that mean the employee worked that day (anything else, or no record, is a day off). */
const WORKED_STATUSES = ["present", "late", "early_leave", "missing_punch", "mission"];

/**
 * The days a rotating-weekly-off employee has earned in the year of `asOf`: complete Saturday-to-Friday weeks, from
 * the later of 1 January, the hire date and `trackedFrom`, up to `asOf`, in which he took no day off. A day is
 * "off" when an approved leave covers it or there is no worked attendance record for it.
 */
export function rotatingOffCredit(input: {
  hireDate: string;
  asOf: string;
  leaves: BalanceLeave[];
  attendance: { date: string; status: string }[];
  /** the first day attendance records can be trusted (earlier days have no records and are never counted) */
  trackedFrom?: string;
}): number {
  const year = parts(input.asOf).y;
  const from = [`${year}-01-01`, input.hireDate, input.trackedFrom ?? ""].sort().pop()!;
  const worked = new Set(input.attendance.filter((a) => WORKED_STATUSES.includes(a.status)).map((a) => a.date));
  const onLeave = new Set<string>();
  for (const l of input.leaves) {
    if (l.status !== "approved") continue;
    for (const d of calendarDays(l.from, l.to)) onLeave.add(d);
  }
  return earnedOffDays({ from, upTo: input.asOf, isOffDay: (d) => onLeave.has(d) || !worked.has(d) });
}

/**
 * Official-holiday credit for staff who do not get the holiday off (security): every official holiday day in the
 * year of `asOf`, from the later of 1 January, the hire date and `trackedFrom`, up to `asOf`, adds 1 day to the
 * balance. `isHoliday` is the common holiday list as it stands (before any "ignore holidays" switch turns it into a
 * working day). Pure; nothing stored.
 */
export function holidayCredit(input: { hireDate: string; asOf: string; isHoliday: (day: string) => boolean; trackedFrom?: string }): number {
  const year = parts(input.asOf).y;
  const from = [`${year}-01-01`, input.hireDate, input.trackedFrom ?? ""].sort().pop()!;
  return calendarDays(from, input.asOf).filter((d) => input.isHoliday(d)).length;
}

export interface LeaveBalance {
  year: number;
  /** The first day entitlement is added (see firstAccrualDay) and the day the 6 months are completed. */
  firstAccrual: string;
  eligibleOn: string;
  /** Has the employee completed the 6 months by `asOf`? */
  eligible: boolean;
  accruedUnits: number;
  /** Days already taken off the balance plus days of leave still ahead (pending or approved). */
  usedUnits: number;
  /** accrued − used; negative when what is ahead is already more than what has accrued. */
  balanceUnits: number;
  /** In days, for display: 3.5 */
  accruedDays: number;
  usedDays: number;
  balanceDays: number;
  /** What can be requested from the balance: its whole days — the fraction stays in it. */
  availableDays: number;
  /** Days of absence this year that the balance couldn't cover, so they were charged to pay. */
  chargedToPayDays: number;
}

/**
 * The balance of the year containing `asOf` (yyyy-MM-dd). Days up to `asOf` are settled by `leaveCharges`
 * (what the balance paid for); leave days still ahead — pending or approved — are held against it, so several
 * requests can't each count the same days.
 */
export function annualLeaveBalance(input: {
  hireDate: string;
  leaves: BalanceLeave[];
  absentDays?: string[];
  asOf: string;
  kindOf?: DayKindOf;
  /** Whole days earned by a rotating-weekly-off employee (see earnedOffDays); added to what has accrued. */
  earnedOffDays?: number;
  /** Settings → leave accrual; default to today's hardcoded values. */
  annualUnits?: number;
  eligibilityMonths?: number;
  /** Switch (default ON): an excused absence takes no unit from the balance. */
  excusedNotFromBalance?: boolean;
}): LeaveBalance {
  const { hireDate, leaves, asOf } = input;
  const kindOf = input.kindOf ?? everyDayWorks;
  const year = parts(asOf).y;
  const accrued = accruedUnits(hireDate, asOf, input.annualUnits, input.eligibilityMonths) + (input.earnedOffDays ?? 0) * UNITS_PER_DAY;

  const settled = leaveCharges({
    hireDate,
    leaves,
    absentDays: input.absentDays ?? [],
    year,
    upTo: asOf,
    kindOf,
    earnedOffDays: input.earnedOffDays,
    annualUnits: input.annualUnits,
    eligibilityMonths: input.eligibilityMonths,
    excusedNotFromBalance: input.excusedNotFromBalance,
  });
  let covered = 0;
  let toPay = 0;
  for (const c of settled.values()) {
    if (c.coveredByBalance) covered++;
    else toPay++;
  }

  const ahead = new Set<string>();
  for (const l of leaves) {
    if (l.status === "rejected" || !ABSENCE_LEAVE_TYPES.includes(l.type)) continue;
    if (LEAVE_TYPES_NEVER_FROM_BALANCE.includes(l.type)) continue;
    if (LEAVE_TYPES_NOT_FROM_BALANCE.includes(l.type) && input.excusedNotFromBalance !== false) continue;
    for (const { day } of chargedLeaveDays(l.from, l.to, kindOf)) {
      if (day > asOf && day.startsWith(`${year}-`)) ahead.add(day);
    }
  }

  const used = (covered + ahead.size) * UNITS_PER_DAY;
  const balance = accrued - used;
  return {
    year,
    firstAccrual: firstAccrualDay(hireDate, input.eligibilityMonths),
    eligibleOn: eligibilityDate(hireDate, input.eligibilityMonths),
    eligible: eligibilityDate(hireDate, input.eligibilityMonths) <= asOf,
    accruedUnits: accrued,
    usedUnits: used,
    balanceUnits: balance,
    accruedDays: unitsToDays(accrued),
    usedDays: unitsToDays(used),
    balanceDays: unitsToDays(balance),
    availableDays: Math.max(0, Math.floor(balance / UNITS_PER_DAY)),
    chargedToPayDays: toPay,
  };
}

/** Why an annual-leave request is refused. Each maps to its own message. */
export type AnnualLeaveRefusal = "invalid_days" | "no_working_days" | "not_eligible" | "other_year" | "notice";

export type AnnualLeaveCheck =
  | {
      ok: true;
      days: number;
      /** of those days, how many the balance covers today and how many will be charged to pay */
      fromBalance: number;
      fromPay: number;
      balance: LeaveBalance;
    }
  | { ok: false; reason: AnnualLeaveRefusal; balance: LeaveBalance; days: number };

/** The first moment of a leave's first day, in local time (the server runs on factory time). */
function startOfDayLocal(day: string): number {
  const { y, m, d } = parts(day);
  return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
}

/**
 * Decides whether an annual-leave request may be filed, and how it will be paid for. `days` is what was asked
 * for; callers pass the charged days of the range, but a fractional or non-positive number is refused here (only
 * whole days can be taken). A request bigger than the balance is accepted: the balance covers what it can and
 * the rest is charged to pay.
 */
export function checkAnnualLeaveRequest(input: {
  hireDate: string;
  leaves: BalanceLeave[];
  absentDays?: string[];
  from: string;
  to: string;
  now: Date;
  days?: number;
  kindOf?: DayKindOf;
  earnedOffDays?: number;
  /** Settings → leave accrual; default to today's hardcoded values. */
  annualUnits?: number;
  eligibilityMonths?: number;
  annualNoticeHours?: number;
  /** when the request was filed, for an edit of a saved leave; now for a new one */
  noticeFrom?: Date;
}): AnnualLeaveCheck {
  const { hireDate, leaves, from, to, now } = input;
  const kindOf = input.kindOf ?? everyDayWorks;
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const balance = annualLeaveBalance({
    hireDate,
    leaves,
    absentDays: input.absentDays,
    asOf: today,
    kindOf,
    earnedOffDays: input.earnedOffDays,
    annualUnits: input.annualUnits,
    eligibilityMonths: input.eligibilityMonths,
  });
  const days = input.days ?? requestDays(from, to, kindOf);
  const refuse = (reason: AnnualLeaveRefusal): AnnualLeaveCheck => ({ ok: false, reason, balance, days });

  // a range that is nothing but days off / holidays has no day to charge
  if (input.days === undefined && calendarDays(from, to).length > 0 && days === 0) return refuse("no_working_days");
  if (!Number.isInteger(days) || days < 1) return refuse("invalid_days");
  // earned off days (rotating weekly off) can be taken before the 6 months are completed
  if (!balance.eligible && (input.earnedOffDays ?? 0) < 1) return refuse("not_eligible");
  // The balance is one calendar year's and resets on 1 January, so a leave has to sit inside the current year.
  if (parts(from).y !== balance.year || parts(to).y !== balance.year) return refuse("other_year");
  if (startOfDayLocal(from) - (input.noticeFrom ?? now).getTime() < (input.annualNoticeHours ?? NOTICE_HOURS) * 3_600_000) return refuse("notice");
  const fromBalance = Math.min(days, balance.availableDays);
  return { ok: true, days, fromBalance, fromPay: days - fromBalance, balance };
}

/** Why a casual-leave request is refused by the yearly cap switch (off by default — see Settings). */
export type CasualCapCheck =
  | { ok: true; days: number; takenDays: number }
  | { ok: false; days: number; takenDays: number; capDays: number };

/**
 * Whether a casual-leave request stays within the yearly cap (Settings switch `casualCapEnabled`, off by
 * default — casual leave is otherwise unlimited and drawn from the same balance as every other absence type,
 * see leaveCharges). Counts this employee's other casual leaves that are pending or approved in the request's
 * calendar year (a rejected one counts for nothing) plus the days of this request; refuses only when the switch
 * is on and the total would exceed `casualDaysPerYear`.
 */
export function checkCasualLeaveCap(input: {
  leaves: BalanceLeave[];
  from: string;
  to: string;
  kindOf?: DayKindOf;
  capEnabled: boolean;
  casualDaysPerYear: number;
}): CasualCapCheck {
  const kindOf = input.kindOf ?? everyDayWorks;
  const days = requestDays(input.from, input.to, kindOf);
  if (!input.capEnabled) return { ok: true, days, takenDays: 0 };
  const year = parts(input.from).y;
  let takenDays = 0;
  for (const l of input.leaves) {
    if (l.type !== "casual" || l.status === "rejected") continue;
    for (const { day } of chargedLeaveDays(l.from, l.to, kindOf)) {
      if (day.startsWith(`${year}-`)) takenDays++;
    }
  }
  if (takenDays + days > input.casualDaysPerYear) return { ok: false, days, takenDays, capDays: input.casualDaysPerYear };
  return { ok: true, days, takenDays };
}
