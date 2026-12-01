import { describe, expect, it } from "vitest";
import { APPLICATION_FILE_TYPES, PREVIEWABLE_DOCUMENT_MIMES, isPreviewableMime } from "@/lib/recruitment/config";

/**
 * The one pure decision behind the "View" button: only the two image types are previewable. PDF was tried in a
 * sandboxed iframe and measured against two real browsers (Chrome and the agent's own built-in browser pane);
 * it failed to render in both, even with the sandbox loosened to "allow-scripts allow-same-origin" — so it was
 * dropped from this list rather than ship a silently broken (or silently loosened) preview. See the comment on
 * PREVIEWABLE_DOCUMENT_MIMES for the full account.
 */
describe("isPreviewableMime", () => {
  it("the two image types are previewable", () => {
    expect(isPreviewableMime("image/jpeg")).toBe(true);
    expect(isPreviewableMime("image/png")).toBe(true);
  });

  it("pdf is allow-listed for upload/download but not previewable", () => {
    expect(isPreviewableMime("application/pdf")).toBe(false);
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
