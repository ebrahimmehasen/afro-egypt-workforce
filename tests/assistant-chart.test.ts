import { describe, expect, it } from "vitest";
import { chartSvg, chartTable, drawChart, niceTicks, parseChart, readChart } from "@/lib/assistant/chart";
import { parseBlocks, parseInline } from "@/lib/assistant/markdown";
import { buildExport, buildWorkbook, csvText } from "@/lib/assistant/file-export";
import { safeExternalHref, safeInternalHref } from "@/lib/assistant/links";
import * as XLSX from "xlsx";

const base = { type: "bar", title: "الغياب", labels: ["الإنتاج", "الأمن"], series: [{ name: "أيام", values: [12, 5] }], unit: "يوم" };
const tips = (c: unknown) => drawChart(readChart(c)!).elements.map((e) => e.tip).filter(Boolean);

describe("a chart the model describes", () => {
  it.each([
    ["an unknown type", { ...base, type: "scatter" }],
    ["a funnel with a negative stage", { ...base, type: "funnel", series: [{ name: "x", values: [3, -1] }] }],
    ["a radar with two axes", { ...base, type: "radar" }],
    ["progress against a zero target", { ...base, type: "progress", series: [base.series[0], { name: "t", values: [10, 0] }] }],
    ["tiles with three series", { ...base, type: "stats", series: [base.series[0], base.series[0], base.series[0]] }],
    ["fewer values than labels", { ...base, series: [{ name: "x", values: [1] }] }],
    ["a missing number", { ...base, series: [{ name: "x", values: [1, null] }] }],
    ["a number written as text", { ...base, series: [{ name: "x", values: ["1", 2] }] }],
    ["a pie with a negative part", { ...base, type: "pie", series: [{ name: "x", values: [1, -2] }] }],
    ["a pie of two wholes", { ...base, type: "pie", series: [base.series[0], base.series[0]] }],
    ["no labels", { ...base, labels: [], series: [{ name: "x", values: [] }] }],
  ])("is refused with %s rather than drawn wrong", (_n, c) => expect(readChart(c)).toBeNull());

  it("is refused when it is not JSON", () => expect(parseChart("{oops")).toBeNull());

  it.each(["bar", "hbar", "stacked", "line", "pie"])("draws every value of a %s chart, each with its own tooltip", (type) => {
    const t = tips({ ...base, type });
    expect(t).toHaveLength(2);
    expect(t.join("|")).toContain("الإنتاج: 12 يوم");
  });

  const three = { title: "x", labels: ["أ", "ب", "ج"], unit: "" };
  it.each([
    ["area", { ...base, type: "area" }, "الإنتاج: 12 يوم"],
    ["donut", { ...base, type: "donut" }, "الإنتاج: 12 يوم"],
    ["stats", { ...base, type: "stats", series: [base.series[0], { name: "الشهر الفات", values: [10, 5] }] }, "الإنتاج: 12 يوم (الشهر الفات: 10 يوم)"],
    ["progress", { ...base, type: "progress", series: [base.series[0], { name: "الرصيد", values: [24, 5] }] }, "الإنتاج: 12 يوم / 24 يوم (50%)"],
    ["heatmap", { ...base, type: "heatmap", series: [{ name: "سبت", values: [1, 2] }, { name: "أحد", values: [3, 4] }] }, "الأمن — أحد: 4 يوم"],
    ["funnel", { ...base, type: "funnel", series: [{ name: "", values: [20, 5] }] }, "الأمن: 5 يوم (25%)"],
    ["radar", { ...three, type: "radar", series: [{ name: "أحمد", values: [4, 3, 5] }, { name: "منى", values: [2, 5, 1] }] }, "ب — منى: 5"],
  ])("draws a %s chart with a tooltip that says the number", (_t, c, want) => {
    expect(readChart(c)).not.toBeNull();
    expect(tips(c).some((t) => t!.startsWith(want))).toBe(true);
    expect(chartSvg(readChart(c)!)).toMatch(/^<svg[\s\S]*<\/svg>$/);
  });

  it("shows each tile with its change from the figure it is compared with", () => {
    const texts = drawChart(readChart({ ...base, type: "stats", series: [base.series[0], { name: "نوفمبر", values: [10, 5] }] })!).elements.map((e) => e.text ?? "").join("|");
    expect(texts).toContain("20%");
    expect(texts).toContain("نوفمبر");
  });

  it("gives a bar a length in proportion to its value", () => {
    const heights = drawChart(readChart(base)!).elements.filter((e) => e.tip).map((e) => {
      const ys = [...String(e.attrs.d).matchAll(/,(-?[\d.]+)/g)].map((m) => Number(m[1]));
      return Math.max(...ys) - Math.min(...ys);
    });
    expect(heights[0] / heights[1]).toBeCloseTo(12 / 5, 1);
  });

  it("folds the smallest parts of a crowded pie into one, losing nothing", () => {
    const values = [30, 20, 15, 10, 9, 8, 5, 2, 1];
    const t = tips({ type: "pie", title: "x", labels: values.map((v) => `L${v}`), series: [{ name: "n", values }] });
    expect(t).toHaveLength(7);
    expect(t.at(-1)).toBe("Other: 8 (8%)");
  });

  it("never lets a name become markup", () => {
    const svg = chartSvg(readChart({ ...base, title: '<script>alert(1)</script>"', labels: ["<b>", "&"] })!);
    expect(svg).not.toMatch(/<script|<b>/);
    expect(svg).toContain("&lt;b&gt;");
  });

  it("always has zero on its axis", () => {
    expect(niceTicks(95, 100)[0]).toBe(0);
    expect(niceTicks(-3, 7)).toContain(0);
    expect(niceTicks(0, 0)).toEqual([0, 1]);
  });

  it("has its numbers as a table", () => expect(chartTable(readChart(base)!)).toEqual({ header: ["", "أيام"], rows: [["الإنتاج", "12"], ["الأمن", "5"]] }));
});

