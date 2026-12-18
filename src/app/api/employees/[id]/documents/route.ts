import { NextRequest, NextResponse } from "next/server";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { canManageEmployeeFiles } from "@/lib/permissions";
import { canViewEmployee } from "@/lib/scope";
import { recordChangeAs } from "@/lib/audit";
import { getT } from "@/lib/i18n";
import { ACCEPTED_DOCUMENT_MIME, MAX_DOCUMENT_BYTES } from "@/lib/documents";
import { DOCUMENT_STORAGE_ROOT } from "@/lib/document-storage";
import { getDocumentThumbnail, getPortrait, removeDocumentThumbnail, THUMBNAIL_CONTENT_TYPE } from "@/lib/document-thumbnail";
import { queueFaceDetection } from "@/lib/photo-face";
import { MAX_PHOTO_UPLOAD_BYTES, shrinkPhoto } from "@/lib/photo-shrink";
import { EMPLOYEE_DOCUMENT_TYPES, EmployeeDocumentType } from "@/lib/types";

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

/**
 * GET /api/employees/:id/documents?docId=... — streams the file back.
 * Scope-checked (same rule as the /employees/[id] page): admin/hr see anyone,
 * a supervisor only their department, an employee only themselves. The
 * physical path is read from the database row, never from the request.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await params;
  if (!(await canViewEmployee(user, id))) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  const docId = req.nextUrl.searchParams.get("docId");
  if (!docId) return NextResponse.json({ error: "missing docId" }, { status: 400 });

  // Scoped to this employee so a valid id from another employee's file can't be read.
  const doc = await prisma.employeeDocument.findFirst({ where: { id: docId, employeeId: id } });
  if (!doc) return NextResponse.json({ error: "not found" }, { status: 404 });

  // ?thumb=1 — a small cached preview instead of the original (list avatars). Images only.
  if (req.nextUrl.searchParams.get("thumb") === "1") {
    if (!doc.mimeType?.startsWith("image/")) return NextResponse.json({ error: "no thumbnail" }, { status: 404 });
    try {
      const thumb = await getDocumentThumbnail(doc.fileUrl, { personal: doc.type === "personal_photo" });
      return new NextResponse(new Uint8Array(thumb), {
        headers: {
          "Content-Type": THUMBNAIL_CONTENT_TYPE,
          // the preview of a new photo changes once, when its face is found, so keep it only briefly
          "Cache-Control": "private, max-age=300",
        },
      });
    } catch {
      return NextResponse.json({ error: "file missing or unreadable" }, { status: 404 });
    }
  }

  // ?portrait=1 — a 4×6 print of the personal photo, cut around the face. Personal photos only.
  if (req.nextUrl.searchParams.get("portrait") === "1") {
    if (doc.type !== "personal_photo" || !doc.mimeType?.startsWith("image/")) return NextResponse.json({ error: "no portrait" }, { status: 404 });
    try {
      const portrait = await getPortrait(doc.fileUrl);
      return new NextResponse(new Uint8Array(portrait), {
        headers: { "Content-Type": "image/jpeg", "Content-Disposition": 'inline; filename="photo-4x6.jpg"', "Cache-Control": "private, max-age=0, no-cache" },
      });
    } catch {
      return NextResponse.json({ error: "file missing or unreadable" }, { status: 404 });
    }
  }

  try {
    const bytes = await readFile(path.join(DOCUMENT_STORAGE_ROOT, doc.fileUrl));
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "Content-Type": doc.mimeType ?? "application/octet-stream",
        "Content-Disposition": `inline; filename="${encodeURIComponent(doc.fileName ?? "file")}"`,
        "Cache-Control": "private, max-age=0, no-cache",
      },
    });
  } catch {
    return NextResponse.json({ error: "file missing on disk" }, { status: 404 });
  }
}

/** POST /api/employees/:id/documents — multipart { file, type } */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSession();
  if (!user || !canManageEmployeeFiles(user)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const t = await getT();
  const employee = await prisma.employee.findFirst({ where: { id, deletedAt: null } });
  if (!employee) return NextResponse.json({ error: "employee not found" }, { status: 404 });

  const form = await req.formData();
  const file = form.get("file");
  const type = String(form.get("type") ?? "") as EmployeeDocumentType;

  if (!(file instanceof File)) return NextResponse.json({ error: "no file" }, { status: 400 });
  if (!EMPLOYEE_DOCUMENT_TYPES.includes(type)) {
    return NextResponse.json({ error: "invalid document type" }, { status: 400 });
  }
  if (!ACCEPTED_DOCUMENT_MIME.includes(file.type)) {
    return NextResponse.json({ error: "unsupported file type" }, { status: 415 });
  }
  // a photo bigger than the app keeps is made smaller, not refused; a PDF keeps the 8 MB limit
  const image = file.type.startsWith("image/");
  if (file.size > (image ? MAX_PHOTO_UPLOAD_BYTES : MAX_DOCUMENT_BYTES)) {
    return NextResponse.json({ error: t.documents.fileTooLarge }, { status: 413 });
  }
  const raw = new Uint8Array(await file.arrayBuffer());
  const stored = image ? await shrinkPhoto(raw, file.type, EXT_BY_MIME[file.type]).catch(() => null) : { bytes: raw, mime: file.type, ext: EXT_BY_MIME[file.type] };
  if (!stored) return NextResponse.json({ error: "unsupported file type" }, { status: 415 });

  const dir = path.join(DOCUMENT_STORAGE_ROOT, id, "documents");
  await mkdir(dir, { recursive: true });
  const filename = `${type}-${Date.now()}.${stored.ext}`;
  const absPath = path.join(dir, filename);
  // Stored in the DB as a path relative to DOCUMENT_STORAGE_ROOT — never a public URL.
  const storageKey = path.posix.join(id, "documents", filename);

  await writeFile(absPath, stored.bytes);

  try {
    await recordChangeAs(
      user.name,
      {
        module: t.nav.employees,
        action: t.documents.auditUpload,
        newValue: `${t.documents.types[type]} — ${file.name}`,
        reason: `${employee.name} (${employee.employeeNumber})`,
      },
      (tx) =>
        tx.employeeDocument.create({
          data: { employeeId: id, type, fileUrl: storageKey, fileName: file.name, mimeType: stored.mime, uploadedBy: user.name },
        }),
    );
  } catch {
    await unlink(absPath).catch(() => {});
    return NextResponse.json({ error: "save failed" }, { status: 500 });
  }

  // the face is looked for in the background, so the upload does not wait for it
  if (type === "personal_photo" && image) queueFaceDetection(storageKey);

  return NextResponse.json({ ok: true, type });
}

/** DELETE /api/employees/:id/documents?docId=... */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSession();
  if (!user || !canManageEmployeeFiles(user)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const t = await getT();
  const docId = req.nextUrl.searchParams.get("docId");
  if (!docId) return NextResponse.json({ error: "missing docId" }, { status: 400 });

  const employee = await prisma.employee.findFirst({ where: { id, deletedAt: null } });
  if (!employee) return NextResponse.json({ error: "employee not found" }, { status: 404 });

  const doc = await prisma.employeeDocument.findFirst({ where: { id: docId, employeeId: id } });
  if (!doc) return NextResponse.json({ error: "not found" }, { status: 404 });

  await recordChangeAs(
    user.name,
    {
      module: t.nav.employees,
      action: t.documents.auditDelete,
      oldValue: `${t.documents.types[doc.type]} — ${doc.fileName ?? ""}`,
      reason: `${employee.name} (${employee.employeeNumber})`,
    },
    (tx) => tx.employeeDocument.delete({ where: { id: doc.id } }),
  );
  await unlink(path.join(DOCUMENT_STORAGE_ROOT, doc.fileUrl)).catch(() => {});
  await removeDocumentThumbnail(doc.fileUrl);

  return NextResponse.json({ ok: true });
}
