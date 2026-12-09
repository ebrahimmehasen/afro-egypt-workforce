import { inflateRawSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));

const { layoutLine, cellText, plainBlocks, buildDocx, buildPdf } = await import("@/lib/assistant/file-export");

// a fixed-pitch "font": 10 per character, so positions are easy to reason about
const measure = (s: string) => s.length * 10;
const order = (line: string, rtl = true) => layoutLine(line, rtl, measure).words.map((w) => w.text);

describe("PDF: bidi resolved per line", () => {
  it("Arabic + English + a number: runs in visual order, each word apart", () => {
    const { words } = layoutLine("إجمالي 7,300 EGP لعدد", true, measure);
    // left to right on the page: لعدد, EGP, 7,300, إجمالي (the first Arabic word is the rightmost)
    expect(words.map((w) => w.text)).toEqual(["لعدد", "EGP", "7,300", "إجمالي"]);
    // never overlapping: each word starts at or after the end of the previous one
    for (let i = 1; i < words.length; i++) expect(words[i].x).toBeGreaterThan(words[i - 1].x + words[i - 1].width - 0.001);
    // and a real gap (the space) between neighbours, so nothing is jammed
    for (let i = 1; i < words.length; i++) expect(words[i].x).toBeGreaterThan(words[i - 1].x + words[i - 1].width);
  });

  it("a Latin phrase in parentheses inside Arabic: brackets face the right way and stay around the phrase", () => {
    const words = order("موظفين (Production dept).");
    const joined = words.join(" ");
    // visual left to right: the sentence's final stop, then the phrase, closing bracket... mirrored for the RTL paragraph
    expect(joined).toContain("Production dept");
    const phrase = words.indexOf("Production");
    expect(words[phrase + 1]).toBe("dept");
    // the bracket that opens the phrase (read right to left) is on its right, drawn as the mirrored glyph
    expect(words.slice(phrase + 2).join("")).toMatch(/^\)/);
    expect(words.slice(0, phrase).join("")).toMatch(/\(\.?$|\(\.$|^\(\./);
    expect(words.join("")).not.toMatch(/\)\s*Production/);
  });

  it("an English-only line keeps its left-to-right order", () => {
    expect(order("Net = 5,480 EGP", false)).toEqual(["Net", "=", "5,480", "EGP"]);
  });

  it("an Arabic-only line is just reversed word by word", () => {
    expect(order("صافي المرتبات لقسم")).toEqual(["لقسم", "المرتبات", "صافي"]);
  });
});

describe("list bullets never sit inside a cell", () => {
  it("strips a leading or inner bullet from a name", () => {
    expect(cellText("• أحمد علي")).toBe("أحمد علي");
    expect(cellText("أحمد•علي")).toBe("أحمد علي");
    expect(cellText("Sara Ibrahim ▪ سارة")).toBe("Sara Ibrahim سارة");
    expect(cellText("- محمود سعيد")).toBe("محمود سعيد");
    expect(cellText("7,300")).toBe("7,300");
    expect(cellText("-150")).toBe("-150");
  });

  it("a table cell with a bullet comes out clean in the plain blocks", () => {
    const md = "| الموظف | الصافي |\n|---|---|\n| •أحمد علي | 7150 |\n| محمود • سعيد | 7300 |";
    const t = plainBlocks(md).find((b) => b.type === "table") as { rows: string[][] };
    expect(t.rows.map((r) => r[0])).toEqual(["أحمد علي", "محمود سعيد"]);
  });
});

describe("files with mixed content", () => {
  const md = "# ملخص\nإجمالي **7,300 EGP** لعدد 5 موظفين (Production dept)\n\n| الموظف | الصافي |\n|---|---|\n| •Sara Ibrahim سارة | 6925 |";
  it("PDF builds as a valid document", async () => {
    const pdf = await buildPdf(plainBlocks(md));
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(2000);
  });
  it("Word: every run names a fallback font for all scripts and the bullet is gone from the table", async () => {
    const docx = await buildDocx(plainBlocks(md));
    // read word/document.xml out of the zip
    let xml = "";
    for (let i = 0; i < docx.length - 30; i++) {
      if (docx.readUInt32LE(i) !== 0x04034b50) continue;
      const method = docx.readUInt16LE(i + 8), csize = docx.readUInt32LE(i + 18);
      const nlen = docx.readUInt16LE(i + 26), xlen = docx.readUInt16LE(i + 28);
      const name = docx.subarray(i + 30, i + 30 + nlen).toString();
      if (name === "word/document.xml") {
        const raw = docx.subarray(i + 30 + nlen + xlen, i + 30 + nlen + xlen + csize);
        xml = (method === 8 ? inflateRawSync(raw) : raw).toString("utf8");
        break;
      }
    }
    expect(xml).toContain("Sara Ibrahim سارة");
    expect(xml).not.toContain("•");
    const heading = xml.slice(xml.indexOf("ملخص") - 600, xml.indexOf("ملخص"));
    expect(heading).toMatch(/w:ascii="Arial"/);
    expect(heading).toMatch(/w:cs="Arial"/);
  });
});
