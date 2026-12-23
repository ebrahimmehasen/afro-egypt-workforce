import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { User } from "@/lib/types";
import { decodeSession, encodeSession } from "@/lib/session";
import { canAccess } from "@/lib/permissions";
import * as React from "react";
import { prisma } from "@/lib/prisma";
import { resolvePayHidden } from "@/lib/org-rank";
import type { OrgRank } from "@/lib/types";

const SESSION_COOKIE = "afro_egypt_session";
const MAX_AGE = 60 * 60 * 8; // 8 hours

/**
 * The rank and the hidden-pay switch, read from the database once per request rather than from the cookie: the owner
 * hiding someone's pay, or changing a rank, takes effect on that person's next click, not at his next sign-in.
 */
// one read per request on the server; outside React's server runtime (tests, scripts) a plain call
const cache: <F extends (...args: never[]) => unknown>(f: F) => F = (React as { cache?: <F>(f: F) => F }).cache ?? ((f) => f);
const freshRank = cache(async (id: string): Promise<{ orgRank: OrgRank | null; payHidden: boolean } | null> => {
  const [u, settings] = await Promise.all([
    prisma.user.findUnique({ where: { id }, select: { role: true, orgRank: true, hidePay: true } }),
    prisma.orgRankSetting.findMany(),
  ]);
  if (!u) return null;
  const rankHides = Object.fromEntries(settings.map((s) => [s.rank, s.hidePay]));
  return { orgRank: u.orgRank, payHidden: resolvePayHidden(u, rankHides) };
});

export async function getSession(): Promise<User | null> {
  const user = decodeSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!user) return null;
  const fresh = await freshRank(user.id);
  // an account deleted since it signed in keeps its cookie only until it expires; it sees no pay meanwhile
  return fresh ? { ...user, ...fresh } : { ...user, payHidden: user.role !== "admin" };
}

/** Use in server components that must have a session — redirects to /login if not. */
export async function requireSession(): Promise<User> {
  const user = await getSession();
  if (!user) redirect("/login");
  return user;
}

/**
 * The page-authorization chokepoint. Verifies the signed session AND that the
 * role may reach `path` (`middleware.ts` does the same check for a fast UX
 * redirect, but on the *unsigned* cookie — this is the authoritative one, on
 * verified data). Every protected page in the (app) group calls this with its
 * own route instead of a bare `requireSession()`.
 */
export async function requireAccess(path: string): Promise<User> {
  const user = await requireSession();
  if (!canAccess(user, path)) redirect("/dashboard");
  return user;
}

export async function setSessionCookie(user: User) {
  // secure by default in production; set SECURE_COOKIES=false only when serving
  // prod over plain HTTP behind a trusted network / reverse proxy.
  const secure = process.env.NODE_ENV === "production" && process.env.SECURE_COOKIES !== "false";
  (await cookies()).set(SESSION_COOKIE, encodeSession(user), {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

export const SESSION_COOKIE_NAME = SESSION_COOKIE;
