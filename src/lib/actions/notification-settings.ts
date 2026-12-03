"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { recordChange } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { ActionState } from "@/hooks/use-action-feedback";
import { validDay } from "@/lib/today";
import {
  cleanupGuard,
  deleteOldNotifications,
  loadNotificationCleanupSettings,
  previewNotificationCleanup,
  type CleanupPreview,
} from "@/lib/notification-cleanup";

// Cleaning the notification history. Admin only. The switch is off by default and the delete action refuses to run
// while it is off, or before the admin has seen the real count and confirmed. Only UserNotification rows are touched:
// attendance, leave, payroll, audit and everything else stay exactly as they are.

const MODULE = "Notifications";

async function adminOnly() {
  const t = await getT();
  const user = await getSession();
  if (!user || user.role !== "admin") return { t, user: null, error: t.validation.notAllowed };
  return { t, user, error: null };
}

const settingsSchema = z.object({
  bulkDeleteEnabled: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
  // the last day the cleanup may remove, as a real yyyy-MM-dd day
  deleteThrough: z.string().refine((v) => validDay(v) !== null, { message: "invalid_day" }),
});

export async function saveNotificationCleanupSettings(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { t, user, error } = await adminOnly();
  if (error || !user) return { error };
  const parsed = settingsSchema.safeParse({
    bulkDeleteEnabled: formData.get("bulkDeleteEnabled"),
    deleteThrough: formData.get("deleteThrough"),
  });
  if (!parsed.success) return { error: t.validation.invalidData, fields: ["deleteThrough"] };
  const bulkDeleteEnabled = parsed.data.bulkDeleteEnabled;
  const deleteThrough = validDay(parsed.data.deleteThrough);
  if (!deleteThrough) return { error: t.validation.invalidData, fields: ["deleteThrough"] };

  const before = await prisma.notificationSettings.findUnique({ where: { id: "singleton" } });
  await recordChange(
    {
      module: MODULE,
      action: "Edit notification cleanup settings",
      oldValue: `${before?.bulkDeleteEnabled ? "on" : "off"}, through ${before?.deleteThrough ?? "-"}`,
      newValue: `${bulkDeleteEnabled ? "on" : "off"}, through ${deleteThrough}`,
    },
    (tx) =>
      tx.notificationSettings.upsert({
        where: { id: "singleton" },
        update: { bulkDeleteEnabled, deleteThrough },
        create: { id: "singleton", bulkDeleteEnabled, deleteThrough },
      }),
  );
  revalidatePath("/settings");
  revalidatePath("/notifications");
  return { success: true, message: t.notifications.cleanupSaved };
}

export type CleanupPreviewState = ActionState & { preview?: CleanupPreview };

/** Reads the real count and a small sample of what a cleanup would remove. Never deletes. */
export async function previewNotificationCleanupAction(_prev: CleanupPreviewState, _formData: FormData): Promise<CleanupPreviewState> {
  const { t, user, error } = await adminOnly();
  if (error || !user) return { error };
  const settings = await loadNotificationCleanupSettings();
  const guard = cleanupGuard({ enabled: settings.bulkDeleteEnabled, confirmed: false });
  if (!guard.ok && guard.reason === "off") return { error: t.notifications.cleanupOff };
  const preview = await previewNotificationCleanup(settings);
  return { preview };
}

/** Deletes the old rows, only with the switch on and the admin's confirmation after the preview. */
export async function deleteOldNotificationsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { t, user, error } = await adminOnly();
  if (error || !user) return { error };
  const settings = await loadNotificationCleanupSettings();
  const guard = cleanupGuard({ enabled: settings.bulkDeleteEnabled, confirmed: formData.get("confirm") === "yes" });
  if (!guard.ok) return { error: guard.reason === "off" ? t.notifications.cleanupOff : t.notifications.cleanupNotConfirmed };

  const preview = await previewNotificationCleanup(settings);
  if (preview.count === 0) return { message: t.notifications.cleanupNothing };

  const deleted = await deleteOldNotifications(settings);
  await recordChange(
    {
      module: MODULE,
      action: "Delete old notifications",
      oldValue: `${preview.count} through ${settings.deleteThrough ?? "-"}`,
      newValue: `${deleted} deleted`,
    },
    async () => null,
  );
  revalidatePath("/notifications");
  revalidatePath("/settings");
  return { success: true, message: t.notifications.cleanupDeleted.replace("{count}", String(deleted)) };
}
