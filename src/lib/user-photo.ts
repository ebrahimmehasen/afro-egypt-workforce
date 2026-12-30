import { CASE_PHOTO_TYPES } from "@/lib/case-proof/config";

/** The account photo as uploaded, at most this big: a bigger one than the app keeps is made smaller (photo-shrink.ts). */
export const MAX_USER_PHOTO_BYTES = 30 * 1024 * 1024;
export const USER_PHOTO_ACCEPT_ATTR = ".jpg,.jpeg,.png,.webp";

/** Who may upload a photo for their own account (the owner's decision, 18 Dec 2026): the system admins. */
export const canUploadOwnPhoto = (user: { role: string }) => user.role === "admin";

export type UserPhotoCheck = { ok: true; ext: string; mime: string } | { ok: false; error: "type" | "size" | "empty" };

/** The declared type must be a JPEG, PNG or WebP AND the file's first bytes must say so (a renamed file is refused). */
export function checkUserPhoto(declaredMime: string, bytes: Uint8Array): UserPhotoCheck {
  if (bytes.length === 0) return { ok: false, error: "empty" };
  if (bytes.length > MAX_USER_PHOTO_BYTES) return { ok: false, error: "size" };
  const kind = CASE_PHOTO_TYPES.find((k) => k.mime === declaredMime);
  if (!kind) return { ok: false, error: "type" };
  const startsRight = kind.magic.every((b, i) => bytes[i] === b);
  const webpTag = "magicAt8" in kind ? kind.magicAt8.every((b, i) => bytes[8 + i] === b) : true;
  return startsRight && webpTag ? { ok: true, ext: kind.ext, mime: kind.mime } : { ok: false, error: "type" };
}

/**
 * Where the account photo is kept, relative to the employee-files root (so the same thumbnail and face cut serve it).
 * Employee folders are named by employee id, which never starts with "_".
 */
export const userPhotoKey = (userId: string, ext: string, now: number) => `_users/${userId.replace(/[^A-Za-z0-9_-]/g, "")}/photo-${now}.${ext}`;

/**
 * The picture shown beside the name at the top: the account's own photo when it has one, else — for an account linked
 * to an employee — the newest personal photo uploaded under that employee's documents (images only).
 */
export function pickAccountPhoto(
  own: string | null | undefined,
  documents: { type: string; mimeType: string | null; fileUrl: string; uploadedAt: Date }[],
): { key: string; personal: boolean } | null {
  if (own) return { key: own, personal: true };
  const newest = documents
    .filter((d) => d.type === "personal_photo" && d.mimeType?.startsWith("image/"))
    .sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime())[0];
  return newest ? { key: newest.fileUrl, personal: true } : null;
}

/** Where a browser asks for the signed-in account's picture: an address of its own per account, and per new upload. */
export const accountPhotoUrl = (userId: string, version = 0) => `/api/me/photo?u=${encodeURIComponent(userId)}${version ? `&v=${version}` : ""}`;
