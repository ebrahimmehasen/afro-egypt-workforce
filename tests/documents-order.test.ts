import { describe, expect, it } from "vitest";
import { inapplicableDocumentTypes, requiredDocumentTypes, sortByImportance } from "@/lib/documents";

describe("required papers order and applicability", () => {
  it("sorts most important first, unknown types last", () => {
    expect(sortByImportance(["social_insurance_form", "cv", "other", "national_id_photo"])).toEqual([
      "national_id_photo",
      "cv",
      "social_insurance_form",
      "other",
    ]);
  });
  it("male: military certificate required and sorted in", () => {
    const r = requiredDocumentTypes({ gender: "male" });
    expect(r[0]).toBe("national_id_photo");
    expect(r).toContain("military_certificate");
  });
  it("female: military hidden even from a stored custom list", () => {
    expect(requiredDocumentTypes({ gender: "female" })).not.toContain("military_certificate");
    expect(requiredDocumentTypes({ gender: "female", requiredDocuments: ["cv", "military_certificate"] })).toEqual(["cv"]);
    expect(inapplicableDocumentTypes({ gender: "female" })).toEqual(["military_certificate"]);
  });
  it("gender unset: nothing hidden, stored data untouched", () => {
    expect(inapplicableDocumentTypes({})).toEqual([]);
    expect(requiredDocumentTypes({ requiredDocuments: ["military_certificate", "cv"] })).toEqual(["cv", "military_certificate"]);
  });
});
