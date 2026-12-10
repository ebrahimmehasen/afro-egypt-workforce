import type { DeductionType } from "@/lib/types";

// Client-safe (the deduction dialogs import it) — no Node built-ins.

/**
 * Deduction types that can no longer be chosen for a NEW entry: «الخصم الإداري», «الإذن (المؤقت أو لباقي اليوم)», and
 * «سلفة» — an advance is now a request on /requests, posted only when approved (actions/advance-requests.ts).
 * They stay in the enum, the labels, the payroll sums and every report on purpose, so every record already filed under
 * them still shows and still counts exactly as before — only entering one by hand (or by request) is closed.
 * The system itself still posts `permission` from attendance when an approved permission costs time; that is the pay
 * type's permission multiplier, not a manual entry.
 */
export const RETIRED_DEDUCTION_TYPES: readonly DeductionType[] = ["admin_deduction", "permission", "advance"];

export const isRetiredDeductionType = (type: string): boolean => (RETIRED_DEDUCTION_TYPES as readonly string[]).includes(type);

/** The «new deduction» dropdown: the three attendance types (late, absence, early leave) plus the rest, in that order. */
export const NEW_DEDUCTION_TYPES: DeductionType[] = ["late", "absence", "early_leave", "unauthorized_exit", "penalty", "other"];

/**
 * The edit dropdown. A record that is already filed under a retired type keeps showing it (selected, so saving the
 * amount or reason never silently changes its type), but nobody can switch another record onto one.
 */
export function editDeductionTypes(current: DeductionType): DeductionType[] {
  const base: DeductionType[] = ["late", "permission_overrun", "absence", "early_leave", "unauthorized_exit", "penalty", "other"];
  return isRetiredDeductionType(current) ? [current, ...base] : base;
}

/** Server rule: a retired type is refused unless it is the type the record already has (editing its amount or reason). */
export function retiredTypeRefused(next: string, existing?: string): boolean {
  return isRetiredDeductionType(next) && next !== existing;
}
