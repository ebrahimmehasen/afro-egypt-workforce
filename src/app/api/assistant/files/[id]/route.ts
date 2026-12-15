import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { canUseAssistant } from "@/lib/permissions";
import { readGeneratedFile } from "@/lib/assistant/generated-files";

// GET /api/assistant/files/<id> — a file the assistant made. Only whoever may use the assistant, and only a file made in
// THEIR OWN conversation: it is looked up inside their own folder, so another admin's id is a 404. Always a download, never
// opened in the browser on this site's address (an HTML file must not run here).
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const user = await getSession();
  if (!user || !canUseAssistant(user)) return NextResponse.json({ error: t.assistant.notAllowed }, { status: 403 });
  const file = await readGeneratedFile(user.id, (await params).id);
  if (!file) return NextResponse.json({ error: t.assistant.fileGone }, { status: 404 });
  const encoded = encodeURIComponent(file.name).replace(/['()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return new NextResponse(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.mime,
      "Content-Disposition": `attachment; filename="file.${file.name.split(".").pop()}"; filename*=UTF-8''${encoded}`,
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
