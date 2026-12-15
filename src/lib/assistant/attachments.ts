import zlib from "node:zlib";
import { xlsxText } from "@/lib/assistant/xlsx-text";
import { ATTACHMENT_LIMITS } from "@/lib/assistant/attachment-limits";

// Server-only. Turns an uploaded file into what the assistant service accepts. The kind is decided by the file's own
// first bytes, never by its name or the type the browser claims. Nothing is written to disk or to the database.

export type Attachment =
  | { name: string; kind: "image"; mediaType: "image/jpeg" | "image/png" | "image/webp"; data: string }
  | { name: string; kind: "pdf"; mediaType: "application/pdf"; data: string }
  | { name: string; kind: "text"; text: string };

export type AttachmentProblem = "too_many" | "too_large" | "type";

const startsWith = (b: Buffer, bytes: number[], at = 0) => bytes.every((v, i) => b[at + i] === v);

/** The file's name as one short plain line: it goes into the prompt and the saved question. */
export const cleanName = (name: string) => name.replace(/[\u0000-\u001f\u007f\[\]]+/g, " ").trim().slice(0, 100) || "file";

/** One entry of a .zip (a .docx is one), or null. Sizes are capped so a crafted file cannot blow up in memory. */
export function zipEntry(zip: Buffer, wanted: string): Buffer | null {
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65_535); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  for (let n = 0; n < count && at + 46 <= zip.length && zip.readUInt32LE(at) === 0x02014b50; n++) {
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    if (name === wanted) {
      if (local + 30 > zip.length) return null;
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const raw = zip.subarray(start, start + size);
      if (method === 0) return raw;
      if (method === 8) return zlib.inflateRawSync(raw, { maxOutputLength: 20 * 1024 * 1024 });
      return null;
    }
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** The words of a Word document, paragraph per line and a tab between table cells; null when it is not one. */
export function docxText(file: Buffer): string | null {
  let xml: Buffer | null;
  try {
    xml = zipEntry(file, "word/document.xml");
  } catch {
    return null;
  }
  if (!xml) return null;
  return xml
    .toString("utf8")
    .replace(/<w:instrText[^>]*>[\s\S]*?<\/w:instrText>/g, "")
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<w:(br|cr)\b[^>]*\/>/g, "\n")
    .replace(/<\/w:p>\s*<\/w:tc>/g, "\t")
    .replace(/<\/w:p>|<\/w:tr>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, e: string) => {
      if (e[0] !== "#") return ENTITIES[e];
      const code = e[1] === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return code <= 0x10ffff ? String.fromCodePoint(code) : m;
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A plain text file's words, or null when the bytes are not text (only UTF-8, or the Arabic Windows code page). */
function plainText(name: string, file: Buffer): string | null {
  if (!/\.(csv|txt)$/i.test(name) || file.includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(file).trim() || null;
  } catch {
    return new TextDecoder("windows-1256").decode(file).trim() || null;
  }
}

export function readAttachment(name: string, file: Buffer): Attachment | null {
  const clean = cleanName(name);
  const data = () => file.toString("base64");
  if (startsWith(file, [0xff, 0xd8, 0xff])) return { name: clean, kind: "image", mediaType: "image/jpeg", data: data() };
  if (startsWith(file, [0x89, 0x50, 0x4e, 0x47])) return { name: clean, kind: "image", mediaType: "image/png", data: data() };
  if (startsWith(file, [0x52, 0x49, 0x46, 0x46]) && startsWith(file, [0x57, 0x45, 0x42, 0x50], 8)) return { name: clean, kind: "image", mediaType: "image/webp", data: data() };
  if (startsWith(file, [0x25, 0x50, 0x44, 0x46])) return { name: clean, kind: "pdf", mediaType: "application/pdf", data: data() };
  const text = startsWith(file, [0x50, 0x4b, 0x03, 0x04]) ? docxText(file) || xlsxText((entry) => zipEntry(file, entry)) : plainText(name, file);
  if (text) {
    const cut = text.length > ATTACHMENT_LIMITS.textChars;
    return { name: clean, kind: "text", text: cut ? `${text.slice(0, ATTACHMENT_LIMITS.textChars)}\n[the rest of the file was cut]` : text };
  }
  return null;
}

/** All the files of one question, or the first reason they are refused. */
export async function readAttachments(files: File[]): Promise<{ ok: true; attachments: Attachment[] } | { ok: false; problem: AttachmentProblem }> {
  if (files.length > ATTACHMENT_LIMITS.files) return { ok: false, problem: "too_many" };
  if (files.some((f) => f.size > ATTACHMENT_LIMITS.fileBytes) || files.reduce((s, f) => s + f.size, 0) > ATTACHMENT_LIMITS.totalBytes) return { ok: false, problem: "too_large" };
  const attachments: Attachment[] = [];
  for (const f of files) {
    const a = readAttachment(f.name, Buffer.from(await f.arrayBuffer()));
    if (!a) return { ok: false, problem: "type" };
    attachments.push(a);
  }
  return { ok: true, attachments };
}
