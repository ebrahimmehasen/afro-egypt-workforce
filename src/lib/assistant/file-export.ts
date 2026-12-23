import { readFileSync } from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import PDFDocument from "pdfkit";
import bidiFactory from "bidi-js";
import { AlignmentType, Document, ImageRun, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType, HeadingLevel } from "docx";
import sharp from "sharp";
import { chartSvg, chartTable, type ChartSpec } from "@/lib/assistant/chart";
import { parseBlocks, parseInline, type Block } from "@/lib/assistant/markdown";

// Turns one assistant answer (the markdown the chat shows) into a real Word, PDF or Excel file. Nothing is
// added and nothing is recalculated: the file carries exactly the text and tables of the answer, in the
// order of the answer. Arabic is set right-to-left in all three (see each builder); the font is Cairo, the
// one the app itself uses, shipped in assets/fonts (SIL Open Font License) so no file depends on a font
// installed on the reader's machine.

export const EXPORT_FORMATS = ["docx", "pdf", "xlsx"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const isExportFormat = (v: unknown): v is ExportFormat => typeof v === "string" && (EXPORT_FORMATS as readonly string[]).includes(v);

export const EXPORT_MIME: Record<ExportFormat, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

const FONT_DIR = path.join(process.cwd(), "assets", "fonts");
const fontBytes = (file: string) => readFileSync(path.join(FONT_DIR, file));

const ARABIC = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
const isRtlText = (s: string) => ARABIC.test(s);

/** An answer's inline markup (bold, code, links) reduced to its words. */
const plain = (s: string) => parseInline(s).map((p) => p.text).join("");

/** The answer's blocks with the inline markup already removed — what every format writes. */
export interface PlainBlock {
  type: Block["type"];
  level?: 1 | 2 | 3;
  text?: string;
  items?: string[];
  header?: string[];
  rows?: string[][];
  chart?: ChartSpec;
  /** The chart drawn as a picture, for Word and PDF (see withChartPictures). */
  picture?: { png: Buffer; width: number; height: number };
}

/** A list marker is not part of a name or a figure: «• أحمد علي» and «أحمد•علي» are both «أحمد علي» in a table cell. */
export function cellText(text: string): string {
  return text
    .replace(/^\s*(?:[•▪◦‣●·]|[-*–]\s)\s*/, "")
    .replace(/\s*[•▪◦‣●]\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function plainBlocks(markdown: string): PlainBlock[] {
  return parseBlocks(markdown).map((b): PlainBlock => {
    switch (b.type) {
      case "heading": return { type: "heading", level: b.level, text: plain(b.text) };
      case "paragraph": return { type: "paragraph", text: plain(b.text) };
      case "ul":
      case "ol": return { type: b.type, items: b.items.map(plain) };
      case "code": return { type: "code", text: b.text };
      // half a chart (or one that cannot be drawn) has nothing to show in a file
      case "chart": return b.spec ? { type: "chart", chart: b.spec } : { type: "paragraph", text: "" };
      // buttons open pages of the app: a file has nowhere to send anyone
      case "buttons": return { type: "paragraph", text: "" };
      case "table": return { type: "table", header: b.header.map((c) => cellText(plain(c))), rows: b.rows.map((r) => r.map((c) => cellText(plain(c)))) };
    }
  });
}

/** Draws every chart once, so the Word and PDF builders only have to place a picture. */
export async function withChartPictures(blocks: PlainBlock[]): Promise<PlainBlock[]> {
  return Promise.all(
    blocks.map(async (b) => {
      if (b.type !== "chart" || !b.chart) return b;
      const { data, info } = await sharp(Buffer.from(chartSvg(b.chart)), { density: 144 }).png().toBuffer({ resolveWithObject: true });
      return { ...b, picture: { png: data, width: info.width, height: info.height } };
    }),
  );
}

/** `assistant-answer-2026-12-10.docx` */
export const exportFileName = (format: ExportFormat, day: string) => `assistant-answer-${day}.${format}`;

// ───────────────────────────── Excel ─────────────────────────────

export interface SheetData {
  name: string;
  columns: string[];
  rows: (string | number | boolean | null)[][];
}

/** Ready-made sheets (rows straight from the database or from the assistant) as one workbook; numbers stay numbers. */
export function buildWorkbook(sheets: SheetData[]): Buffer {
  const book = XLSX.utils.book_new();
  const used = new Set<string>();
  for (const s of sheets) {
    const base = s.name.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 28) || "Sheet";
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 25)} ${i}`;
    used.add(name.toLowerCase());
    const all = [s.columns, ...s.rows];
    const ws = XLSX.utils.aoa_to_sheet(all);
    const width = Math.max(1, s.columns.length);
    ws["!cols"] = Array.from({ length: width }, (_, i) => ({ wch: Math.min(60, all.reduce((m, r) => Math.max(m, String(r[i] ?? "").length), 8) + 2) }));
    ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: s.rows.length, c: width - 1 } }) };
    XLSX.utils.book_append_sheet(book, ws, name);
  }
  book.Workbook = { Views: [{ RTL: sheets.some((s) => isRtlText(s.name + s.columns.join(""))) }] };
  return XLSX.write(book, { bookType: "xlsx", type: "buffer" }) as Buffer;
}

/** One sheet as CSV that Excel opens with its Arabic intact; a text that would run as a formula is defused. */
export function csvText(s: SheetData): string {
  const cell = (c: string | number | boolean | null) => {
    const v = c === null ? "" : typeof c === "string" && /^[=+\-@\t\r]/.test(c) ? `'${c}` : String(c);
    return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  return `\ufeff${[s.columns, ...s.rows].map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
}

export function buildXlsx(blocks: PlainBlock[]): Buffer {
  const book = XLSX.utils.book_new();
  const used = new Set<string>();
  const name = (base: string) => {
    let n = base.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 28) || "Sheet";
    for (let i = 2; used.has(n.toLowerCase()); i++) n = `${n.slice(0, 25)} ${i}`;
    used.add(n.toLowerCase());
    return n;
  };
  const sheet = (rows: (string | number)[][]) => {
    const s = XLSX.utils.aoa_to_sheet(rows);
    const width = Math.max(0, ...rows.map((r) => r.length));
    s["!cols"] = Array.from({ length: width }, (_, i) => ({ wch: Math.min(60, Math.max(8, ...rows.map((r) => String(r[i] ?? "").length)) + 2) }));
    return s;
  };

  let lastHeading = "";
  const text: string[][] = [];
  for (const b of blocks) {
    if (b.type === "heading") {
      lastHeading = b.text ?? "";
      text.push([lastHeading]);
    } else if (b.type === "paragraph") text.push([b.text ?? ""]);
    else if (b.type === "code") (b.text ?? "").split("\n").forEach((l) => text.push([l]));
    else if (b.type === "ul") (b.items ?? []).forEach((i) => text.push([`• ${i}`]));
    else if (b.type === "ol") (b.items ?? []).forEach((i, n) => text.push([`${n + 1}. ${i}`]));
    else if (b.type === "table" || b.type === "chart") {
      // a chart goes in as its numbers
      const { header, rows } = b.chart ? chartTable(b.chart) : b;
      // numbers stay numbers, so the sheet can be summed and sorted
      const num = (c: string) => (/^-?\d+(\.\d+)?$/.test(c.trim()) ? Number(c) : c);
      XLSX.utils.book_append_sheet(book, sheet([header ?? [], ...(rows ?? []).map((r) => r.map(num))]), name(b.chart?.title || lastHeading || "Table"));
    }
  }
  // an answer without a table: its text, one line per row, on a single sheet
  if (book.SheetNames.length === 0) XLSX.utils.book_append_sheet(book, sheet(text.length ? text : [[""]]), name("Answer"));
  book.Workbook = { Views: [{ RTL: blocks.some((b) => isRtlText(JSON.stringify(b))) }] };
  return XLSX.write(book, { bookType: "xlsx", type: "buffer" }) as Buffer;
}

// ───────────────────────────── Word ─────────────────────────────

export async function buildDocx(blocks: PlainBlock[]): Promise<Buffer> {
  const rtlDoc = blocks.some((b) => isRtlText(JSON.stringify(b)));
  const FONT = "Cairo";
  // Cairo travels inside the file, but only Word reads an embedded font. The title, the text and the lists fall back to
  // Arial (on every Windows, Mac and Office machine, and metric-matched elsewhere) for every script slot, so they
  // never depend on a font that may not be installed; the table keeps the embedded Cairo.
  const FALLBACK = "Arial";
  const run = (text: string, bold = false, size?: number, family: string = FALLBACK) =>
    new TextRun({
      text,
      bold,
      boldComplexScript: bold,
      font: { ascii: family, hAnsi: family, cs: family, eastAsia: family },
      rightToLeft: isRtlText(text) || rtlDoc,
      size,
      sizeComplexScript: size,
    });
  const para = (text: string, extra: ConstructorParameters<typeof Paragraph>[0] = {}) =>
    new Paragraph({ bidirectional: rtlDoc, alignment: rtlDoc ? AlignmentType.RIGHT : AlignmentType.LEFT, spacing: { after: 120 }, children: [run(text)], ...(extra as object) });

  const children: (Paragraph | Table)[] = [];
  for (const b of blocks) {
    if (b.type === "heading") {
      const level = b.level === 1 ? HeadingLevel.HEADING_1 : b.level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3;
      children.push(new Paragraph({ bidirectional: rtlDoc, alignment: rtlDoc ? AlignmentType.RIGHT : AlignmentType.LEFT, heading: level, spacing: { before: 200, after: 120 }, children: [run(b.text ?? "", true, b.level === 1 ? 32 : 28)] }));
    } else if (b.type === "paragraph") children.push(para(b.text ?? ""));
    else if (b.type === "code") (b.text ?? "").split("\n").forEach((l) => children.push(para(l, { bidirectional: false, alignment: AlignmentType.LEFT, spacing: { after: 0 } })));
    else if (b.type === "chart" && b.picture) {
      const width = 600;
      const height = Math.round((b.picture.height / b.picture.width) * width);
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 120, after: 120 }, children: [new ImageRun({ type: "png", data: b.picture.png, transformation: { width, height } })] }));
    }
    else if (b.type === "ul") (b.items ?? []).forEach((i) => children.push(para(`• ${i}`)));
    else if (b.type === "ol") (b.items ?? []).forEach((i, n) => children.push(para(`${n + 1}. ${i}`)));
    else if (b.type === "table") {
      const cell = (t: string, bold: boolean) =>
        new TableCell({ children: [new Paragraph({ bidirectional: rtlDoc, alignment: rtlDoc ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [run(t, bold, 20, FONT)] })] });
      const cols = b.header?.length ?? 0;
      children.push(
        new Table({
          visuallyRightToLeft: rtlDoc,
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({ tableHeader: true, children: (b.header ?? []).map((h) => cell(h, true)) }),
            ...(b.rows ?? []).map((r) => new TableRow({ children: Array.from({ length: cols }, (_, i) => cell(r[i] ?? "", false)) })),
          ],
        }),
        new Paragraph({ children: [] }),
      );
    }
  }
  if (children.length === 0) children.push(para(""));

  const doc = new Document({
    // the fonts travel inside the file, so Arabic looks the same on a machine without Cairo
    fonts: [
      { name: FONT, data: fontBytes("Cairo_400Regular.ttf"), characterSet: "00" },
    ],
    styles: { default: { document: { run: { font: FONT, size: 22, rightToLeft: rtlDoc } } } },
    sections: [{ properties: {}, children }],
  });
  return Buffer.from(await Packer.toBuffer(doc));
}

// ───────────────────────────── PDF ─────────────────────────────

const bidi = bidiFactory();

/** One piece of a line, placed left to right: a word (never a space) at x, in a run of one direction. */
export interface PlacedWord {
  text: string;
  x: number;
  width: number;
  rtl: boolean;
}

/**
 * One line, laid out left to right by the Unicode bidirectional algorithm: the line is cut into runs of one
 * embedding level (Arabic, Latin, numbers), the runs are put in visual order, the brackets inside right-to-left
 * runs are mirrored, and each run is split into words. Words are the only thing drawn — the space between two
 * words is a gap worked out from the font's space width, so no run can ever be jammed against the next one
 * (a font's shaping drops a space at the edge of a run). `measure` is the width of a string in the font in use.
 */
export function layoutLine(line: string, baseRtl: boolean, measure: (s: string) => number): { words: PlacedWord[]; width: number } {
  const { levels } = bidi.getEmbeddingLevels(line, baseRtl ? "rtl" : "ltr");
  const mirrored = bidi.getMirroredCharactersMap(line, levels);
  const runs: { text: string; level: number }[] = [];
  for (let i = 0; i < line.length; i++) {
    const ch = levels[i] % 2 === 1 ? (mirrored.get(i) ?? line[i]) : line[i];
    const last = runs[runs.length - 1];
    if (last && last.level === levels[i]) last.text += ch;
    else runs.push({ text: ch, level: levels[i] });
  }
  // UAX #9 rule L2: from the highest level down to the lowest odd one, reverse every sequence at that level or above
  const max = Math.max(0, ...runs.map((r) => r.level));
  const minOdd = Math.min(...runs.filter((r) => r.level % 2 === 1).map((r) => r.level), max + 1);
  for (let lvl = max; lvl >= minOdd; lvl--) {
    for (let i = 0; i < runs.length; ) {
      if (runs[i].level < lvl) { i++; continue; }
      let j = i;
      while (j < runs.length && runs[j].level >= lvl) j++;
      runs.splice(i, j - i, ...runs.slice(i, j).reverse());
      i = j;
    }
  }

  const space = measure("a a") - measure("aa");
  const words: PlacedWord[] = [];
  let x = 0;
  for (const run of runs) {
    const rtl = run.level % 2 === 1;
    const tokens = run.text.split(/(\s+)/).filter(Boolean);
    // inside a right-to-left run the first word is the rightmost one
    for (const token of rtl ? tokens.reverse() : tokens) {
      if (/^\s+$/.test(token)) { x += space * token.length; continue; }
      // the font reverses a right-to-left word only when it has Arabic letters in it; a word of brackets and marks
      // ("(.") is reversed here, so that it reads from the right like the rest of the run
      const text = rtl && !ARABIC.test(token) ? Array.from(token).reverse().join("") : token;
      const width = measure(text);
      words.push({ text, x, width, rtl });
      x += width;
    }
  }
  return { words, width: x };
}

export function buildPdf(blocks: PlainBlock[]): Promise<Buffer> {
  const rtlDoc = blocks.some((b) => isRtlText(JSON.stringify(b)));
  const MARGIN = 48;
  // a wide table needs the long side of the page
  const layout = blocks.some((b) => b.type === "table" && (b.header?.length ?? 0) > 6) ? "landscape" : "portrait";
  const doc = new PDFDocument({ size: "A4", layout, margin: MARGIN, font: path.join(FONT_DIR, "Cairo_400Regular.ttf"), info: { Title: "Assistant answer" } });
  doc.registerFont("body", path.join(FONT_DIR, "Cairo_400Regular.ttf"));
  doc.registerFont("bold", path.join(FONT_DIR, "Cairo_700Bold.ttf"));
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const pageW = doc.page.width;
  const bottom = () => doc.page.height - MARGIN;

  /** Words wrapped to `width` (in logical order); each line is later put in visual order. */
  const wrap = (text: string, width: number): string[] => {
    const lines: string[] = [];
    let cur = "";
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${word}` : word;
      if (cur && doc.widthOfString(next) > width) { lines.push(cur); cur = word; } else cur = next;
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [""];
  };

  /** Draws one line inside [x, x+width], right-aligned for an Arabic line. */
  const drawLine = (line: string, x: number, y: number, width: number) => {
    const rtl = isRtlText(line) || (rtlDoc && !/[A-Za-z]/.test(line));
    const { words, width: total } = layoutLine(line, rtl, (t) => doc.widthOfString(t));
    const left = rtl ? x + width - total : x;
    for (const w of words) doc.text(w.text, left + w.x, y, { lineBreak: false });
  };

  const textBlock = (text: string, font: "body" | "bold", size: number, gap: number) => {
    doc.font(font).fontSize(size);
    const lineH = doc.currentLineHeight(true);
    for (const l of wrap(text, pageW - MARGIN * 2)) {
      if (doc.y + lineH > bottom()) doc.addPage();
      drawLine(l, MARGIN, doc.y, pageW - MARGIN * 2);
      doc.y += lineH;
    }
    doc.y += gap;
  };

  for (const b of blocks) {
    // a heading never ends a page alone: it goes over with the start of what it names
    if (b.type === "heading" && doc.y + 100 > bottom()) doc.addPage();
    if (b.type === "heading") textBlock(b.text ?? "", "bold", b.level === 1 ? 18 : 14, 6);
    else if (b.type === "paragraph") textBlock(b.text ?? "", "body", 11, 6);
    else if (b.type === "code") (b.text ?? "").split("\n").forEach((l) => textBlock(l, "body", 9, 0));
    else if (b.type === "chart" && b.picture) {
      const room = pageW - MARGIN * 2;
      const height = Math.min((b.picture.height / b.picture.width) * Math.min(480, room), doc.page.height - MARGIN * 2);
      if (doc.y + height > bottom()) doc.addPage();
      const top = doc.y;
      doc.image(b.picture.png, MARGIN, top, { fit: [room, height], align: "center" });
      doc.y = top + height + 8;
    }
    else if (b.type === "ul") (b.items ?? []).forEach((i) => textBlock(`• ${i}`, "body", 11, 3));
    else if (b.type === "ol") (b.items ?? []).forEach((i, n) => textBlock(`${n + 1}. ${i}`, "body", 11, 3));
    else if (b.type === "table") {
      const cols = Math.max(1, b.header?.length ?? 1);
      const colW = (pageW - MARGIN * 2) / cols;
      const all = [b.header ?? [], ...(b.rows ?? [])];
      all.forEach((row, ri) => {
        const font = ri === 0 ? "bold" : "body";
        doc.font(font).fontSize(9);
        const lineH = doc.currentLineHeight(true);
        const cells = Array.from({ length: cols }, (_, c) => wrap(row[c] ?? "", colW - 8));
        const h = Math.max(...cells.map((l) => l.length)) * lineH + 6;
        if (doc.y + h > bottom()) doc.addPage();
        const top = doc.y;
        // an Arabic table starts at the right-hand edge: the first column is the rightmost one
        cells.forEach((lines, c) => {
          const x = MARGIN + (rtlDoc ? cols - 1 - c : c) * colW;
          doc.rect(x, top, colW, h).lineWidth(0.5).strokeColor("#999999").stroke();
          doc.fillColor("#000000").font(font).fontSize(9);
          lines.forEach((l, li) => drawLine(l, x + 4, top + 3 + li * lineH, colW - 8));
        });
        doc.y = top + h;
      });
      doc.y += 8;
    }
  }
  doc.end();
  return done;
}

/** One entry point for the route: the answer's markdown in, the file's bytes out. */
export async function buildExport(format: ExportFormat, markdown: string): Promise<Buffer> {
  const plainOnes = plainBlocks(markdown);
  if (format === "xlsx") return buildXlsx(plainOnes);
  const blocks = await withChartPictures(plainOnes);
  if (format === "docx") return buildDocx(blocks);
  return buildPdf(blocks);
}
