"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import type { AppNotification } from "@/lib/notifications";
import type { StoredNotification } from "@/lib/notification-store";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { APP_TIME_ZONE, intlLocale } from "@/lib/i18n/format";
import { DATA_CHANGED_EVENT } from "@/components/shared/live-refresh";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

type BellFeed = { items: StoredNotification[]; pendingCount: number; badge: number };

/** Fired with the badge count after every load, so the sidebar's «الإشعارات» entry shows the same number without a second fetch. */
export const NOTIFICATION_BADGE_EVENT = "afro:notification-badge";

/** Tells the server a notification was opened. `keepalive`: the tap also leaves the page, which must not cancel it. */
export async function markNotificationOpened(id: string): Promise<void> {
  await fetch("/api/notifications/action", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => undefined);
}

/** Largest number the badge prints; beyond it the badge reads "9999+" (the real total is on the notifications page). */
const BADGE_MAX = 9999;

const toneDot: Record<AppNotification["tone"], string> = {
  info: "bg-primary",
  success: "bg-emerald-500",
  danger: "bg-destructive",
};

/**
 * Real notifications: pending things that need this user's decision plus outcomes of their own requests. Each one
 * counts until it is opened, so the number goes down by one per tap. Refetches on mount, on every live data change, and on locale change.
 */
export function NotificationBell() {
  const t = useT();
  const locale = useLocale();
  const [feed, setFeed] = useState<BellFeed>({ items: [], pendingCount: 0, badge: 0 });
  const [open, setOpen] = useState(false);
  const router = useRouter();

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (res.ok) {
        const next = (await res.json()) as BellFeed;
        setFeed(next);
        window.dispatchEvent(new CustomEvent(NOTIFICATION_BADGE_EVENT, { detail: next.badge }));
      }
    } catch {
      // offline / restarting — keep what we have
    }
  }, []);

  useEffect(() => {
    void load();
    window.addEventListener(DATA_CHANGED_EVENT, load);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, load);
  }, [load, locale]);

  const badge = feed.badge;

  const onOpenChange = (next: boolean) => {
    setOpen(next);
  };

  // tapping a notification marks it done (it turns dark, and leaves the bell 24 hours later) and takes one off the count at
  // once, here and in the sidebar; the reload after it brings the exact number and the next waiting ones
  const markDone = (n: StoredNotification) => {
    if (n.actioned) return;
    const left = Math.max(0, feed.badge - 1);
    setFeed((f) => ({ ...f, badge: left, items: f.items.map((x) => (x.id === n.id ? { ...x, actioned: true, actionedAt: new Date().toISOString() } : x)) }));
    window.dispatchEvent(new CustomEvent(NOTIFICATION_BADGE_EVENT, { detail: left }));
    void markNotificationOpened(n.id).then(load);
  };

  const fmt = (iso: string) =>
    new Intl.DateTimeFormat(intlLocale(locale), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: APP_TIME_ZONE }).format(new Date(iso));

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={t.notifications.title}>
          <Bell className="h-5 w-5" />
          {badge > 0 && (
            <span className={cn(
              "absolute end-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary text-[10px] font-semibold leading-none text-primary-foreground",
              badge > 99 ? "px-1.5" : "px-1",
            )}>
              {badge > BADGE_MAX ? `${BADGE_MAX}+` : badge}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <span className="text-sm font-semibold">{t.notifications.title}</span>
          <Link href="/notifications" onClick={() => setOpen(false)} className="text-xs font-medium text-primary hover:underline">{t.notifications.viewAll}</Link>
        </div>
        {feed.items.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">{t.notifications.empty}</p>
        ) : (
          <ul className="max-h-[min(24rem,60dvh)] divide-y divide-border overflow-y-auto">
            {feed.items.map((n) => (
              // the whole card opens the main link; the inner links keep their own target (a click on one never bubbles here)
              <li
                key={n.id}
                className={cn("cursor-pointer hover:bg-muted", n.actioned && "bg-muted/60 opacity-60")}
                onClick={(e) => {
                  markDone(n);
                  if ((e.target as HTMLElement).closest("a")) return;
                  setOpen(false);
                  router.push(n.href);
                }}
              >
                <Link href={n.href} onClick={() => setOpen(false)} className="flex gap-3 px-4 py-3">
                  <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", toneDot[n.tone])} />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-sm font-medium leading-snug">{n.title}</span>
                    <span className="text-xs text-muted-foreground">{n.body}</span>
                    <span className="text-[11px] text-muted-foreground/80">{fmt(n.at)}</span>
                  </span>
                </Link>
                {n.secondaryHref && (
                  <Link href={n.secondaryHref} onClick={() => setOpen(false)} className="block px-4 pb-3 ps-[26px] text-xs font-medium text-primary hover:underline">
                    {n.secondaryLabel}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
