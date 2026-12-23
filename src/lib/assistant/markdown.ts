// A deliberately small markdown reader for the assistant's answers: headings, bullet and numbered lists,
// pipe tables, code, charts, bold, inline code and links. It produces plain data that React renders as elements, so
// model output is never injected as HTML. A link is only a link when it is a known in-app path or a plain https page.

import { isDownloadHref, safeExternalHref, safeInternalHref } from "@/lib/assistant/links";
import { parseChart, type ChartSpec } from "@/lib/assistant/chart";

export type Block =
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "paragraph"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "table"; header: string[]; rows: string[][] }
  | { type: "code"; lang: string; text: string }
  /** `spec` is null while the chart is still being written (`open`), or when what was written cannot be drawn. */
  | { type: "chart"; spec: ChartSpec | null; open: boolean }
  /** Buttons that open pages of the app: one per line of a ```buttons block, "label | /path?tab=x". */
  | { type: "buttons"; items: { label: string; href: string }[] };

export type Inline = { type: "text" | "bold" | "code"; text: string } | { type: "link"; text: string; href: string };

const isTableRow = (line: string) => /^\s*\|.*\|\s*$/.test(line);
const isTableSeparator = (line: string) => /^\s*\|?[\s:|-]+\|?\s*$/.test(line) && line.includes("-");
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());

/** The buttons of a ```buttons block: at most four, each a label and a known in-app path. */
export function parseButtons(inner: string): { label: string; href: string }[] {
  const out: { label: string; href: string }[] = [];
  for (const line of inner.split("\n")) {
    const m = /^\s*(.+?)\s*\|\s*(\S+)\s*$/.exec(line);
    const href = m && safeInternalHref(m[2]);
    if (m && href && !isDownloadHref(href) && m[1].length <= 60) out.push({ label: m[1], href });
    if (out.length === 4) break;
  }
  return out;
}

export function parseBlocks(input: string): Block[] {
  const lines = input.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }

    const fence = /^\s*```\s*([A-Za-z0-9_+-]*)\s*$/.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i++]);
      const open = i >= lines.length;
      i++;
      const inner = body.join("\n");
      if (fence[1].toLowerCase() === "chart") blocks.push({ type: "chart", spec: parseChart(inner), open });
      else if (fence[1].toLowerCase() === "buttons") {
        // only in-app pages, never a web address, and only once the block is complete (no half-written button)
        const items = open ? [] : parseButtons(inner);
        if (items.length) blocks.push({ type: "buttons", items });
      }
      else blocks.push({ type: "code", lang: fence[1], text: inner });
      continue;
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length as 1 | 2 | 3, text: heading[2].trim() });
      i++;
      continue;
    }

    if (isTableRow(line)) {
      const rows: string[][] = [];
      while (i < lines.length && isTableRow(lines[i])) {
        if (!isTableSeparator(lines[i])) rows.push(cells(lines[i]));
        i++;
      }
      if (rows.length) blocks.push({ type: "table", header: rows[0], rows: rows.slice(1) });
      continue;
    }

    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*•]\s+/, "").trim());
      blocks.push({ type: "ul", items });
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+[.)]\s+/, "").trim());
      blocks.push({ type: "ol", items });
      continue;
    }

    // a paragraph runs until a blank line or the start of another kind of block
    // (its first line is taken as it is: whatever it looks like, no other kind of block claimed it)
    const para: string[] = [lines[i++].trim()];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*```/.test(lines[i]) &&
      !/^(#{1,3})\s+/.test(lines[i]) &&
      !isTableRow(lines[i]) &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i])
    ) {
      para.push(lines[i++].trim());
    }
    blocks.push({ type: "paragraph", text: para.join(" ") });
  }

  return blocks;
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]\n]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ type: "text", text: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ type: "bold", text: m[1] });
    else if (m[2] !== undefined) out.push({ type: "code", text: m[2] });
    else {
      // an address that is neither a known page of this app nor a plain web page shows as its label
      const href = safeInternalHref(m[4]) ?? safeExternalHref(m[4]);
      out.push(href ? { type: "link", text: m[3], href } : { type: "text", text: m[3] });
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out;
}
