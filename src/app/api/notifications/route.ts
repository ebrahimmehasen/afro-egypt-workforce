import { getSession } from "@/lib/auth";
import { getNotifications } from "@/lib/notifications";
import { autoResolveHandled, bellNotifications, rememberFeed, unseenFyiCount } from "@/lib/notification-store";

export const dynamic = "force-dynamic";

/**
 * The bell's feed for the signed-in user (session checked here — /api skips the middleware). The live feed is
 * remembered first, so a notification stays after its source changes; the list is the remembered one. The badge is
 * the true count: everything waiting on this user (not capped by the list) plus the untouched FYI notifications of the
 * last FYI_BADGE_DAYS days — old ones stay on the notifications page but stop counting.
 */
export async function GET() {
  const user = await getSession();
  if (!user) return new Response("unauthorized", { status: 401 });
  const live = await getNotifications(user);
  await rememberFeed(user.id, live.items);
  // a pending thing handled through its own page turns dark in the list by itself
  await autoResolveHandled(user.id);
  const [items, fyiUntouched] = await Promise.all([
    bellNotifications(user.id),
    unseenFyiCount(user.id),
  ]);
  return Response.json({ items, pendingCount: live.pendingCount, badge: live.pendingCount + fyiUntouched }, { headers: { "Cache-Control": "no-store" } });
}
