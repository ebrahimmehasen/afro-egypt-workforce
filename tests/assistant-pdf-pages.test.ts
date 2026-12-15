import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { buildExport } from "@/lib/assistant/file-export";
import { MAX_PDF_PAGES, pdfPages } from "@/lib/assistant/pdf-pages";

describe("a PDF's pages as pictures", () => {
  it("draws each page with something on it, up to the limit, and says how many there are", async () => {
    const pdf = await buildExport("pdf", Array.from({ length: 260 }, (_, i) => `سطر خبرة رقم ${i}`).join("\n\n"));
    const out = await pdfPages(pdf);
    expect(out!.total).toBeGreaterThan(MAX_PDF_PAGES);
    expect(out!.pages).toHaveLength(MAX_PDF_PAGES);
    const { height } = await sharp(out!.pages[0]).metadata();
    expect(height).toBe(1500);
    // a blank page would have no dark pixel
    expect((await sharp(out!.pages[0]).greyscale().stats()).channels[0].min).toBeLessThan(80);
  }, 30_000);

  it("gives up on a damaged file", async () => expect(await pdfPages(Buffer.from("%PDF-1.7 nonsense"))).toBeNull());

  it("gives up on a file that takes too long, instead of waiting for it", async () => {
    expect(await pdfPages(await buildExport("pdf", "x"), 1)).toBeNull();
  });
});
