// Cleaning the notification history. The rules live in notification-cleanup-rules (pure, shared with the Settings
// screen); the database calls below are server-only. Nothing here deletes anything unless the switch is on AND the
// admin confirmed after seeing the real count and a sample.

import { prisma } from "@/lib/prisma";
import {
  cleanupCutoff,
  clampRetentionDays,
  cutoffFor,
  DEFAULT_NOTIFICATION_SETTINGS,
  SAMPLE_SIZE,
  type CleanupPreview,
  type NotificationCleanupSettings,
} from "@/lib/notification-cleanup-rules";

export * from "@/lib/notification-cleanup-rules";

/** Reads the settings row, falling back to the defaults (switch off, 30 days) when it does not exist yet. */
export async function loadNotificationCleanupSettings(): Promise<NotificationCleanupSettings> {
  const row = await prisma.notificationSettings.findUnique({ where: { id: "singleton" } });
  return {
    bulkDeleteEnabled: row?.bulkDeleteEnabled ?? DEFAULT_NOTIFICATION_SETTINGS.bulkDeleteEnabled,
    retentionDays: clampRetentionDays(row?.retentionDays ?? DEFAULT_NOTIFICATION_SETTINGS.retentionDays),
    deleteThrough: row?.deleteThrough ?? DEFAULT_NOTIFICATION_SETTINGS.deleteThrough,
  };
}

/** What a cleanup would remove right now: the real count and the oldest few rows. Reads only. */
export async function previewNotificationCleanup(settings: NotificationCleanupSettings): Promise<CleanupPreview> {
  const cutoff = cleanupCutoff(settings);
  const where = { eventAt: { lt: cutoff } };
  const [count, rows] = await Promise.all([
    prisma.userNotification.count({ where }),
    prisma.userNotification.findMany({ where, orderBy: { eventAt: "asc" }, take: SAMPLE_SIZE, select: { id: true, title: true, eventAt: true } }),
  ]);
  return { count, sample: rows.map((r) => ({ id: r.id, title: r.title, at: r.eventAt.toISOString() })), cutoff: cutoff.toISOString() };
}

/** Deletes only the notification rows older than the retention window. Returns how many went. */
export async function deleteOldNotifications(settings: NotificationCleanupSettings): Promise<number> {
  const cutoff = cleanupCutoff(settings);
  const res = await prisma.userNotification.deleteMany({ where: { eventAt: { lt: cutoff } } });
  return res.count;
}
