"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Loader2, Paperclip, Send, Sparkles, Square, Trash2, X } from "lucide-react";
import { ATTACHMENT_ACCEPT, ATTACHMENT_LIMITS } from "@/lib/assistant/attachment-limits";
import { clearAssistantHistory, loadAssistantHistory } from "@/lib/actions/assistant";
import type { AssistantMessageDTO } from "@/lib/assistant/dto";
import { readEventStream } from "@/lib/assistant/stream-client";
import { useT } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { AssistantMessage } from "@/components/assistant/assistant-message";
import { ExportButtons } from "@/components/assistant/export-buttons";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

/**
 * A floating chat: a round button that widens to say what it is when you hover it, and opens the
 * conversation. The conversation is saved per user on the server, so it is still there next time.
 * Answers are typed out live as the assistant writes them.
 */
export function AssistantWidget({ embedded = false }: { embedded?: boolean } = {}) {
  const t = useT();
  // the assistant's own page already is the conversation: no second, floating one on top of it
  const hidden = usePathname() === "/smart-assistant" && !embedded;
  const [open, setOpen] = useState(embedded);
  const [loaded, setLoaded] = useState(false);
  const [messages, setMessages] = useState<AssistantMessageDTO[]>([]);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  // an explicit flag, not useTransition: an async transition's pending state can end before the request does
  const [pending, setPending] = useState(false);
  // the answer being written right now; `lookingUp` is true while the assistant fetches data instead of writing
  const [live, setLive] = useState<{ text: string; lookingUp: boolean; tool?: string } | null>(null);
  // attached files stay attached until removed, so follow-up questions are still about them (nothing is stored)
  const [files, setFiles] = useState<File[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open || loaded) return;
    let cancelled = false;
    loadAssistantHistory().then((res) => {
      if (cancelled) return;
      if ("messages" in res) setMessages(res.messages);
      else setError(res.error);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [open, loaded]);

  // Follow the conversation down as it grows, including while an answer is being typed.
  useEffect(() => {
    const list = listRef.current;
    if (!open || !list) return;
    list.scrollTo({ top: list.scrollHeight, behavior: live?.text ? "auto" : "smooth" });
  }, [messages, pending, open, live]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // leaving the page must not leave a question running
  useEffect(() => () => abortRef.current?.abort(), []);

  function addFiles(picked: File[]) {
    const next = [...files, ...picked];
    if (next.length > ATTACHMENT_LIMITS.files) return setError(t.assistant.errorTooManyFiles);
    if (next.some((f) => f.size > ATTACHMENT_LIMITS.fileBytes) || next.reduce((s, f) => s + f.size, 0) > ATTACHMENT_LIMITS.totalBytes) return setError(t.assistant.errorFileSize);
    setError(null);
    setFiles(next);
    inputRef.current?.focus();
  }

  async function send(raw: string) {
    const text = raw.trim() || (files.length ? t.assistant.analyzeFiles : "");
    if (!text || pending) return;
    setError(null);
    setInput("");
    const shown = files.length ? `${text}\n[${t.assistant.attachedLabel}: ${files.map((f) => f.name).join("، ")}]` : text;
    const temp: AssistantMessageDTO = { id: `pending-${Date.now()}`, role: "user", content: shown, createdAt: new Date().toISOString() };
    setMessages((m) => [...m, temp]);
    setPending(true);
    setLive({ text: "", lookingUp: false });

    const controller = new AbortController();
    abortRef.current = controller;
    // take the question back out of the thread and into the box so it can be sent again
    const giveBack = (message: string | null) => {
      setMessages((m) => m.filter((x) => x.id !== temp.id));
      setInput(text);
      setError(message);
    };
    let settled = false;
    try {
      let payload: RequestInit;
      if (files.length) {
        // the browser sets the form's own content type and boundary
        const form = new FormData();
        form.set("text", text);
        for (const f of files) form.append("files", f);
        payload = { body: form };
      } else {
        payload = { headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) };
      }
      const res = await fetch("/api/assistant/stream", { method: "POST", signal: controller.signal, ...payload });
      if (!res.ok || !res.body) {
        const json = (await res.json().catch(() => null)) as { error?: unknown } | null;
        settled = true;
        giveBack(typeof json?.error === "string" ? json.error : t.assistant.errorGeneric);
        return;
      }
      await readEventStream(res.body, (ev) => {
        if (ev.type === "delta") setLive((l) => ({ text: (l?.text ?? "") + ev.text, lookingUp: false }));
        // whatever was written before a lookup was only the assistant thinking aloud
        else if (ev.type === "tool") setLive({ text: "", lookingUp: true, tool: ev.name });
        else if (ev.type === "saved") {
          settled = true;
          setMessages((m) => [...m.filter((x) => x.id !== temp.id), ...ev.messages]);
        } else if (ev.type === "error") {
          settled = true;
          giveBack(ev.message);
        }
      });
      if (!settled) giveBack(t.assistant.errorGeneric);
    } catch {
      // stopped by the user: nothing was saved, and the question is back in the box
      if (!settled) giveBack(controller.signal.aborted ? null : t.assistant.errorGeneric);
    } finally {
      abortRef.current = null;
      setLive(null);
      setPending(false);
    }
  }

  function clear() {
    setPending(true);
    clearAssistantHistory()
      .then((res) => {
        if ("error" in res) setError(res.error);
        else {
          setMessages([]);
          setError(null);
        }
      })
      .catch(() => setError(t.assistant.errorGeneric))
      .finally(() => setPending(false));
  }

  const doing = !live?.lookingUp
    ? t.assistant.thinking
    : live.tool === "WebSearch" || live.tool === "WebFetch"
      ? t.assistant.searchingWeb
      : live.tool === "make_file"
        ? t.assistant.makingFile
        : live.tool === "read_document"
          ? t.assistant.readingDocument
          : t.assistant.lookingUp;

  if (hidden) return null;
  return (
    <div className={embedded ? "mx-auto flex w-full max-w-4xl flex-col" : "fixed bottom-6 end-6 z-40 flex flex-col items-end gap-3"}>
      {open && (
        <div
          role="dialog"
          aria-label={t.assistant.title}
          className={embedded ? "flex h-[calc(100dvh-9rem)] w-full flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-elevated" : "flex h-[min(40rem,calc(100dvh-9rem))] w-[min(30rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-elevated"}
        >
          <div className="flex items-center justify-between gap-2 border-b border-border bg-primary px-4 py-3 text-primary-foreground">
            <div className="flex min-w-0 items-center gap-2">
              <Sparkles className="h-5 w-5 shrink-0" />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{t.assistant.title}</p>
                <p className="truncate text-xs opacity-80">{t.assistant.subtitle}</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {messages.length > 0 && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button size="icon" variant="ghost" className="h-8 w-8 text-primary-foreground hover:bg-white/15 hover:text-primary-foreground" aria-label={t.assistant.clear} title={t.assistant.clear} disabled={pending}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t.assistant.clearTitle}</AlertDialogTitle>
                      <AlertDialogDescription>{t.assistant.clearConfirm}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
                      <AlertDialogAction onClick={clear}>{t.assistant.clear}</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
              {!embedded && (<Button size="icon" variant="ghost" className="h-8 w-8 text-primary-foreground hover:bg-white/15 hover:text-primary-foreground" aria-label={t.assistant.close} onClick={() => setOpen(false)}>
                <X className="h-4 w-4" />
              </Button>)}
            </div>
          </div>

          <div ref={listRef} className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
            {!loaded && messages.length === 0 && <Loader2 className="m-auto h-5 w-5 animate-spin text-muted-foreground" />}
            {loaded && messages.length === 0 && !pending && (
              <div className="flex flex-col gap-3 py-2">
                <p className="text-center text-sm text-muted-foreground">{t.assistant.empty}</p>
                <div className="flex flex-col gap-2">
                  {t.assistant.suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => send(s)}
                      className="rounded-xl border border-border px-3 py-2 text-start text-sm transition-colors hover:bg-muted"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) =>
              m.role === "user" ? (
                <div key={m.id} data-msg-id={m.id} dir="auto" className="max-w-[85%] self-end whitespace-pre-wrap rounded-2xl rounded-ee-sm bg-primary px-3 py-2 text-sm text-primary-foreground">
                  {m.content}
                </div>
              ) : (
                <div key={m.id} data-msg-id={m.id} dir="auto" className="w-fit min-w-0 max-w-[92%] self-start rounded-2xl rounded-es-sm bg-muted px-3 py-2">
                  <AssistantMessage text={m.content} />
                  {!m.id.startsWith("pending-") && <ExportButtons messageId={m.id} />}
                </div>
              ),
            )}

            {pending && live?.text ? (
              <div dir="auto" className="max-w-[92%] self-start rounded-2xl rounded-es-sm bg-muted px-3 py-2">
                <AssistantMessage text={live.text} />
                <span aria-hidden className="ms-0.5 inline-block h-4 w-1.5 translate-y-0.5 animate-pulse bg-foreground/60" />
              </div>
            ) : (
              pending && (
                <div className="flex items-center gap-2 self-start rounded-2xl rounded-es-sm bg-muted px-3 py-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {doing}
                </div>
              )
            )}
          </div>

          <div className="border-t border-border p-3">
            {error && <p className="mb-2 text-xs text-destructive">{error}</p>}
            {files.length > 0 && (
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                {files.map((f, i) => (
                  <span key={`${f.name}-${i}`} className="flex max-w-full items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-xs">
                    <Paperclip className="h-3 w-3 shrink-0" />
                    <span dir="auto" className="truncate">{f.name}</span>
                    <button type="button" onClick={() => setFiles(files.filter((_, x) => x !== i))} disabled={pending} aria-label={`${t.assistant.removeFile} ${f.name}`} title={t.assistant.removeFile}>
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="flex items-end gap-2">
              <input
                ref={fileRef}
                type="file"
                multiple
                accept={ATTACHMENT_ACCEPT}
                className="hidden"
                onChange={(e) => {
                  addFiles(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
              <Button size="icon" variant="outline" onClick={() => fileRef.current?.click()} disabled={pending} aria-label={t.assistant.attach} title={t.assistant.attach}>
                <Paperclip className="h-4 w-4" />
              </Button>
              <textarea
                ref={inputRef}
                dir={input ? "auto" : undefined}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send(input);
                  }
                }}
                placeholder={t.assistant.placeholder}
                className="max-h-28 min-h-10 flex-1 resize-none rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {pending && abortRef.current ? (
                <Button size="icon" variant="outline" onClick={() => abortRef.current?.abort()} aria-label={t.assistant.stop} title={t.assistant.stop}>
                  <Square className="h-4 w-4" />
                </Button>
              ) : (
                <Button size="icon" onClick={() => void send(input)} disabled={pending || (!input.trim() && files.length === 0)} aria-label={t.assistant.send}>
                  <Send className="h-4 w-4 rtl:-scale-x-100" />
                </Button>
              )}
            </div>
            <p className="mt-2 text-center text-[11px] text-muted-foreground">{t.assistant.disclaimer}</p>
          </div>
        </div>
      )}

      {!embedded && (
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={t.assistant.hoverLabel}
        aria-expanded={open}
        className="group flex h-12 items-center rounded-full bg-primary px-3.5 text-primary-foreground shadow-lg transition-all hover:gap-2 hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <Sparkles className="h-5 w-5 shrink-0" />
        <span className="max-w-0 overflow-hidden whitespace-nowrap text-sm font-medium opacity-0 transition-all duration-200 group-hover:max-w-[10rem] group-hover:opacity-100 group-focus-visible:max-w-[10rem] group-focus-visible:opacity-100">
          {t.assistant.hoverLabel}
        </span>
      </button>
      )}
    </div>
  );
}
