import type { RequestStatus } from "@/lib/types";
import { payPeriodOf, payPeriodRange } from "@/lib/pay-rules";

// Client-safe (the requests page's view imports from here).

/** A pay month as a form value: "2026-12". */
export type PayMonthKey = string;

/**
 * Where an approved advance stands: `waiting` — its month's pay isn't calculated yet; `in_payroll` — inside a calculated
 * or approved month; `paid` — that month is closed; `removed` — the deduction was deleted, nothing will be taken.
 */
export type AdvancePayState = "waiting" | "in_payroll" | "paid" | "removed";

export interface AdvanceRequestRow {
  id: string;
  employeeId: string;
  requestedAmount: number;
  approvedAmount: number | null;
  reason: string;
  status: RequestStatus;
  requestedBy: string;
  decidedBy: string | null;
  decisionNote: string | null;
  /** The pay month it is taken from, read off the deduction itself. Null until approved, or once the deduction is gone. */
  payMonth: PayMonthKey | null;
  payState: AdvancePayState | null;
  /** The month the approval form starts on. Null unless pending. */
  suggestedMonth: PayMonthKey | null;
  createdAt: string;
}

type Month = { year: number; month: number };
type Period = Month & { status: string };

export const payMonthKey = ({ year, month }: Month): PayMonthKey => `${year}-${String(month).padStart(2, "0")}`;

export function parsePayMonth(key: PayMonthKey): Month {
  const [year, month] = key.split("-").map(Number);
  return { year, month };
}

const shift = ({ year, month }: Month, by: number): Month => {
  const index = year * 12 + (month - 1) + by;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
};

/** A month whose pay is approved or closed: a deduction put in it would never be taken. */
export const isMonthLocked = (periods: Period[], key: PayMonthKey) =>
  periods.some((p) => payMonthKey(p) === key && (p.status === "approved" || p.status === "closed"));

/** The months an advance can be taken from: the one before the current pay month up to two after it, less the locked ones. */
export function openPayMonths(periods: Period[], today: string, startDay: number): PayMonthKey[] {
  const current = payPeriodOf(today, startDay);
  return [-1, 0, 1, 2].map((by) => payMonthKey(shift(current, by))).filter((key) => !isMonthLocked(periods, key));
}

/**
 * The pay month an advance belongs to unless the approver says otherwise: the one it was asked for in, or the first one
 * still open after it. Never simply the approval day's: approved on the 29th, that is already the next month's pay.
 */
export function suggestedPayMonth(open: PayMonthKey[], requestedOn: string, startDay: number): PayMonthKey | null {
  const asked = payMonthKey(payPeriodOf(requestedOn, startDay));
  return open.find((key) => key >= asked) ?? open[open.length - 1] ?? null;
}

/** The day a deduction for that pay month is dated: today when it is inside the month, else the month's nearest day. */
export function deductionDayIn(key: PayMonthKey, today: string, startDay: number): string {
  const { year, month } = parsePayMonth(key);
  const { from, to } = payPeriodRange(year, month, startDay);
  return today < from ? from : today > to ? to : today;
}

/** Where an approved advance stands, from the day its deduction is dated (null: the deduction no longer exists). */
export function advancePayState(deductionDay: string | null, periods: Period[], startDay: number): AdvancePayState {
  if (!deductionDay) return "removed";
  const key = payMonthKey(payPeriodOf(deductionDay, startDay));
  const status = periods.find((p) => payMonthKey(p) === key)?.status;
  if (status === "closed") return "paid";
  return status === "calculated" || status === "approved" ? "in_payroll" : "waiting";
}
