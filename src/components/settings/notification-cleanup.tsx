"use client";

import { useActionState } from "react";
import { BellOff } from "lucide-react";
import { useLocale } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useActionFeedback } from "@/hooks/use-action-feedback";
import {
  deleteOldNotificationsAction,
  previewNotificationCleanupAction,
  saveNotificationCleanupSettings,
} from "@/lib/actions/notification-settings";
import type { NotificationCleanupSettings } from "@/lib/notification-cleanup-rules";

/** Settings: the notification cleanup. The switch is off by default, and even when it is on the delete needs the real
 *  count, a sample and the admin's own confirmation. */
export function NotificationCleanupSection({ settings, canManage }: { settings: NotificationCleanupSettings; canManage: boolean }) {
  const ar = useLocale() !== "en";
  const tr = (a: string, e: string) => (ar ? a : e);
  const [saveState, save] = useActionState(saveNotificationCleanupSettings, {});
  const [previewState, preview] = useActionState(previewNotificationCleanupAction, {});
  const [deleteState, remove] = useActionState(deleteOldNotificationsAction, {});
  useActionFeedback(saveState);
  useActionFeedback(deleteState);
  const found = previewState.preview;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><BellOff className="h-5 w-5 text-primary" />{tr("حذف الإشعارات القديمة", "Delete old notifications")}</CardTitle>
        <CardDescription>
          {tr(
            "مقفول افتراضيًا: مفيش أي حذف ومفيش أي زر. لما يتفتح، بنعرض العدد الحقيقي وعينة صغيرة الأول، وأنت توافق، وبعدها يتمسح الإشعارات القديمة بس — من غير لمس أي سجل تاني.",
            "Off by default: nothing is deleted and no button shows. When on, the real count and a small sample are shown first, you confirm, and only then are the old notifications removed - nothing else is touched.",
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <form action={save} className="flex flex-col gap-4">
          <fieldset disabled={!canManage} className="flex flex-col gap-4">
            <label className="flex items-start gap-2 text-sm">
              <Switch name="bulkDeleteEnabled" defaultChecked={settings.bulkDeleteEnabled} />
              <span>
                {tr("السماح بحذف الإشعارات القديمة", "Allow deleting old notifications")}
                <span className="block text-xs text-muted-foreground">
                  {tr("مقفول افتراضيًا. حتى وهو مفتوح، الحذف مبيحصلش لوحده: لازم معاينة العدد والعينة والموافقة.", "Off by default. Even when on, a delete never runs by itself: it needs the preview, the count and your confirmation.")}
                </span>
              </span>
            </label>
            <div className="max-w-xs">
              <label className="flex flex-col gap-1 text-sm">
                {tr("احذف الإشعارات لحد يوم (اليوم ده مشمول)", "Delete notifications through this day (the day is included)")}
                <Input name="deleteThrough" type="date" defaultValue={settings.deleteThrough ?? ""} required />
                <span className="text-xs text-muted-foreground">
                  {tr("أي إشعار قبل اليوم اللي بعده هو اللي بيتحسب. الافتراضي ٢٩ نوفمبر ٢٠٢٦.", "Anything before the next day is what counts. Default: 29 Nov 2026.")}
                </span>
              </label>
            </div>
          </fieldset>
          {canManage && <div><Button type="submit">{tr("حفظ", "Save")}</Button></div>}
        </form>

        {settings.bulkDeleteEnabled && canManage && (
          <div className="flex flex-col gap-3 border-t border-border pt-4">
            <form action={preview}><Button type="submit" variant="outline">{tr("معاينة العدد والعينة", "Preview the count and a sample")}</Button></form>
            {found && (
              <div className="flex flex-col gap-2 text-sm" data-testid="cleanup-preview">
                <p>{tr(`عدد الإشعارات لحد ${settings.deleteThrough ?? ""} (مشمول): ${found.count}`, `Notifications through ${settings.deleteThrough ?? ""} (inclusive): ${found.count}`)}</p>
                {found.sample.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold">{tr("أقدم عينة (أول 5):", "Oldest few (first 5):")}</p>
                    <ul className="mt-1 list-disc ps-5 text-xs text-muted-foreground">
                      {found.sample.map((s) => (
                        <li key={s.id}>{s.title} — {s.at.slice(0, 10)}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {found.count > 0 && (
                  <form action={remove} className="flex flex-col gap-2">
                    <input type="hidden" name="confirm" value="yes" />
                    <label className="flex items-start gap-2 text-xs">
                      <input type="checkbox" required className="mt-0.5" />
                      <span>{tr("أنا راجع العدد والعينة وموافق على حذف الإشعارات القديمة بس", "I have seen the count and the sample, and I agree to delete only the old notifications")}</span>
                    </label>
                    <div><Button type="submit" variant="destructive">{tr("احذف الإشعارات القديمة", "Delete old notifications")}</Button></div>
                  </form>
                )}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
