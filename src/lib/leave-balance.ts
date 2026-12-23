// Annual-leave balance, and which absent days it pays for. Pure: no I/O, no clock of its own, and nothing is
// stored — everything is worked out on every read from the hire date, the employee's leaves and the days they
// were absent, so there is no balance column to drift and no job that has to run on the 1st of the month.
//
// All arithmetic is in QUARTER-DAYS (whole numbers), because 21 days a year is 1.75 days = 7 quarter-days a month
// and adding fractions of a day in floating point drifts (twelve months must come to exactly 21 days = 84
// units). Days appear only at the edge, in `unitsToDays`.
//
// The rules:
// (annual leave: Labour Law 14 of 2025, as the owner asked on 17 Dec 2026)
//  - Nothing until the employee has completed 6 months from the hire date. That day the whole first-year
//    entitlement (15 days) is added at once, to be used until 31 December of the same year.
//  - From the next 1 January: 21 days a year, 1.75 added on the 1st of every month.
//  - 30 days a year instead of 21 from the 50th birthday, or from 10 years after the hire date. In the first year
//    that is by the months served (15 at 6 months, 2.5 more for each month after), never under the 15 days.
//  - The balance resets on 1 January.
//  - ANY day of absence takes a whole day from the balance first, oldest first, while a whole day is left; once
//    the balance is used up the day is charged to pay by the pay type's absence table instead.
//  - A leave counts its working days plus a weekly day off (Friday) that falls between two of its working days
//    (Thursday → Saturday is 3 days). Public holidays are never counted.
//  - Casual leave: at most 7 days a year and 2 days in a row (see checkCasualLeaveCap).

/** One day, in the integer unit the balance is kept in. */
export const UNITS_PER_DAY = 4;
/** What one month adds from the second year on: 1.75 days. The default annualDaysPerYear (21) * UNITS_PER_DAY / 12 = 7, exactly. */
export const MONTHLY_ACCRUAL_UNITS = 7;
/** No entitlement until the employee has completed this many months from the hire date. */
export const ELIGIBILITY_MONTHS = 6;
/** An annual leave must be requested at least this long before its first day. */
export const NOTICE_HOURS = 48;
/** 21 days a year from the year after the 6 months are completed — the Settings default for annualDaysPerYear. */
export const DEFAULT_ANNUAL_DAYS_PER_YEAR = 21;
/** 7 days of it may be casual (Labour Law 14 of 2025; it was 6) — the Settings default for casualDaysPerYear. */
export const DEFAULT_CASUAL_DAYS_PER_YEAR = 7;
/** Casual leave may not be taken for more than this many days in a row (the same law). */
export const MAX_CASUAL_DAYS_IN_A_ROW = 2;
/** The first entitlement, from the day the 6 months are completed to 31 December — the Settings default for firstYearLeaveDays. */
export const DEFAULT_FIRST_YEAR_LEAVE_DAYS = 15;
/** From age 50, or after 10 years of service — the Settings default for seniorLeaveDays. */
export const DEFAULT_SENIOR_LEAVE_DAYS = 30;
export const SENIOR_AGE = 50;
export const SENIOR_SERVICE_YEARS = 10;

/** How much leave an employee gets. Everything is optional: what is left out is the law's default. */
export interface AccrualRule {
  /** The whole year's entitlement from the second year on, in quarter-days (see annualAccrualUnitsFor). */
  annualUnits?: number;
  eligibilityMonths?: number;
  /** The same for the first year, and for an employee past 50 or with 10 years of service. */
  firstYearUnits?: number;
  seniorUnits?: number;
  /** yyyy-MM-dd; unknown = the age rule can't apply */
  birthDate?: string | null;
}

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

/** Whole months from the hire date to `asOf`. */
function monthsServed(hireDate: string, asOf: string): number {
  const from = parts(hireDate);
  const to = parts(asOf);
  const months = (to.y - from.y) * 12 + to.m - from.m;
  return eligibilityDate(hireDate, months) <= asOf ? months : months - 1;
}

/** Past the 50th birthday, or 10 years after the hire date, by `asOf`: the higher entitlement. */
export function isSenior(hireDate: string, birthDate: string | null | undefined, asOf: string): boolean {
  return eligibilityDate(hireDate, SENIOR_SERVICE_YEARS * 12) <= asOf || (!!birthDate && eligibilityDate(birthDate, SENIOR_AGE * 12) <= asOf);
}

