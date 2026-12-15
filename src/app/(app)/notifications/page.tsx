import Link from "next/link";
import { NotificationLink } from "@/components/layout/notification-link";
import { requireSession } from "@/lib/auth";
import { getT, getLocale } from "@/lib/i18n";
import { format } from "@/lib/i18n/format";
import { APP_TIME_ZONE, intlLocale } from "@/lib/i18n/format";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { allNotifications } from "@/lib/notification-store";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 50;
const dot = { info: "bg-primary", success: "bg-emerald-500", danger: "bg-destructive" } as const;

/** Every notification of the signed-in account, newest first, including the ones that left the bell. */
export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = await requireSession();
  const t = await getT();
  const locale = await getLocale();
  const raw = Number((await searchParams).page);
  const page = Number.isInteger(raw) && raw >= 1 && raw <= 10000 ? raw : 1;
  const { total, items } = await allNotifications(user.id, page, PAGE_SIZE);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const fmt = new Intl.DateTimeFormat(intlLocale(locale), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: APP_TIME_ZONE });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t.notifications.title} description={`${t.notifications.pageDescription} · ${format(t.notifications.totalCount, { count: total })}`} />
      <Card>
        <CardContent className="p-0">
          {items.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">{t.notifications.empty}</p>
          ) : (
            <ul className="divide-y divide-border">
              {items.map((n) => (
                <li key={n.id} className={cn(n.actioned && "bg-muted/60 opacity-70")}>
                  <NotificationLink id={n.id} href={n.href} actioned={n.actioned} className="flex gap-3 px-4 py-3 hover:bg-muted">
                    <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", dot[n.tone])} />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-sm font-medium leading-snug">{n.title}</span>
                      <span className="text-xs text-muted-foreground">{n.body}</span>
                      <span className="text-[11px] text-muted-foreground/80">{fmt.format(new Date(n.at))}</span>
                    </span>
                    <span className="shrink-0 self-start text-[11px] text-muted-foreground">{n.actioned ? t.notifications.statusDone : t.notifications.statusNew}</span>
                  </NotificationLink>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      {pages > 1 && (
        <div className="flex items-center justify-between">
          {page > 1 ? <Button asChild variant="outline"><Link href={`/notifications?page=${page - 1}`}>{t.notifications.prevPage}</Link></Button> : <span />}
          <span className="text-sm text-muted-foreground">{page} / {pages}</span>
          {page < pages ? <Button asChild variant="outline"><Link href={`/notifications?page=${page + 1}`}>{t.notifications.nextPage}</Link></Button> : <span />}
        </div>
      )}
    </div>
  );
}
