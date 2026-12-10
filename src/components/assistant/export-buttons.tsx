"use client";

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/components/providers/locale-provider";

const FORMATS = ["docx", "pdf", "xlsx"] as const;

/** Word / PDF / Excel of one saved answer. The file is built on the server for this user's own message only. */
export function ExportButtons({ messageId }: { messageId: string }) {
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const label = { docx: t.assistant.exportWord, pdf: t.assistant.exportPdf, xlsx: t.assistant.exportExcel };

  async function download(format: (typeof FORMATS)[number]) {
    setBusy(format);
    try {
      const res = await fetch("/api/assistant/export", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messageId, format }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        toast.error(body?.error ?? t.assistant.exportFailed);
        return;
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? `answer.${format}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error(t.assistant.exportFailed);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {FORMATS.map((f) => (
        <button
          key={f}
          type="button"
          disabled={busy !== null}
          onClick={() => download(f)}
          className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs font-medium transition-colors hover:bg-muted disabled:opacity-60"
        >
          {busy === f ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
          {label[f]}
        </button>
      ))}
    </div>
  );
}
