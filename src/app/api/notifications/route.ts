import { getSession } from "@/lib/auth";
import { getNotifications } from "@/lib/notifications";
import { autoResolveHandled, bellNotifications, rememberFeed } from "@/lib/notification-store";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * The bell's feed for the signed-in user (session checked here — /api skips the middleware). The live feed is
 * remembered first, so a notification stays after its source changes; the list is the remembered one. The badge is
 * the true count: everything waiting on this user (not capped by the list) plus untouched FYI notifications.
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
    prisma.userNotification.count({ where: { userId: user.id, actionable: false, actionedAt: null } }),
  ]);
  return Response.json({ items, pendingCount: live.pendingCount, badge: live.pendingCount + fyiUntouched }, { headers: { "Cache-Control": "no-store" } });
}
