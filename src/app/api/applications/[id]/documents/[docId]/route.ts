import { NextRequest, NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { canManageApplications } from "@/lib/permissions";
import { APPLICATION_FILE_TYPES, isPreviewableMime } from "@/lib/recruitment/config";
import { APPLICATION_STORAGE_ROOT } from "@/lib/recruitment/files";

/**
 * GET /api/applications/:id/documents/:docId — an applicant's certificate, for the admin or HR only. Never a static file: the
 * physical path is built from the database row (a random key), never from the request, and the file is always sent as a
 * download with a fixed, allow-listed type so a browser never renders or runs it.
 *
 * ?view=1 asks for the in-system viewer instead of a download. It is only ever honored for the allow-listed PDF
 * and image types (see isPreviewableMime) — a Word file, or anything else, still 400s rather than silently
 * falling back to a download, so a crafted URL can't get something the UI never offers inline. Without it (or
 * for any other value), behaviour is byte-for-byte the same download as before this existed.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; docId: string }> }) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!canManageApplications(user)) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const { id, docId } = await params;
  // scoped to this application, so a valid document id from another application is not served under this one
  const doc = await prisma.applicationDocument.findFirst({ where: { id: docId, applicationId: id } });
  if (!doc) return NextResponse.json({ error: "not found" }, { status: 404 });

  const kind = APPLICATION_FILE_TYPES.find((k) => k.mime === doc.mimeType);
  if (!kind) return NextResponse.json({ error: "not found" }, { status: 404 });

  const wantsInline = req.nextUrl.searchParams.get("view") === "1";
  if (wantsInline && !isPreviewableMime(kind.mime)) return NextResponse.json({ error: "not previewable" }, { status: 400 });

  try {
    const bytes = await readFile(path.join(APPLICATION_STORAGE_ROOT, path.basename(doc.storageKey)));
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "Content-Type": kind.mime,
        "Content-Disposition": `${wantsInline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`,
        "X-Content-Type-Options": "nosniff",
        // view mode only: the viewer frames this response from our own page, in a sandboxed iframe with no
        // allow-scripts/allow-same-origin (see ApplicationDocumentViewer) — frame-ancestors 'self' lets exactly
        // that framing happen and nothing else. The download response keeps its original header, unchanged.
        "Content-Security-Policy": wantsInline ? "default-src 'none'; sandbox; frame-ancestors 'self'" : "default-src 'none'; sandbox",
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "file missing on disk" }, { status: 404 });
  }
}
