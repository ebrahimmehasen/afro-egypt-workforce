import type { LeaveType } from "@/lib/types";

/**
 * «الإذن» (permission) is no longer filed as a leave (board, 9 Dec): the leave form, the assistant and createLeave all refuse
 * it. Since 15 Dec it is asked for on «الطلبات» instead and decided by the system admin (createPermissionRequest). Nothing is removed from the system: the enum value stays, the rows already saved keep it,
 * still render, and still count exactly as before. (A mid-day exit classified on the attendance page still records its
 * approved timed permission — a separate door, see actions/leaves.ts classifyExit.)
 */
export const RETIRED_LEAVE_TYPES: LeaveType[] = ["permission"];

/** The types a new request may carry, in the order the form lists them. */
export const NEW_LEAVE_TYPES: LeaveType[] = ["annual", "casual", "sick", "day_by_day"];

/** The types an existing leave may be given: the ones offered now, and the one it already has. */
export const editableLeaveTypes = (current: LeaveType): LeaveType[] => (NEW_LEAVE_TYPES.includes(current) ? NEW_LEAVE_TYPES : [current, ...NEW_LEAVE_TYPES]);

export const isRetiredLeaveType = (type: string): boolean => (RETIRED_LEAVE_TYPES as string[]).includes(type);
