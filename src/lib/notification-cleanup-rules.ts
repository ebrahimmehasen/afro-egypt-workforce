// The pure rules behind the notification cleanup: how old is old, and whether a cleanup may run at all. Kept apart
// from the database calls so the Settings screen (a client component) can import the limits and the types without
// pulling the server-only database client into the browser bundle.

export const DEFAULT_RETENTION_DAYS = 30;
export const MIN_RETENTION_DAYS = 7;
export const MAX_RETENTION_DAYS = 3650;
/** How many old rows the preview shows before anything is deleted. */
export const SAMPLE_SIZE = 5;

export interface NotificationCleanupSettings {
  bulkDeleteEnabled: boolean;
  retentionDays: number;
  /** Last calendar day (yyyy-MM-dd) whose notifications the cleanup may remove; null falls back to retentionDays. */
  deleteThrough: string | null;
}

/** The board's cutoff (Dec 3): clean through 29 Nov 2026 inclusive. */
export const DEFAULT_DELETE_THROUGH = "2026-11-29";

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationCleanupSettings = {
  bulkDeleteEnabled: false,
  retentionDays: DEFAULT_RETENTION_DAYS,
  deleteThrough: DEFAULT_DELETE_THROUGH,
};

/** Keeps a saved value usable: a whole number of days inside the allowed range. */
export function clampRetentionDays(days: number): number {
  if (!Number.isFinite(days)) return DEFAULT_RETENTION_DAYS;
  return Math.min(MAX_RETENTION_DAYS, Math.max(MIN_RETENTION_DAYS, Math.round(days)));
}

/** Everything recorded before this moment counts as old enough to clean. */
export function cutoffFor(retentionDays: number, now: Date = new Date()): Date {
  return new Date(now.getTime() - clampRetentionDays(retentionDays) * 24 * 60 * 60 * 1000);
}

/**
 * The moment everything before it counts as old. An explicit "clean through" day wins: it ends at local midnight after
 * that day, so the day itself is included and the next day is not. Without one, the retention window is used.
 */
export function cleanupCutoff(settings: { retentionDays: number; deleteThrough?: string | null }, now: Date = new Date()): Date {
  const day = settings.deleteThrough;
  if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
    const next = new Date(`${day}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    // local midnight of the next day (the server runs on Egypt time, see today.ts)
    return new Date(`${next.toISOString().slice(0, 10)}T00:00:00`);
  }
  return cutoffFor(settings.retentionDays, now);
}

export type CleanupRefusal = "off" | "not_confirmed";

/** Whether a cleanup may run: the switch must be on and the admin must have confirmed after the preview. */
export function cleanupGuard(input: { enabled: boolean; confirmed: boolean }): { ok: true } | { ok: false; reason: CleanupRefusal } {
  if (!input.enabled) return { ok: false, reason: "off" };
  if (!input.confirmed) return { ok: false, reason: "not_confirmed" };
  return { ok: true };
}

export interface CleanupPreview {
  /** how many rows are older than the retention window */
  count: number;
  /** the oldest few, so an admin can see what would go */
  sample: { id: string; title: string; at: string }[];
  cutoff: string;
}
