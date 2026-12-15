"use client";

import Link from "next/link";
import { markNotificationOpened } from "@/components/layout/notification-bell";
import { DATA_CHANGED_EVENT } from "@/components/shared/live-refresh";

/** One row of the notifications page: opening it counts as opened, exactly like a tap in the bell. */
export function NotificationLink({ id, href, actioned, className, children }: { id: string; href: string; actioned: boolean; className?: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={className}
      onClick={() => {
        // the bell (and the sidebar's number) re-reads its count as soon as this one is stamped
        if (!actioned) void markNotificationOpened(id).then(() => window.dispatchEvent(new Event(DATA_CHANGED_EVENT)));
      }}
    >
      {children}
    </Link>
  );
}
