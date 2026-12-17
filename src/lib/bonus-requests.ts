import type { Allowance, RequestStatus } from "@/lib/types";

// Client-safe (the bonuses page's view imports from here).

export interface BonusRequestRow {
  id: string;
  employeeId: string;
  amount: number;
  year: number;
  month: number;
  reason: string;
  status: RequestStatus;
  /** null for a bonus typed in before bonuses had a page of their own */
  requestedBy: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
  /** the allowance payroll reads; null while waiting, when rejected, and once removed */
  allowanceId: string | null;
  /** approved, then deleted: no longer paid */
  removed: boolean;
}

type StoredRequest = Omit<BonusRequestRow, "removed">;

/** "2026-12": how a pay month is written next to a bonus. */
export const monthKey = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}`;

/**
 * Every bonus there is: the requests, then the bonuses on file that never had one (typed in with the allowances before this
 * page existed), so no bonus that is being paid is missing from the list.
 */
export function bonusRows(requests: StoredRequest[], allowances: Allowance[]): BonusRequestRow[] {
  const bonuses = allowances.filter((a) => a.type === "bonus");
  const onFile = new Set(bonuses.map((a) => a.id));
  const requested = new Set(requests.map((r) => r.allowanceId));
  return [
    ...requests.map((r) => {
      const live = r.allowanceId !== null && onFile.has(r.allowanceId);
      return {
        id: r.id,
        employeeId: r.employeeId,
        amount: r.amount,
        year: r.year,
        month: r.month,
        reason: r.reason,
        status: r.status,
        requestedBy: r.requestedBy,
        decidedBy: r.decidedBy,
        decisionNote: r.decisionNote,
        allowanceId: live ? r.allowanceId : null,
        removed: r.status === "approved" && !live,
      };
    }),
    ...bonuses
      .filter((a) => !requested.has(a.id))
      .map((a) => ({
        id: a.id,
        employeeId: a.employeeId,
        amount: a.amount,
        year: a.effectiveYear ?? 0,
        month: a.effectiveMonth ?? 0,
        reason: a.notes ?? "",
        status: "approved" as const,
        requestedBy: null,
        decidedBy: null,
        decisionNote: null,
        allowanceId: a.id,
        removed: false,
      })),
  ];
}
