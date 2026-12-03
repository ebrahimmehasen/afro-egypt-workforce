import { getSession } from "@/lib/auth";
import { markActioned } from "@/lib/notification-store";

export const dynamic = "force-dynamic";

/** The signed-in user tapped a notification: it turns dark (and leaves the bell after 24 hours). Only their own. */
export async function POST(req: Request) {
  const user = await getSession();
  if (!user) return new Response("unauthorized", { status: 401 });
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  if (!body || typeof body.id !== "string" || body.id.length === 0 || body.id.length > 191) return new Response("bad request", { status: 400 });
  await markActioned(user.id, body.id);
  return Response.json({ ok: true });
}
