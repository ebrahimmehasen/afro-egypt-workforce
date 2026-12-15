import { getSession } from "@/lib/auth";
import { getNotifications } from "@/lib/notifications";
import { autoResolveHandled, bellNotifications, rememberFeed, unopenedPendingCount, unseenFyiCount } from "@/lib/notification-store";

export const dynamic = "force-dynamic";

/**
 * The bell's feed for the signed-in user (session checked here — /api skips the middleware). The live feed is
 * remembered first, so a notification stays after its source changes; the list is the remembered one. The badge is what
 * he has not opened yet: of the things waiting on him, plus the FYI notifications of the last FYI_BADGE_DAYS days. Every
 * one he opens takes one off, down to zero.
 */
export async function GET() {
  const user = await getSession();
  if (!user) return new Response("unauthorized", { status: 401 });
  const live = await getNotifications(user);
  await rememberFeed(user.id, live.items);
  // a pending thing handled through its own page turns dark in the list by itself
  const waiting = live.items.filter((n) => n.actionable).map((n) => n.id);
  await autoResolveHandled(user.id, new Set(waiting));
  const [items, unopened, fyiUntouched] = await Promise.all([
    bellNotifications(user.id),
    unopenedPendingCount(user.id, waiting),
    unseenFyiCount(user.id),
  ]);
  return Response.json({ items, pendingCount: live.pendingCount, badge: unopened + fyiUntouched }, { headers: { "Cache-Control": "no-store" } });
}
