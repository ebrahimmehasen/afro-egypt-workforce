import { Fragment } from "react";
import Link from "next/link";
import { AnswerChart } from "@/components/assistant/answer-chart";
import { AnswerCode } from "@/components/assistant/answer-code";
import { isDownloadHref } from "@/lib/assistant/links";
import { parseBlocks, parseInline } from "@/lib/assistant/markdown";
import { useT } from "@/components/providers/locale-provider";
import { useCanOpen } from "@/components/assistant/nav-access";

function Inline({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((part, i) =>
        part.type === "bold" ? (
          <strong key={i} className="font-semibold">
            {part.text}
          </strong>
        ) : part.type === "link" && isDownloadHref(part.href) ? (
          // a file, not a page: a plain anchor, so the browser downloads it instead of the router trying to open it
          <a
            key={i}
            href={part.href}
            download
            className="my-1 inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground no-underline shadow-sm transition-opacity hover:opacity-90"
          >
            {part.text}
          </a>
        ) : part.type === "link" && part.href.startsWith("https://") ? (
          // a web source: the site's real name is always shown, so a label can't pass it off as something else
          <a key={i} href={part.href} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">
            {part.text}
            <span dir="ltr" className="ms-1 text-[0.8em] font-normal text-muted-foreground no-underline">({new URL(part.href).hostname.replace(/^www\./, "")})</span>
          </a>
        ) : part.type === "link" ? (
          <Link
            key={i}
            href={part.href}
            className={
              part.href.includes("assistant=")
                ? "my-1 inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground no-underline shadow-sm transition-opacity hover:opacity-90"
                : "font-medium text-primary underline underline-offset-2"
            }
          >
            {part.text}
          </Link>
        ) : part.type === "code" ? (
          <code key={i} dir="ltr" className="rounded bg-background/70 px-1 py-0.5 text-[0.85em]">
            {part.text}
          </code>
        ) : (
          <Fragment key={i}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}

/** An assistant answer as real elements — the model's text is never inserted as HTML. */
export function AssistantMessage({ text }: { text: string }) {
  const t = useT();
  const canOpen = useCanOpen();
  const blocks = parseBlocks(text);
  return (
    <div className="flex flex-col gap-2 text-sm leading-relaxed">
      {blocks.map((b, i) => {
        switch (b.type) {
          case "heading":
            return (
              <p key={i} className={b.level === 1 ? "text-base font-bold" : "font-semibold"}>
                <Inline text={b.text} />
              </p>
            );
          case "paragraph":
            return (
              <p key={i}>
                <Inline text={b.text} />
              </p>
            );
          case "ul":
            return (
              <ul key={i} className="list-disc space-y-1 ps-5">
                {b.items.map((item, j) => (
                  <li key={j}>
                    <Inline text={item} />
                  </li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={i} className="list-decimal space-y-1 ps-5">
                {b.items.map((item, j) => (
                  <li key={j}>
                    <Inline text={item} />
                  </li>
                ))}
              </ol>
            );
          case "code":
            return <AnswerCode key={i} text={b.text} />;
          case "buttons": {
            // a page this user can't open is left out rather than shown as a dead end
            const items = b.items.filter((x) => canOpen(x.href));
            if (!items.length) return null;
            return (
              <div key={i} className="flex flex-wrap gap-2 py-1" data-testid="assistant-buttons">
                {items.map((x) => (
                  <Link
                    key={x.href}
                    href={x.href}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/10 px-3 py-1.5 text-sm font-medium text-primary no-underline transition-colors hover:bg-primary hover:text-primary-foreground"
                  >
                    {x.label}
                  </Link>
                ))}
              </div>
            );
          }
          case "chart":
            if (b.spec) return <AnswerChart key={i} spec={b.spec} />;
            return (
              <p key={i} className="text-xs text-muted-foreground">
                {b.open ? t.assistant.drawingChart : t.assistant.chartFailed}
              </p>
            );
          case "table":
            return (
              <div key={i} className="overflow-x-auto rounded-md border border-border">
                <table className="w-full border-collapse text-xs">
                  <thead className="bg-background/60">
                    <tr>
                      {b.header.map((h, j) => (
                        <th key={j} className="border-b border-border px-2 py-1.5 text-start font-semibold">
                          <Inline text={h} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((row, r) => (
                      <tr key={r} className="border-b border-border/60 last:border-0">
                        {row.map((cell, c) => (
                          <td key={c} className="px-2 py-1.5 align-top">
                            <Inline text={cell} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}
