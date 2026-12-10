import type { DeductionType } from "@/lib/types";

// Client-safe (the deduction dialogs import it) — no Node built-ins.

/**
 * Deduction types that can no longer be chosen for a NEW entry (board, 9–10 Dec): «التأخير», «الغياب», «الانصراف المبكر»,
 * «الإذن», «الخصم الإداري», and «سلفة» (an advance is now a request on /requests, posted only when approved).
 * They stay in the enum, the labels, the payroll sums and every report on purpose, so every record filed under them still
 * shows and still counts. The system still posts late, absence, early leave and permission itself from attendance: only
 * entering one by hand (or by request) is closed.
 */
export const RETIRED_DEDUCTION_TYPES: readonly DeductionType[] = ["late", "absence", "early_leave", "permission", "admin_deduction", "advance"];

export const isRetiredDeductionType = (type: string): boolean => (RETIRED_DEDUCTION_TYPES as readonly string[]).includes(type);

/** The «new deduction» dropdown. */
export const NEW_DEDUCTION_TYPES: DeductionType[] = ["penalty", "unauthorized_exit", "other"];

/**
 * The edit dropdown. A record that is already filed under a retired type (every late or absence the system posted) keeps
 * showing it, selected, so saving the amount or reason never silently changes its type — but nobody can switch another
 * record onto one.
 */
export function editDeductionTypes(current: DeductionType): DeductionType[] {
  const base: DeductionType[] = ["penalty", "permission_overrun", "unauthorized_exit", "other"];
  return isRetiredDeductionType(current) ? [current, ...base] : base;
}

/** Server rule: a retired type is refused unless it is the type the record already has (editing its amount or reason). */
export function retiredTypeRefused(next: string, existing?: string): boolean {
  return isRetiredDeductionType(next) && next !== existing;
}
