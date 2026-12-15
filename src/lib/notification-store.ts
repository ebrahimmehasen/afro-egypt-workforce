import { prisma } from "@/lib/prisma";
import type { AppNotification } from "@/lib/notifications";

/** After a notification is actioned it stays in the bell this long (dark), then only the full page lists it. */
export const ACTIONED_VISIBLE_MS = 24 * 60 * 60 * 1000;
/** The bell lists at most this many, newest first; the badge carries the true count. */
export const BELL_LIMIT = 30;
/**
 * How far back an untouched FYI notification still counts in the badge. Older ones stay on the notifications page but
 * stop counting: a notification nobody opened months ago is not something waiting on anyone, and counting them forever
 * is what pinned the badge at "+99".
 */
export const FYI_BADGE_DAYS = 7;

export interface StoredNotification extends AppNotification {
  /** The user opened it / acted on it: shown dark. */
  actioned: boolean;
  actionedAt: string | null;
}

/** Is a notification still listed in the bell? Untouched ones always are; an actioned one for 24 hours. */
export function showsInBell(actionedAt: Date | null, now: Date = new Date()): boolean {
  return !actionedAt || now.getTime() - actionedAt.getTime() < ACTIONED_VISIBLE_MS;
}

type Row = {
  key: string; title: string; body: string; href: string; secondaryHref: string | null; secondaryLabel: string | null;
  tone: string; actionable: boolean; eventAt: Date; actionedAt: Date | null;
};

export function toStored(r: Row): StoredNotification {
  return {
    id: r.key,
    title: r.title,
    body: r.body,
    at: r.eventAt.toISOString(),
    href: r.href,
    actionable: r.actionable,
    tone: (r.tone as AppNotification["tone"]) ?? "info",
    secondaryHref: r.secondaryHref ?? undefined,
    secondaryLabel: r.secondaryLabel ?? undefined,
    actioned: Boolean(r.actionedAt),
    actionedAt: r.actionedAt ? r.actionedAt.toISOString() : null,
  };
}

/** Remember the items the live feed shows right now. Already-remembered ones are left exactly as they are. Nothing is deleted. */
export async function rememberFeed(userId: string, items: AppNotification[]): Promise<void> {
  if (items.length === 0) return;
  // the bell reads often and the feed rarely changes: write only what is new
  const known = new Set((await prisma.userNotification.findMany({ where: { userId, key: { in: items.map((n) => n.id) } }, select: { key: true } })).map((r) => r.key));
  const fresh = items.filter((n) => !known.has(n.id));
  if (fresh.length === 0) return;
  await prisma.userNotification.createMany({
    data: fresh.map((n) => ({
      userId,
      key: n.id,
      title: n.title,
      body: n.body,
      href: n.href,
      secondaryHref: n.secondaryHref ?? null,
      secondaryLabel: n.secondaryLabel ?? null,
      tone: n.tone,
      actionable: n.actionable,
      eventAt: new Date(n.at),
    })),
    skipDuplicates: true,
  });
}

/**
 * What the bell lists: the untouched ones first (so what is still counted is always on top and can be opened), then what
 * was actioned in the last 24 hours, up to BELL_LIMIT in all.
 */
export async function bellNotifications(userId: string, now: Date = new Date()): Promise<StoredNotification[]> {
  const since = new Date(now.getTime() - ACTIONED_VISIBLE_MS);
  const open = await prisma.userNotification.findMany({ where: { userId, actionedAt: null }, orderBy: { eventAt: "desc" }, take: BELL_LIMIT });
  const done =
    open.length < BELL_LIMIT
      ? await prisma.userNotification.findMany({ where: { userId, actionedAt: { gt: since } }, orderBy: { eventAt: "desc" }, take: BELL_LIMIT - open.length })
      : [];
  return [...open, ...done].map(toStored);
}

/**
 * The waiting part of the badge: of the things waiting on this user right now, the ones he has not opened yet. Opening one
 * takes it off the count (owner, 15 Dec 2026), even if the request itself is still undecided on its page.
 */
export async function unopenedPendingCount(userId: string, liveKeys: string[]): Promise<number> {
  if (liveKeys.length === 0) return 0;
  return prisma.userNotification.count({ where: { userId, key: { in: liveKeys }, actionedAt: null } });
}

/** The oldest moment an untouched FYI notification still counts in the badge. */
export function fyiBadgeCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - FYI_BADGE_DAYS * 24 * 60 * 60 * 1000);
}

/** The FYI part of the badge: untouched, and recent enough to still be news. */
export async function unseenFyiCount(userId: string, now: Date = new Date()): Promise<number> {
  return prisma.userNotification.count({ where: { userId, actionable: false, actionedAt: null, eventAt: { gte: fyiBadgeCutoff(now) } } });
}

