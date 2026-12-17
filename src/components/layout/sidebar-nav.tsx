"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard, Users, Building2, Clock, Fingerprint, CalendarDays,
  TimerReset, MinusCircle, Wallet, FileBarChart, TrendingUp, History, Settings, ShieldCheck,
  KeyRound, ClipboardCheck, ClipboardList, ScanFace, Camera, Plane, Award, Gift, Bell, Sparkles,
  type LucideIcon,
} from "lucide-react";
import { NAV_ITEMS, navLabel } from "@/lib/i18n/labels";
import { useT } from "@/components/providers/locale-provider";
import { NOTIFICATION_BADGE_EVENT } from "@/components/layout/notification-bell";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
  LayoutDashboard, Users, Building2, Clock, Fingerprint, CalendarDays,
  TimerReset, MinusCircle, Wallet, FileBarChart, TrendingUp, History, Settings, ShieldCheck,
  KeyRound, ClipboardCheck, ClipboardList, ScanFace, Camera, Plane, Award, Gift,
};

export function SidebarNav({ allowedPaths, assistant = false }: { allowedPaths: string[]; assistant?: boolean }) {
  const pathname = usePathname();
  const t = useT();
  const items = NAV_ITEMS.filter((item) => allowedPaths.includes(item.href));
  // every account has its own notifications page: always listed, right after the dashboard, with the bell's count
  const [badge, setBadge] = useState(0);
  useEffect(() => {
    const onBadge = (e: Event) => setBadge(Number((e as CustomEvent<number>).detail) || 0);
    window.addEventListener(NOTIFICATION_BADGE_EVENT, onBadge);
    return () => window.removeEventListener(NOTIFICATION_BADGE_EVENT, onBadge);
  }, []);
  const notificationsActive = pathname === "/notifications" || pathname.startsWith("/notifications/");
  const notificationsLink = (
    <Link
      key="/notifications"
      href="/notifications"
      className={cn(
        "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
        notificationsActive ? "bg-primary/10 text-primary" : "text-ink-600 hover:bg-muted hover:text-foreground",
      )}
    >
      <Bell className={cn("h-[18px] w-[18px] shrink-0", notificationsActive && "text-primary")} />
      <span className="flex-1">{t.notifications.title}</span>
      {badge > 0 && (
        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold leading-none text-primary-foreground" data-testid="sidebar-notification-badge">
          {badge > 9999 ? "9999+" : badge}
        </span>
      )}
    </Link>
  );

  const assistantActive = pathname === "/smart-assistant";
  const assistantLink = assistant && (
    <Link
      key="/smart-assistant"
      href="/smart-assistant"
      className={cn(
        "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
        assistantActive ? "bg-primary/10 text-primary" : "text-ink-600 hover:bg-muted hover:text-foreground",
      )}
    >
      <Sparkles className={cn("h-[18px] w-[18px] shrink-0", assistantActive && "text-primary")} />
      <span>{t.assistant.title}</span>
    </Link>
  );

  return (
    <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3 py-2">
      {items.map((item) => {
        const Icon = ICONS[item.icon];
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        const link = (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-primary/10 text-primary"
                : "text-ink-600 hover:bg-muted hover:text-foreground",
            )}
          >
            <Icon className={cn("h-[18px] w-[18px] shrink-0", active && "text-primary")} />
            <span>{navLabel(item.key, t)}</span>
          </Link>
        );
        return item.href === "/dashboard" ? [link, notificationsLink, assistantLink] : link;
      })}
      {!items.some((item) => item.href === "/dashboard") && notificationsLink}
    </nav>
  );
}
