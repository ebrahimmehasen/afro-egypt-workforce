import type { RequestStatus } from "@/lib/types";

// Client-safe (the requests page's view imports the type).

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
  /** yyyy-MM-dd */
  deductionDate: string | null;
  createdAt: string;
}
