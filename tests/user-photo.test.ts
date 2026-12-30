import { afterAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { rm, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { User } from "@/lib/types";
import { accountPhotoUrl, canUploadOwnPhoto, checkUserPhoto, pickAccountPhoto, userPhotoKey } from "@/lib/user-photo";

/**
 * The picture beside the name at the top: the account's own photo (system admins upload one), or the personal photo of
 * the employee the account is linked to. The first half is pure; the second runs the real route on the TEST database.
 */
let session: User | null = null;
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("@/lib/auth", () => ({ getSession: async () => session }));

const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#3366aa" } }).png().toBuffer();
const day = (d: string) => new Date(`${d}T10:00:00Z`);

describe("which photo an account shows", () => {
  it("its own photo first, else the linked employee's newest personal photo (images only), else none", () => {
    const docs = [
      { type: "personal_photo", mimeType: "image/jpeg", fileUrl: "E1/old.jpg", uploadedAt: day("2026-01-01") },
      { type: "personal_photo", mimeType: "image/png", fileUrl: "E1/new.png", uploadedAt: day("2026-06-01") },
      { type: "personal_photo", mimeType: "application/pdf", fileUrl: "E1/newest.pdf", uploadedAt: day("2026-09-01") },
      { type: "national_id_photo", mimeType: "image/jpeg", fileUrl: "E1/id.jpg", uploadedAt: day("2026-10-01") },
    ];
    expect(pickAccountPhoto("_users/U1/photo-1.png", docs)?.key).toBe("_users/U1/photo-1.png");
    expect(pickAccountPhoto(null, docs)?.key).toBe("E1/new.png");
    expect(pickAccountPhoto(null, docs.slice(2))).toBeNull();
  });

  it("only a system admin uploads a photo for their own account", () => {
    expect(canUploadOwnPhoto({ role: "admin" })).toBe(true);
    for (const role of ["hr", "supervisor", "employee"]) expect(canUploadOwnPhoto({ role })).toBe(false);
  });

  it("takes a real JPEG, PNG or WebP, and refuses a renamed file, an empty one or one too big", () => {
    expect(checkUserPhoto("image/png", png)).toEqual({ ok: true, ext: "png", mime: "image/png" });
    expect(checkUserPhoto("image/jpeg", png)).toEqual({ ok: false, error: "type" });
    expect(checkUserPhoto("application/pdf", png)).toEqual({ ok: false, error: "type" });
    expect(checkUserPhoto("image/png", new Uint8Array())).toEqual({ ok: false, error: "empty" });
    expect(checkUserPhoto("image/png", new Uint8Array(30 * 1024 * 1024 + 1))).toEqual({ ok: false, error: "size" });
  });

  it("keeps the photo in its own folder, out of the employee folders, whatever the id holds", () => {
    expect(userPhotoKey("cm1abc", "png", 5)).toBe("_users/cm1abc/photo-5.png");
    expect(userPhotoKey("../../x", "png", 5)).toBe("_users/x/photo-5.png");
  });
});

// ------------------------------------------------------------------------------------------------- the real route

const prisma = new PrismaClient();
let hasDb = false;
try {
  hasDb = Boolean(await prisma.user.findUnique({ where: { email: "hr@afroegypt.demo" } }));
} catch {
  hasDb = false;
}
const { DOCUMENT_STORAGE_ROOT } = await import("@/lib/document-storage");
const TAG = "zz-user-photo";
const ADMIN = `${TAG}-admin`;
const STAFF = `${TAG}-employee`;
const EMP_DOC = `${TAG}-doc`;

afterAll(async () => {
  if (hasDb) {
    await prisma.employeeDocument.deleteMany({ where: { id: EMP_DOC } });
    await prisma.user.deleteMany({ where: { id: { in: [ADMIN, STAFF] } } });
    await rm(path.join(DOCUMENT_STORAGE_ROOT, "_users", ADMIN), { recursive: true, force: true });
    await rm(path.join(DOCUMENT_STORAGE_ROOT, TAG), { recursive: true, force: true });
  }
  await prisma.$disconnect();
});

describe.skipIf(!hasDb)("/api/me/photo", async () => {
  const { GET, POST } = await import("@/app/api/me/photo/route");
  const { writeFile, mkdir } = await import("node:fs/promises");
  const upload = (bytes: Uint8Array, type: string) => {
    const body = new FormData();
    body.set("file", new File([new Uint8Array(bytes)], "me.png", { type }));
    return POST(new Request("http://x/api/me/photo", { method: "POST", body }) as never);
  };
  const get = (id: string) => GET(new Request(`http://x${accountPhotoUrl(id)}`) as never);
  const as = (id: string, role: User["role"]) => (session = { id, name: id, email: `${id}@x`, role, permissions: [] });

  it("an admin's upload replaces the old one and is what the top bar gets; nobody else may upload", async () => {
    await prisma.user.deleteMany({ where: { id: { in: [ADMIN, STAFF] } } });
    await prisma.user.create({ data: { id: ADMIN, name: ADMIN, email: `${ADMIN}@x`, passwordHash: "x", role: "admin" } });
    as(ADMIN, "admin");
    expect((await get(ADMIN)).status).toBe(404);
    expect((await upload(png, "image/png")).status).toBe(200);
    const first = (await prisma.user.findUniqueOrThrow({ where: { id: ADMIN } })).photoKey!;
    expect(first).toMatch(new RegExp(`^_users/${ADMIN}/photo-\\d+\\.png$`));
    const res = await get(ADMIN);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");

    // another account's address, and one with no account in it, give nothing — and no browser keeps the picture
    expect((await get(STAFF)).status).toBe(404);
    expect((await GET(new Request("http://x/api/me/photo") as never)).status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("private, no-store");

    expect((await upload(png, "image/jpeg")).status).toBe(415);
    await new Promise((r) => setTimeout(r, 5));
    expect((await upload(png, "image/png")).status).toBe(200);
    const second = (await prisma.user.findUniqueOrThrow({ where: { id: ADMIN } })).photoKey!;
    expect(second).not.toBe(first);
    await expect(stat(path.join(DOCUMENT_STORAGE_ROOT, first))).rejects.toThrow();

    as(STAFF, "hr");
    expect((await upload(png, "image/png")).status).toBe(403);
  });

  it("an employee's account shows the personal photo uploaded under their documents", async () => {
    const emp = await prisma.employee.findFirstOrThrow({ where: { deletedAt: null, users: { none: {} } } });
    await prisma.user.create({ data: { id: STAFF, name: STAFF, email: `${STAFF}@x`, passwordHash: "x", role: "employee", employeeId: emp.id } });
    as(STAFF, "employee");
    expect((await get(STAFF)).status).toBe(404);
    await mkdir(path.join(DOCUMENT_STORAGE_ROOT, TAG), { recursive: true });
    await writeFile(path.join(DOCUMENT_STORAGE_ROOT, TAG, "p.png"), png);
    await prisma.employeeDocument.create({ data: { id: EMP_DOC, employeeId: emp.id, type: "personal_photo", fileUrl: `${TAG}/p.png`, fileName: "p.png", mimeType: "image/png", uploadedBy: TAG } });
    const res = await get(STAFF);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
  });
});

describe("a photo bigger than the app keeps is made smaller, not refused", async () => {
  const { shrinkPhoto, PHOTO_MAX_SIDE } = await import("@/lib/photo-shrink");

  it("a small photo is kept exactly as it came", async () => {
    const out = await shrinkPhoto(png, "image/png", "png");
    expect(out).toMatchObject({ shrunk: false, mime: "image/png", ext: "png" });
    expect(out.bytes).toBe(png);
  });

  it("a big one is fitted inside the limit as a JPEG, keeping its shape", async () => {
    const big = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: "#884422" } }).png().toBuffer();
    const out = await shrinkPhoto(big, "image/png", "png");
    expect(out).toMatchObject({ shrunk: true, mime: "image/jpeg", ext: "jpg" });
    const meta = await sharp(out.bytes).metadata();
    expect([meta.width, meta.height]).toEqual([PHOTO_MAX_SIDE, 1500]);
  });

  it("a file that only claims to be a picture is refused", async () => {
    await expect(shrinkPhoto(new Uint8Array(3 * 1024 * 1024), "image/jpeg", "jpg")).rejects.toThrow();
  });
});