/** Every notification of this account, newest first, one page at a time (the "view all" page). */
export async function allNotifications(userId: string, page: number, pageSize = 50) {
  const [total, rows] = await Promise.all([
    prisma.userNotification.count({ where: { userId } }),
    prisma.userNotification.findMany({ where: { userId }, orderBy: { eventAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
  ]);
  return { total, items: rows.map(toStored) };
}

/** Stamp one notification as actioned (only the owner's own, only the first time). */
export async function markActioned(userId: string, key: string, now: Date = new Date()): Promise<void> {
  await prisma.userNotification.updateMany({ where: { userId, key, actionedAt: null }, data: { actionedAt: now } });
}

/**
 * A fresh start for the day-review notifications (owner, 12 Dec 2026): a forgotten punch or an unconfirmed absence
 * notifies, and counts on the bell, only from this day on. Older days are untouched in attendance and payroll; they
 * just no longer ring.
 */
export const REVIEW_NOTIFY_FROM = "2026-12-12";

/** A punch-review / absence-check notification for a day before REVIEW_NOTIFY_FROM (its key ends with the day). */
export function isBeforeReviewStart(key: string): boolean {
  if (!key.startsWith("punch-review-") && !key.startsWith("absence-check-")) return false;
  const day = key.slice(-10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && day < REVIEW_NOTIFY_FROM;
}

/** The pending-* key families backed by one record whose status can be checked directly. */
export function pendingKeyKind(key: string): "leave" | "overtime" | "change" | "work-request" | "case-proof" | null {
  if (key.startsWith("leave-pending-")) return "leave";
  if (key.startsWith("overtime-pending-")) return "overtime";
  if (key.startsWith("change-pending-")) return "change";
  if (key.startsWith("work-request-pending-")) return "work-request";
  if (key.startsWith("case-proof-pending-")) return "case-proof";
  return null;
}

/** Of the remembered keys, the ones a direct record check proves are no longer waiting (handled through their own page). */
export function handledByHandKeys(keys: string[], stillPending: ReadonlySet<string>): string[] {
  return keys.filter((k) => pendingKeyKind(k) !== null && !stillPending.has(k));
}

/** Remembered review days (from the fresh start on) that the live feed no longer lists: someone settled them. */
export function settledReviewKeys(keys: string[], liveKeys: ReadonlySet<string>): string[] {
  return keys.filter((k) => (k.startsWith("punch-review-") || k.startsWith("absence-check-")) && !isBeforeReviewStart(k) && !liveKeys.has(k));
}

/**
 * A pending thing handled through its own page (not through the bell) would sit in the remembered list as waiting
 * forever. This stamps those rows actioned, so they turn dark and age out of the bell after 24 hours like an
 * opened one. The record-backed families are checked against their records; the day-math kinds (punch review, absence
 * check) have no record, so they are done once the live feed, which lists them in full, no longer has them (`liveKeys`).
 */
export async function autoResolveHandled(userId: string, liveKeys: ReadonlySet<string>, now: Date = new Date()): Promise<number> {
  const rows = await prisma.userNotification.findMany({ where: { userId, actionedAt: null, actionable: true }, select: { key: true } });
  const ids: Record<string, string[]> = { leave: [], overtime: [], change: [], "work-request": [], "case-proof": [] };
  for (const { key } of rows) {
    const kind = pendingKeyKind(key);
    if (kind) ids[kind].push(key.slice(`${kind}-pending-`.length));
  }
  const [leaves, overtimes, changes, requests, cases] = await Promise.all([
    ids.leave.length ? prisma.leave.findMany({ where: { id: { in: ids.leave }, status: "pending" }, select: { id: true } }) : [],
    ids.overtime.length ? prisma.overtime.findMany({ where: { id: { in: ids.overtime }, status: "pending", voidedAt: null }, select: { id: true } }) : [],
    ids.change.length ? prisma.changeRequest.findMany({ where: { id: { in: ids.change }, status: "pending" }, select: { id: true } }) : [],
    ids["work-request"].length ? prisma.workRequest.findMany({ where: { id: { in: ids["work-request"] }, status: "pending" }, select: { id: true } }) : [],
    ids["case-proof"].length ? prisma.caseProof.findMany({ where: { id: { in: ids["case-proof"] }, status: "raised" }, select: { id: true } }) : [],
  ]);
  const stillPending = new Set<string>([
    ...leaves.map((r) => `leave-pending-${r.id}`),
    ...overtimes.map((r) => `overtime-pending-${r.id}`),
    ...changes.map((r) => `change-pending-${r.id}`),
    ...requests.map((r) => `work-request-pending-${r.id}`),
    ...cases.map((r) => `case-proof-pending-${r.id}`),
  ]);
  const keys = rows.map((r) => r.key);
  const done = [...handledByHandKeys(keys, stillPending), ...settledReviewKeys(keys, liveKeys)];
  if (done.length > 0) {
    await prisma.userNotification.updateMany({ where: { userId, key: { in: done }, actionedAt: null }, data: { actionedAt: now } });
  }
  // remembered review days from before the fresh start: stamped done and already past the bell's 24 hours, so they
  // leave the bell at once (the full notifications page still lists them, as done)
  const old = rows.map((r) => r.key).filter(isBeforeReviewStart);
  if (old.length > 0) {
    await prisma.userNotification.updateMany({ where: { userId, key: { in: old }, actionedAt: null }, data: { actionedAt: new Date(now.getTime() - ACTIONED_VISIBLE_MS) } });
  }
  return done.length + old.length;
}
