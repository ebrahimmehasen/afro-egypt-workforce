import { inflateRawSync } from "node:zlib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { ar } from "@/lib/i18n/dictionaries/ar";
import type { User } from "@/lib/types";

/**
 * The assistant's answer as a real Word / PDF / Excel file: Arabic content, valid documents of the right type,
 * and a route that only serves the asker's own answer to someone allowed to use the assistant.
 */
let session: User | null = null;
const messages = [
  { id: "M-own", userId: "U-admin", role: "assistant", content: "# تقرير الخصومات\nإجمالي **300** جنيه لعدد 12 موظف.\n\n| الموظف | النوع | المبلغ |\n|---|---|---|\n| أحمد علي | تأخير | 150 |\n| منى حسن | غياب | 300 |\n\n- بند أول\n- بند ثاني" },
  { id: "M-other", userId: "U-someone-else", role: "assistant", content: "سر" },
];

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("@/lib/auth", () => ({ getSession: async () => session }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    assistantMessage: {
      findFirst: async ({ where }: { where: { id: string; userId: string; role: string } }) =>
        messages.find((m) => m.id === where.id && m.userId === where.userId && m.role === where.role) ?? null,
    },
  },
}));

const { POST } = await import("@/app/api/assistant/export/route");
const { buildExport, plainBlocks } = await import("@/lib/assistant/file-export");

const ANSWER = messages[0].content;
const admin: User = { id: "U-admin", name: "admin", email: "a@x", role: "admin", permissions: [] };
const call = (body: unknown) => POST(new Request("http://localhost/api/assistant/export", { method: "POST", body: JSON.stringify(body) }));

/** The text of one entry of a zip (docx/xlsx are zips), read straight from the central directory. */
function zipEntry(buf: Buffer, name: string): string {
  let eocd = buf.length - 22;
  while (buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = buf.readUInt16LE(eocd + 10); n > 0; n--) {
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extra = buf.readUInt16LE(p + 30);
    const comment = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    if (buf.toString("utf8", p + 46, p + 46 + nameLen) === name) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + csize);
      return (method === 0 ? data : inflateRawSync(data)).toString("utf8");
    }
    p += 46 + nameLen + extra + comment;
  }
  throw new Error(`no ${name} in the zip`);
}

beforeEach(() => {
  session = admin;
});

describe("the files", () => {
  it("Excel: a workbook with the table's Arabic cells, numbers as numbers, set right-to-left", async () => {
    const bytes = await buildExport("xlsx", ANSWER);
    expect(bytes.subarray(0, 2).toString()).toBe("PK");
    const book = XLSX.read(bytes);
    const rows = XLSX.utils.sheet_to_json<(string | number)[]>(book.Sheets[book.SheetNames[0]], { header: 1 });
    expect(rows[0]).toEqual(["الموظف", "النوع", "المبلغ"]);
    expect(rows[1]).toEqual(["أحمد علي", "تأخير", 150]);
    expect(zipEntry(bytes, "xl/worksheets/sheet1.xml")).toContain('rightToLeft="1"');
  });

  it("Word: a real .docx with the Arabic text, right-to-left paragraphs and the Cairo font inside", async () => {
    const bytes = await buildExport("docx", ANSWER);
    expect(bytes.subarray(0, 2).toString()).toBe("PK");
    const xml = zipEntry(bytes, "word/document.xml");
    expect(xml).toContain("تقرير الخصومات");
    expect(xml).toContain("أحمد علي");
    expect(xml).toContain("<w:bidi"); // right-to-left paragraphs
    expect(xml).toContain("<w:rtl"); // right-to-left runs
    expect(xml).toContain("w:bidiVisual"); // the table starts at the right
    expect(() => zipEntry(bytes, "word/fonts/font1.odttf")).not.toThrow(); // the font travels with the file
  });

  it("PDF: a valid, non-empty document with the Cairo font embedded", async () => {
    const bytes = await buildExport("pdf", ANSWER);
    const text = bytes.toString("latin1");
    expect(bytes.length).toBeGreaterThan(2000);
    expect(text.startsWith("%PDF-")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toContain("/FontFile2"); // an embedded TrueType font
    expect(text).toMatch(/Cairo/);
  });

  it("an answer with no table still gives a non-empty workbook", async () => {
    const book = XLSX.read(await buildExport("xlsx", "مرحبا، لا توجد جداول هنا"));
    expect(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1 })).toEqual([["مرحبا، لا توجد جداول هنا"]]);
  });

  it("carries the markup-free text of the answer, in order", () => {
    expect(plainBlocks(ANSWER).map((b) => b.type)).toEqual(["heading", "paragraph", "table", "ul"]);
    expect(plainBlocks(ANSWER)[1].text).toBe("إجمالي 300 جنيه لعدد 12 موظف.");
  });
});

describe("POST /api/assistant/export", () => {
  it("sends each format with its own content type and a download name", async () => {
    const types = { docx: "wordprocessingml", pdf: "application/pdf", xlsx: "spreadsheetml" };
    for (const [format, type] of Object.entries(types)) {
      const res = await call({ messageId: "M-own", format });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain(type);
      expect(res.headers.get("content-disposition")).toMatch(new RegExp(`^attachment; filename="assistant-answer-.*\\.${format}"$`));
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(1000);
    }
  });

  it("refuses someone who is not signed in or may not use the assistant", async () => {
    session = null;
    expect((await call({ messageId: "M-own", format: "pdf" })).status).toBe(403);
    for (const role of ["hr", "supervisor", "staff", "employee"] as const) {
      session = { ...admin, id: "U-x", role };
      const res = await call({ messageId: "M-own", format: "pdf" });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: ar.assistant.notAllowed });
    }
  });

  it("will not hand over an answer from someone else's conversation", async () => {
    const res = await call({ messageId: "M-other", format: "pdf" });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: ar.assistant.exportNotFound });
  });

  it("rejects an unsupported format with the Arabic message", async () => {
    for (const format of ["csv", "exe", "", undefined, 5]) {
      const res = await call({ messageId: "M-own", format });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: ar.assistant.exportUnsupported });
    }
  });
});
