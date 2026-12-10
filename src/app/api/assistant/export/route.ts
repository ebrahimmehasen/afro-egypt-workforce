import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { canUseAssistant } from "@/lib/permissions";
import { today } from "@/lib/today";
import { EXPORT_MIME, buildExport, exportFileName, isExportFormat } from "@/lib/assistant/file-export";

// POST /api/assistant/export { messageId, format: "docx" | "pdf" | "xlsx" } — one assistant answer as a file.
// Who: whoever may use the assistant (canUseAssistant), and only an answer from THEIR OWN conversation: the
// message is looked up by id AND userId, so another person's answer is a 404. Nothing is stored — the file is
// built from the saved answer text and sent back; no public or anonymous file route exists.
export const dynamic = "force-dynamic";

const refuse = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { "cache-control": "no-store" } });

export async function POST(req: Request) {
  const t = await getT();
  const user = await getSession();
  if (!user || !canUseAssistant(user)) return refuse(t.assistant.notAllowed, 403);

  const body = (await req.json().catch(() => null)) as { messageId?: unknown; format?: unknown } | null;
  if (!isExportFormat(body?.format)) return refuse(t.assistant.exportUnsupported, 400);
  if (typeof body?.messageId !== "string" || !body.messageId) return refuse(t.assistant.exportNotFound, 400);

  const message = await prisma.assistantMessage.findFirst({ where: { id: body.messageId, userId: user.id, role: "assistant" } });
  if (!message) return refuse(t.assistant.exportNotFound, 404);

  try {
    const bytes = await buildExport(body.format, message.content);
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "Content-Type": EXPORT_MIME[body.format],
        "Content-Disposition": `attachment; filename="${exportFileName(body.format, today())}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    console.error("[assistant] export failed:", e instanceof Error ? e.message : e);
    return refuse(t.assistant.exportFailed, 500);
  }
}
