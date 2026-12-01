import { describe, expect, it } from "vitest";
import { APPLICATION_FILE_TYPES, PREVIEWABLE_DOCUMENT_MIMES, isPreviewableMime } from "@/lib/recruitment/config";

/** The one pure decision behind the "View" button: pdf and image are previewable, everything else (Word) isn't. */
describe("isPreviewableMime", () => {
  it("pdf and the two image types are previewable", () => {
    expect(isPreviewableMime("application/pdf")).toBe(true);
    expect(isPreviewableMime("image/jpeg")).toBe(true);
    expect(isPreviewableMime("image/png")).toBe(true);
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
