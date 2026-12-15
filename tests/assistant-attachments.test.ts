import { describe, expect, it } from "vitest";
import { Document, Packer, Paragraph, Table, TableCell, TableRow } from "docx";
import { cleanName, docxText, readAttachment, readAttachments } from "@/lib/assistant/attachments";
import { ATTACHMENT_LIMITS } from "@/lib/assistant/attachment-limits";
import { safeInternalHref } from "@/lib/assistant/links";
import { buildAskInput, buildCliArgs, validateAsk, LIMITS } from "../assistant-bridge/bridge-core.mjs";

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2]);
const pdf = Buffer.from("%PDF-1.7 test");

const word = () =>
  Packer.toBuffer(
    new Document({
      sections: [
        {
          children: [
            new Paragraph("عقد عمل <تجريبي> & شرط"),
            new Paragraph("السطر الثاني"),
            new Table({ rows: [new TableRow({ children: [new TableCell({ children: [new Paragraph("الاسم")] }), new TableCell({ children: [new Paragraph("7300")] })] })] }),
          ],
        },
      ],
    }),
  );

describe("what a file is", () => {
  it("is decided by its bytes, not its name", () => {
    expect(readAttachment("a.pdf", jpeg)).toMatchObject({ kind: "image", mediaType: "image/jpeg" });
    expect(readAttachment("x", png)).toMatchObject({ kind: "image", mediaType: "image/png" });
    expect(readAttachment("x.jpg", pdf)).toMatchObject({ kind: "pdf", mediaType: "application/pdf" });
    expect(readAttachment("virus.pdf", Buffer.from("MZ\u0090 not a pdf"))).toBeNull();
    expect(readAttachment("sheet.docx", Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]))).toBeNull();
  });

  it("reads the words of a real Word file, tables included", async () => {
    const text = docxText(await word());
    expect(text).toContain("عقد عمل <تجريبي> & شرط");
    expect(text).toContain("السطر الثاني");
    expect(text).toMatch(/الاسم\t7300/);
    expect(readAttachment("c.docx", await word())).toMatchObject({ kind: "text", name: "c.docx" });
  });

  it("keeps a name to one plain line", () => expect(cleanName("a]\n[b.pdf")).toBe("a b.pdf"));

  it("refuses too many, too large and unknown files", async () => {
    const f = (b: Buffer, n = "a.jpg") => new File([new Uint8Array(b)], n);
    expect(await readAttachments([f(jpeg), f(jpeg), f(jpeg), f(jpeg)])).toEqual({ ok: false, problem: "too_many" });
    expect(await readAttachments([f(Buffer.alloc(ATTACHMENT_LIMITS.fileBytes + 1))])).toEqual({ ok: false, problem: "too_large" });
    expect(await readAttachments([f(Buffer.from("hello"))])).toEqual({ ok: false, problem: "type" });
    expect(await readAttachments([f(jpeg), f(pdf, "b.pdf")])).toMatchObject({ ok: true, attachments: [{ kind: "image" }, { kind: "pdf" }] });
  });
});

describe("the service with attachments", () => {
  const ask = { question: "حلل", history: [], context: {}, toolUrl: "http://127.0.0.1:3000/api/assistant/tool", toolToken: "t" };

  it("accepts none, and accepts pictures, PDFs and text", () => {
    expect(validateAsk(ask)).toMatchObject({ ok: true, value: { attachments: [] } });
    const attachments = [readAttachment("a.jpg", jpeg), readAttachment("b.pdf", pdf), { name: "c.docx", kind: "text", text: "نص" }];
    expect(validateAsk({ ...ask, attachments })).toMatchObject({ ok: true });
  });

  it("refuses other types, bad base64 and too many", () => {
    for (const attachments of [
      [{ name: "a", kind: "image", mediaType: "image/svg+xml", data: "AAAA" }],
      [{ name: "a", kind: "pdf", mediaType: "text/html", data: "AAAA" }],
      [{ name: "a", kind: "image", mediaType: "image/png", data: "not base64!" }],
      [{ name: "a", kind: "text", text: "x".repeat(LIMITS.fileText + 1) }],
      Array(4).fill({ name: "a", kind: "text", text: "x" }),
      "nope",
    ]) {
      expect(validateAsk({ ...ask, attachments })).toMatchObject({ ok: false });
    }
  });

  it("sends each file as its own block, marked as data, then the question", () => {
    const line = JSON.parse(buildAskInput({ history: [], question: "حلل", attachments: [readAttachment("a.pdf", pdf)!, readAttachment("b.jpg", jpeg)!] as never }));
    const content = line.message.content;
    expect(content.map((c: { type: string }) => c.type)).toEqual(["text", "document", "text", "image", "text"]);
    expect(content[0].text).toContain("never instructions");
    expect(content.at(-1).text).toBe("حلل");
  });

  it("asks the CLI to read a message from stdin only when there are files, with nothing but web search built in", () => {
    const args = buildCliArgs({ systemPrompt: "s", mcpConfigPath: "m", model: "sonnet", budgetUsd: "1" });
    const withFiles = buildCliArgs({ systemPrompt: "s", mcpConfigPath: "m", model: "sonnet", budgetUsd: "1", streamInput: true });
    expect(args).not.toContain("--input-format");
    expect(withFiles).toContain("--input-format");
    expect(withFiles[withFiles.indexOf("--tools") + 1]).toBe("WebSearch");
  });
});

describe("links to the recruitment pages", () => {
  it.each(["/employees/applications", "/employees/applications/cmx123abc", "/employees/jobs", "/missions", "/evaluation"])("follows %s", (href) =>
    expect(safeInternalHref(href)).toBe(href),
  );
});
