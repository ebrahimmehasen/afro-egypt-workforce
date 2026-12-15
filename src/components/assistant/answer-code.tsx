"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";

/** A block of text to take as it is (a formula, a message to send, code), with a copy button. */
export function AnswerCode({ text }: { text: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);

  function copy() {
    // the clipboard API exists only on https and localhost; the office opens the system over plain http
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    if (!ok) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="relative">
      <pre dir="auto" className="max-h-80 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-background px-3 py-2 pe-10 font-mono text-xs">{text}</pre>
      <button type="button" onClick={copy} aria-label={t.assistant.copy} title={t.assistant.copy} className="absolute end-1.5 top-1.5 rounded-md border border-border bg-background p-1 hover:bg-muted">
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}
