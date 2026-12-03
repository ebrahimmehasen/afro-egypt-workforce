import { describe, expect, it } from "vitest";
import { APPLICATION_FILE_TYPES, PREVIEWABLE_DOCUMENT_MIMES, inlineDocumentHeaders, isPreviewableMime } from "@/lib/recruitment/config";

/**
 * The one pure decision behind the "View" button: images and PDF are previewable (the employee-document
 * approach, re-used per management's decision of Dec 2); Word and anything else are not. See the comment on
 * PREVIEWABLE_DOCUMENT_MIMES for the full account, including why the PDF response drops the sandbox CSP.
 */
describe("isPreviewableMime", () => {
  it("the two image types are previewable", () => {
    expect(isPreviewableMime("image/jpeg")).toBe(true);
    expect(isPreviewableMime("image/png")).toBe(true);
  });

  it("pdf is previewable (iframes like an employee document)", () => {
    expect(isPreviewableMime("application/pdf")).toBe(true);
  });

  it("the allow-listed Word types are not previewable", () => {
    expect(isPreviewableMime("application/vnd.openxmlformats-officedocument.wordprocessingml.document")).toBe(false);
    expect(isPreviewableMime("application/msword")).toBe(false);
  });

  it("anything not allow-listed at all is not previewable either", () => {
    expect(isPreviewableMime("text/html")).toBe(false);
    expect(isPreviewableMime("")).toBe(false);
  });

  it("every previewable mime is itself one of the types allowed for upload", () => {
    const allowed = new Set(APPLICATION_FILE_TYPES.map((k) => k.mime));
    for (const mime of PREVIEWABLE_DOCUMENT_MIMES) expect(allowed.has(mime)).toBe(true);
  });
});

describe("inlineDocumentHeaders", () => {
  it("every inline response is a fixed type, inline disposition, nosniff, no-store", () => {
    for (const mime of PREVIEWABLE_DOCUMENT_MIMES) {
      const h = inlineDocumentHeaders(mime, "a b.pdf");
      expect(h["Content-Type"]).toBe(mime);
      expect(h["Content-Disposition"]).toBe("inline; filename*=UTF-8''a%20b.pdf");
      expect(h["X-Content-Type-Options"]).toBe("nosniff");
      expect(h["Cache-Control"]).toBe("private, no-store");
    }
  });

  it("images keep the sandbox CSP (an <img> renders fine under it)", () => {
    expect(inlineDocumentHeaders("image/png", "a.png")["Content-Security-Policy"]).toBe("default-src 'none'; sandbox");
  });

  it("a PDF goes without the sandbox CSP, which is what disables the browser's PDF viewer", () => {
    expect(inlineDocumentHeaders("application/pdf", "a.pdf")["Content-Security-Policy"]).toBeUndefined();
  });
});