/**
 * Quarter-days accrued in the calendar year of `asOf`, up to and including `asOf`; starts over every January.
 *
 * The year the 6 months are completed in: the whole first-year entitlement, from that very day (a senior gets the
 * higher entitlement in proportion to the months served, when that is more). Every later year:
 * the WHOLE YEAR's entitlement (`annualUnits`) a month at a time, on the 1st. The month's cumulative total is
 * `floor(annualUnits * month / 12)`, so any remainder from a non-multiple-of-3 annualDaysPerYear is picked up as
 * the year goes on, and December always lands on exactly `annualUnits` — never a day short or over. With the
 * default 84 units (21 days) every month is exactly 7 units.
 */
export function accruedUnits(hireDate: string, asOf: string, rule: AccrualRule = {}): number {
  const eligibleOn = eligibilityDate(hireDate, rule.eligibilityMonths);
  if (asOf < eligibleOn) return 0;
  const { y: year, m: month } = parts(asOf);
  const senior = isSenior(hireDate, rule.birthDate, asOf) ? (rule.seniorUnits ?? annualAccrualUnitsFor(DEFAULT_SENIOR_LEAVE_DAYS)) : 0;
  if (parts(eligibleOn).y === year) {
    const firstYear = rule.firstYearUnits ?? annualAccrualUnitsFor(DEFAULT_FIRST_YEAR_LEAVE_DAYS);
    return Math.max(firstYear, Math.floor((senior * Math.min(12, monthsServed(hireDate, asOf))) / 12));
  }
  return Math.floor((Math.max(senior, rule.annualUnits ?? MONTHLY_ACCRUAL_UNITS * 12) * month) / 12);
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
export function leaveCharges(input: AccrualRule & {
  hireDate: string;
  leaves: BalanceLeave[];
  /** days recorded absent (no approved leave), yyyy-MM-dd */
  absentDays: string[];
  year: number;
  upTo: string;
  kindOf?: DayKindOf;
  /** Whole days earned by a rotating weekly off, usable from the start (see earnedOffDays). */
  earnedOffDays?: number;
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
      accruedUnits(input.hireDate, day, input) + (input.earnedOffDays ?? 0) * UNITS_PER_DAY - consumed >=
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
 * Rotating weekly off (security): the weekly day off itself. In each Saturday-to-Friday week from `from` to
 * `upTo`, the first day he did not work and no approved leave covers is that week's day off: it is neither an
 * absence to charge nor a day taken from the balance. A day with no record at all counts as not worked (no one is
 * marked absent on Friday, so a Friday off has no row). Later days off in the same week are ordinary absences.
 */
export function rotatingRestDays(input: {
  from: string;
  upTo: string;
  leaves: BalanceLeave[];
  attendance: { date: string; status: string }[];
  /** days that are off for another reason (an official holiday he gets off): never his weekly day off */
  isOtherDayOff?: (day: string) => boolean;
}): Set<string> {
  const rest = new Set<string>();
  if (input.upTo < input.from) return rest;
  const worked = new Set(input.attendance.filter((a) => WORKED_STATUSES.includes(a.status)).map((a) => a.date));
  const onLeave = new Set<string>();
  for (const l of input.leaves) {
    if (l.status !== "approved") continue;
    for (const d of calendarDays(l.from, l.to)) onLeave.add(d);
  }
  const weeksDone = new Set<string>();
  for (const d of calendarDays(input.from, input.upTo)) {
    const date = new Date(`${d}T00:00:00Z`);
    // the Saturday that opens this day's week (Saturday = 6)
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 1) % 7));
    const week = date.toISOString().slice(0, 10);
    if (weeksDone.has(week) || worked.has(d) || onLeave.has(d) || input.isOtherDayOff?.(d)) continue;
    rest.add(d);
    weeksDone.add(week);
  }
  return rest;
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
  /** The day the 6 months are completed: the first entitlement is added that day. */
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
export function annualLeaveBalance(input: AccrualRule & {
  hireDate: string;
  leaves: BalanceLeave[];
  absentDays?: string[];
  asOf: string;
  kindOf?: DayKindOf;
  /** Whole days earned by a rotating-weekly-off employee (see earnedOffDays); added to what has accrued. */
  earnedOffDays?: number;
  /** Switch (default ON): an excused absence takes no unit from the balance. */
  excusedNotFromBalance?: boolean;
}): LeaveBalance {
  const { hireDate, leaves, asOf } = input;
  const kindOf = input.kindOf ?? everyDayWorks;
  const year = parts(asOf).y;
  const accrued = accruedUnits(hireDate, asOf, input) + (input.earnedOffDays ?? 0) * UNITS_PER_DAY;

  const settled = leaveCharges({
    ...input,
    leaves,
    absentDays: input.absentDays ?? [],
    year,
    upTo: asOf,
    kindOf,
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
export function startOfDayLocal(day: string): number {
  const { y, m, d } = parts(day);
  return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
}

/**
 * Whether a leave is asked for early enough: its first day starts at least `hours` after it was filed (`noticeFrom`,
 * or now). The annual leave's rule, also used for «يوم بيوم» (owner, 23 Dec 2026).
 */
export function hasLeaveNotice(from: string, now: Date, hours: number = NOTICE_HOURS, noticeFrom?: Date): boolean {
  return startOfDayLocal(from) - (noticeFrom ?? now).getTime() >= hours * 3_600_000;
}

/**
 * Decides whether an annual-leave request may be filed, and how it will be paid for. `days` is what was asked
 * for; callers pass the charged days of the range, but a fractional or non-positive number is refused here (only
 * whole days can be taken). A request bigger than the balance is accepted: the balance covers what it can and
 * the rest is charged to pay.
 */
export function checkAnnualLeaveRequest(input: AccrualRule & {
  hireDate: string;
  leaves: BalanceLeave[];
  absentDays?: string[];
  from: string;
  to: string;
  now: Date;
  days?: number;
  kindOf?: DayKindOf;
  earnedOffDays?: number;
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
    firstYearUnits: input.firstYearUnits,
    seniorUnits: input.seniorUnits,
    birthDate: input.birthDate,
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

/** A casual-leave request against its two limits. `takenDays`: the year's other casual days. */
export type CasualCapCheck =
  | { ok: true; days: number; takenDays: number }
  | { ok: false; reason: "year"; days: number; takenDays: number; capDays: number }
  | { ok: false; reason: "in_a_row"; days: number; capDays: number };

/**
 * Whether a casual-leave request stays within the law's two limits: `casualDaysPerYear` in one calendar year, and
 * MAX_CASUAL_DAYS_IN_A_ROW days in a row, counted as the balance counts them (Thursday → Saturday is 3). The
 * employee's other casual leaves count, pending or approved (a rejected one doesn't), so two requests back to back are one run; a day off between two of them doesn't break
 * it. Settings switch `casualCapEnabled` (on by default): off, neither limit applies.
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
  const requested = chargedLeaveDays(input.from, input.to, kindOf).map((d) => d.day);
  const days = requested.length;
  if (!input.capEnabled || days === 0) return { ok: true, days, takenDays: 0 };

  const taken = new Set(
    input.leaves.filter((l) => l.type === "casual" && l.status !== "rejected").flatMap((l) => chargedLeaveDays(l.from, l.to, kindOf).map((d) => d.day)),
  );
  // a request over New Year is weighed against each year on its own
  const inYear = (list: Iterable<string>, year: string) => [...list].filter((d) => d.startsWith(year)).length;
  for (const year of new Set(requested.map((d) => d.slice(0, 5)))) {
    const takenDays = inYear(taken, year);
    const asked = inYear(requested, year);
    if (takenDays + asked > input.casualDaysPerYear) return { ok: false, reason: "year", days: asked, takenDays, capDays: input.casualDaysPerYear };
  }

  const run = days + casualRun(taken, requested[0], -1, kindOf) + casualRun(taken, requested[days - 1], 1, kindOf);
  if (run > MAX_CASUAL_DAYS_IN_A_ROW) return { ok: false, reason: "in_a_row", days: run, capDays: MAX_CASUAL_DAYS_IN_A_ROW };
  return { ok: true, days, takenDays: inYear(taken, requested[0].slice(0, 5)) };
}

/** How many casual days follow `day` without a break, going forward (1) or back (-1) and stepping over days off. */
function casualRun(casual: Set<string>, day: string, step: 1 | -1, kindOf: DayKindOf): number {
  let count = 0;
  for (let t = Date.parse(`${day}T00:00:00Z`) + step * DAY_MS, left = casual.size; left > 0; t += step * DAY_MS) {
    const next = new Date(t).toISOString().slice(0, 10);
    if (casual.has(next)) {
      count++;
      left--;
    } else if (kindOf(next) === "workday") break;
  }
  return count;
}