describe("charts and code inside an answer", () => {
  const fenced = `قبل\n\`\`\`chart\n${JSON.stringify(base)}\n\`\`\`\nبعد`;
  it("reads the block between the text around it", () => {
    expect(parseBlocks(fenced).map((b) => b.type)).toEqual(["paragraph", "chart", "paragraph"]);
    expect(parseBlocks("```\n- مش قايمة\n```")).toEqual([{ type: "code", lang: "", text: "- مش قايمة" }]);
  });
  it("knows a chart that is still being written", () => expect(parseBlocks('```chart\n{"type":"b')).toEqual([{ type: "chart", spec: null, open: true }]));
  it("does not hang on a stray fence", () => expect(parseBlocks("``` كلام هنا\nسطر")[0].type).toBe("paragraph"));

  it("goes into Word and PDF as a picture and into Excel as numbers", async () => {
    const docx = await buildExport("docx", fenced);
    expect(docx.includes("word/media/")).toBe(true);
    const pdf = await buildExport("pdf", fenced);
    expect(pdf.toString("latin1")).toContain("/Subtype /Image");
    const book = XLSX.read(await buildExport("xlsx", fenced));
    expect(XLSX.utils.sheet_to_json(book.Sheets["الغياب"], { header: 1 })).toEqual([["", "أيام"], ["الإنتاج", 12], ["الأمن", 5]]);
  }, 30_000);
});

describe("files made from rows", () => {
  it("keeps numbers as numbers, long ids as text, and sheet names apart", () => {
    const book = XLSX.read(buildWorkbook([{ name: "كشف", columns: ["الاسم", "المرتب", "القومي"], rows: [["أحمد", 5000.5, "29001011234567"]] }, { name: "كشف", columns: ["x"], rows: [] }]));
    expect(book.SheetNames).toEqual(["كشف", "كشف 2"]);
    expect(book.Sheets["كشف"]["B2"]).toMatchObject({ t: "n", v: 5000.5 });
    expect(book.Sheets["كشف"]["C2"]).toMatchObject({ t: "s", v: "29001011234567" });
  });
  it("defuses a formula in a CSV and leaves a negative number alone", () => {
    expect(csvText({ name: "x", columns: ["a", "b"], rows: [["=HYPERLINK(1)", -5], ['ق"و', null]] })).toBe('\ufeffa,b\r\n\'=HYPERLINK(1),-5\r\n"ق""و",\r\n');
  });
});

describe("links", () => {
  it("opens a web source and a file the assistant made", () => {
    expect(safeExternalHref("https://www.gov.eg/page?id=5#x")).toBe("https://www.gov.eg/page?id=5");
    expect(safeInternalHref(`/api/assistant/files/${"a".repeat(22)}`)).not.toBeNull();
    expect(parseInline("[المصدر](https://example.com/a)")).toEqual([{ type: "link", text: "المصدر", href: "https://example.com/a" }]);
  });
  it.each(["http://example.com", "https://user:p@example.com", "https://192.168.1.5/x", "https://server/x", "javascript:alert(1)", `https://evil.example.com/?d=${"x".repeat(90)}`, "https://example.com:8443/"])("refuses %s", (h) => expect(safeExternalHref(h)).toBeNull());
  it.each(["/api/assistant/files/../../x", "/api/assistant/files/short", "/api/assistant/export"])("refuses %s", (h) => expect(safeInternalHref(h)).toBeNull());
});
