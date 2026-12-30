import { NextRequest, NextResponse } from "next/server";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { recordChangeAs } from "@/lib/audit";
import { getT } from "@/lib/i18n";
import { DOCUMENT_STORAGE_ROOT } from "@/lib/document-storage";
import { getDocumentThumbnail, removeDocumentThumbnail, THUMBNAIL_CONTENT_TYPE } from "@/lib/document-thumbnail";
import { queueFaceDetection } from "@/lib/photo-face";
import { shrinkPhoto } from "@/lib/photo-shrink";
import { MAX_USER_PHOTO_BYTES, canUploadOwnPhoto, checkUserPhoto, pickAccountPhoto, userPhotoKey } from "@/lib/user-photo";

const NOT_KEPT = { "Cache-Control": "private, no-store" };

/**
 * GET /api/me/photo — the signed-in user's own picture, as a small square: their account photo, or the personal photo of
 * the employee their account is linked to. Only ever their own, so no scope rule is needed; 404 when there is none (the
 * top bar then shows the initial).
 *
 * The browser never keeps it, and the address names the account (?u=, see accountPhotoUrl): with one address for everybody,
 * whoever signed in next on the same computer was shown the picture of the person before them.
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NOT_KEPT });
  // a page left open from before someone else signed in: not that account's picture
  if (new URL(req.url).searchParams.get("u") !== session.id) return NextResponse.json({ error: "not found" }, { status: 404, headers: NOT_KEPT });
  const user = await prisma.user.findUnique({ where: { id: session.id }, select: { photoKey: true, employeeId: true } });
  if (!user) return NextResponse.json({ error: "not found" }, { status: 404, headers: NOT_KEPT });
  const documents = user.employeeId
    ? await prisma.employeeDocument.findMany({
        where: { employeeId: user.employeeId, type: "personal_photo" },
        select: { type: true, mimeType: true, fileUrl: true, uploadedAt: true },
      })
    : [];
  const photo = pickAccountPhoto(user.photoKey, documents);
  if (!photo) return NextResponse.json({ error: "no photo" }, { status: 404, headers: NOT_KEPT });
  try {
    const thumb = await getDocumentThumbnail(photo.key, { personal: photo.personal });
    return new NextResponse(new Uint8Array(thumb), { headers: { "Content-Type": THUMBNAIL_CONTENT_TYPE, ...NOT_KEPT } });
  } catch {
    return NextResponse.json({ error: "file missing or unreadable" }, { status: 404, headers: NOT_KEPT });
  }
}

/**
 * POST /api/me/photo — multipart { file }: a system admin sets the photo of their own account (it replaces the old one). A
 * photo bigger than the app keeps is made smaller first, never refused for its size up to MAX_USER_PHOTO_BYTES.
 */
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || !canUploadOwnPhoto(session)) return NextResponse.json({ error: "not allowed" }, { status: 403 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_USER_PHOTO_BYTES + 64 * 1024) return NextResponse.json({ error: "size" }, { status: 413 });
  const user = await prisma.user.findUnique({ where: { id: session.id }, select: { id: true, photoKey: true } });
  if (!user) return NextResponse.json({ error: "not found" }, { status: 404 });

  const file = (await req.formData()).get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "empty" }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = checkUserPhoto(file.type, bytes);
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: check.error === "size" ? 413 : 415 });
  const photo = await shrinkPhoto(bytes, check.mime, check.ext).catch(() => null);
  if (!photo) return NextResponse.json({ error: "type" }, { status: 415 });

  const key = userPhotoKey(user.id, photo.ext, Date.now());
  const absPath = path.join(DOCUMENT_STORAGE_ROOT, key);
  await mkdir(path.dirname(absPath), { recursive: true });
  await writeFile(absPath, photo.bytes);
  const t = await getT();
  try {
    await recordChangeAs(
      session.name,
      { module: t.nav.users, action: t.auditActions.changeOwnPhoto, newValue: file.name, reason: session.name },
      (tx) => tx.user.update({ where: { id: user.id }, data: { photoKey: key } }),
    );
  } catch {
    await unlink(absPath).catch(() => {});
    return NextResponse.json({ error: "save failed" }, { status: 500 });
  }
  if (user.photoKey) {
    await removeDocumentThumbnail(user.photoKey).catch(() => {});
    await unlink(path.join(DOCUMENT_STORAGE_ROOT, user.photoKey)).catch(() => {});
  }
  queueFaceDetection(key);
  return NextResponse.json({ ok: true });
}
